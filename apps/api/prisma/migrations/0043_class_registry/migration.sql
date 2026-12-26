-- V2.6.4 · 班级主表 + 教师班级多对多关联
-- 0043_class_registry
--
-- 背景（三个硬伤，全是同一个病根：班级只是散落在各表里的自由文本）：
--   1) users.class_name 是单值 VARCHAR，教师那格放的是「教研组」，
--      所以「老师带哪几个班」在系统里无处可存 —— 成长工作台的班级教师
--      查不到归属不是前端没做，是数据库没有这个事实。
--   2) 「班级每个学年进一个年级」没有单一事实源。真要升年级，
--      得同时刷 users / student_rosters / v2_projects / v2_cobuild_posts /
--      v2_team_members 等 6+ 张表里的 class_name 字符串，
--      而这些表里存的是历史快照（去年的「高一五班」应当原样保留）。
--   3) 班级画像的 listClasses 直接 GROUP BY class_name 返回全校所有班，
--      任何教师传任意 class_name 都能看任意班 —— 越权。
--
-- 本次做法：
--   · 建 classes 主表，真实归属由 class_id 承担；
--   · 建 teacher_classes 关联表，一个教师可以带多个班；
--   · 各历史表的 class_name 降级为「写入时的冗余快照」，不做跨表刷写；
--     classes.grade 随学年推进，class_name 保留当年的样子，两种状态可在同一张表并存。
--
-- 兼容性：本次只新增表与可空列，不改任何既有列的语义，
-- 回滚只需 DROP 这两张表并 DROP users.class_id，线上无需停机。

CREATE TABLE IF NOT EXISTS classes (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name           VARCHAR(64)  NOT NULL,
  grade          VARCHAR(32)  NOT NULL,
  school_year    VARCHAR(16)  NOT NULL,
  head_teacher_id UUID,
  created_by     UUID,
  sort_no        INTEGER      NOT NULL DEFAULT 0,
  created_at     TIMESTAMPTZ(6) NOT NULL DEFAULT now(),
  updated_at     TIMESTAMPTZ(6) NOT NULL DEFAULT now(),
  deleted_at     TIMESTAMPTZ(6)
);

-- 同一年内班级名唯一；跨学年允许同名（去年的时间线需要保留）
CREATE UNIQUE INDEX IF NOT EXISTS classes_school_year_name_key
  ON classes (school_year, name);
CREATE INDEX IF NOT EXISTS classes_grade_year_idx
  ON classes (grade, school_year);
CREATE INDEX IF NOT EXISTS classes_deleted_idx
  ON classes (deleted_at);

COMMENT ON TABLE classes IS
  '班级主表。真实归属由此承担，各历史表里的 class_name 是写入时的冗余快照。';
COMMENT ON COLUMN classes.school_year IS
  '所属学年，如 2026-2027。学年推进时本表 grade 会变，历史表快照不动。';

CREATE TABLE IF NOT EXISTS teacher_classes (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  teacher_id   UUID          NOT NULL,
  class_id     UUID          NOT NULL,
  is_head      BOOLEAN       NOT NULL DEFAULT false,
  -- 非空表示老师已确认归属，之后只有管理员能改
  confirmed_at TIMESTAMPTZ(6),
  assigned_at  TIMESTAMPTZ(6) NOT NULL DEFAULT now(),
  created_at   TIMESTAMPTZ(6) NOT NULL DEFAULT now(),
  updated_at   TIMESTAMPTZ(6) NOT NULL DEFAULT now(),

  CONSTRAINT teacher_classes_teacher_id_fkey
    FOREIGN KEY (teacher_id) REFERENCES users (id) ON DELETE CASCADE,
  CONSTRAINT teacher_classes_class_id_fkey
    FOREIGN KEY (class_id) REFERENCES classes (id) ON DELETE CASCADE
);

-- 一个老师带同一个班只能有一条
CREATE UNIQUE INDEX IF NOT EXISTS teacher_classes_teacher_class_key
  ON teacher_classes (teacher_id, class_id);
CREATE INDEX IF NOT EXISTS teacher_classes_class_idx
  ON teacher_classes (class_id);

COMMENT ON TABLE teacher_classes IS
  '教师↔班级多对多。confirmed_at 非空表示老师已确认归属，只有管理员能改。';

-- users.class_id：学生归属班级的权威外键（教师不用此列）
ALTER TABLE users ADD COLUMN IF NOT EXISTS class_id UUID;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
     WHERE conrelid = 'users'::regclass AND conname = 'users_class_id_fkey'
  ) THEN
    ALTER TABLE users
      ADD CONSTRAINT users_class_id_fkey
      FOREIGN KEY (class_id) REFERENCES classes (id) ON DELETE SET NULL;
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS users_class_id_idx ON users (class_id);

COMMENT ON COLUMN users.class_id IS
  '学生所属班级（classes.id）。教师用 teacher_classes 关联表，不占此列。';

-- ---------------------------------------------------------------------------
-- 历史数据回填：把散落的 class_name 归一成班级主表行
-- ---------------------------------------------------------------------------
-- 班级名形如「高一五班」：前缀是年级，末尾数字是班号。
-- 拆不出来的一律归为「未分班」年级，避免造出垃圾班级行。
DO $$
DECLARE
  r           RECORD;
  v_class_id  UUID;
  v_grade     VARCHAR(32);
  v_school_year VARCHAR(16);
BEGIN
  FOR r IN
    SELECT DISTINCT class_name, grade
      FROM users
     WHERE class_name IS NOT NULL
       AND btrim(class_name) <> ''
       AND role = 'student'
       AND deleted_at IS NULL
  LOOP
    -- 年级前缀：高一 / 高二 / 高三 / 高一（xx）… 抓前两个汉字
    v_grade := regexp_replace(btrim(r.class_name), '^[^一-龥]*([一-龥]{1,2}).*$', '\1');
    IF v_grade IS NULL OR v_grade !~ '^(高一|高二|高三|初中|预备|七年级|八年级|九年级)$' THEN
      v_grade := COALESCE(NULLIF(btrim(r.grade), ''), '未分班');
    END IF;
    -- 学年：没有可靠来源时用「当前学年」，管理员可在后台改
    v_school_year := to_char(now(), 'YYYY') || '-' || to_char(now() + interval '4 months', 'YYYY');

    SELECT id INTO v_class_id
      FROM classes
     WHERE school_year = v_school_year AND name = btrim(r.class_name)
     LIMIT 1;

    IF v_class_id IS NULL THEN
      INSERT INTO classes (name, grade, school_year, sort_no)
      VALUES (btrim(r.class_name), v_grade, v_school_year, 0)
      RETURNING id INTO v_class_id;
    END IF;

    UPDATE users
       SET class_id = v_class_id
     WHERE class_name = btrim(r.class_name)
       AND role = 'student'
       AND deleted_at IS NULL
       AND class_id IS NULL;
  END LOOP;
END $$;

COMMENT ON TABLE classes IS
  '班级主表。真实归属由此承担，各历史表里的 class_name 是写入时的冗余快照。';
