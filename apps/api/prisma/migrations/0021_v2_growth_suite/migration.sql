-- V2.0 正式版 · 成长套件地基（灵感 1–7 所需新表与索引）
--
-- 本次迁移一次性铺好 7 项灵感的数据结构，全部幂等（IF NOT EXISTS），
-- 可重复执行，不改动任何既有数据。
--
-- 覆盖：
--   灵感1 一单到底   → v2_sessions（实验会话 + 签到 + 状态机）
--   灵感2 成长时间线 → v2_snapshots（学期快照，只跟自己比）
--   灵感3 数字孪生   → v2_lab_equipment / v2_consumable_logs / v2_safety_acks
--   灵感4 课题流程化 → v2_project_stages / v2_stage_templates
--   灵感5 轻教研     → v2_comment_library / v2_rubrics 扩展
--   灵感6 家校展示   → v2_digest_subscriptions / v2_showcase_evidence
--   灵感7 数据治理   → v2_school_year_archives / v2_growth_exports

-- ---------------------------------------------------------------- 灵感 1：实验会话
-- 一次预约 = 一个实验会话。状态机：planned → in_progress → completed → archived
-- 也允许 planned → cancelled（学生取消或预约被删）。
CREATE TABLE IF NOT EXISTS v2_sessions (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  reservation_id  UUID REFERENCES reservations(id) ON DELETE CASCADE,
  project_id      UUID REFERENCES v2_projects(id) ON DELETE SET NULL,
  student_id      UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  lab_id          UUID REFERENCES labs(id) ON DELETE SET NULL,
  session_date    DATE NOT NULL,
  status          VARCHAR(16) NOT NULL DEFAULT 'planned',
  -- 签到码：现场扫码用。同一会话固定一个码，教师扫码即可确认学生到场。
  checkin_token   VARCHAR(32),
  checked_in_at   TIMESTAMPTZ(6),
  completed_at    TIMESTAMPTZ(6),
  closed_by       UUID REFERENCES users(id) ON DELETE SET NULL,
  -- 归档结论：会话结束后写入，作为这条证据链的收口。
  conclusion      TEXT,
  note            TEXT,
  created_at      TIMESTAMPTZ(6) NOT NULL DEFAULT now(),
  updated_at      TIMESTAMPTZ(6) NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS v2_sessions_student_idx ON v2_sessions (student_id, session_date DESC);
CREATE INDEX IF NOT EXISTS v2_sessions_status_idx  ON v2_sessions (status, session_date);
CREATE INDEX IF NOT EXISTS v2_sessions_date_idx    ON v2_sessions (session_date);
-- 一条预约最多一个会话（预约被删则级联清掉会话）
CREATE UNIQUE INDEX IF NOT EXISTS v2_sessions_reservation_uq
  ON v2_sessions (reservation_id) WHERE reservation_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS v2_sessions_checkin_uq
  ON v2_sessions (checkin_token) WHERE checkin_token IS NOT NULL;

-- 会话证据：随手记 / 实验方案 / 照片 / 评价，都挂到会话上，形成证据链。
CREATE TABLE IF NOT EXISTS v2_session_evidence (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  session_id   UUID NOT NULL REFERENCES v2_sessions(id) ON DELETE CASCADE,
  -- record=实验档案 / quick=随手记 / attachment=附件 / assessment=评价 / note=教师批注
  evidence_type VARCHAR(16) NOT NULL,
  ref_id       UUID,
  title        VARCHAR(200),
  note         TEXT,
  created_by   UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at   TIMESTAMPTZ(6) NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS v2_session_evidence_session_idx ON v2_session_evidence (session_id, created_at);
CREATE INDEX IF NOT EXISTS v2_session_evidence_ref_idx ON v2_session_evidence (evidence_type, ref_id);

-- ---------------------------------------------------------------- 灵感 2：学期快照
-- 只跟自己比：不做总分、不做排名。存的是该生本学期的成长切片。
CREATE TABLE IF NOT EXISTS v2_snapshots (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  student_id    UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  school_year   VARCHAR(16) NOT NULL,
  term          VARCHAR(8) NOT NULL DEFAULT '上',
  -- 等级口径而非分数：与现有六维雷达一致，用等级序列存。
  dimensions    JSONB NOT NULL DEFAULT '[]'::jsonb,
  projects      INT NOT NULL DEFAULT 0,
  records       INT NOT NULL DEFAULT 0,
  scales        INT NOT NULL DEFAULT 0,
  contributions INT NOT NULL DEFAULT 0,
  reflections   INT NOT NULL DEFAULT 0,
  snapshot_at   TIMESTAMPTZ(6) NOT NULL DEFAULT now(),
  created_at    TIMESTAMPTZ(6) NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS v2_snapshots_student_uq
  ON v2_snapshots (student_id, school_year, term);

-- ---------------------------------------------------------------- 灵感 3：数字孪生
CREATE TABLE IF NOT EXISTS v2_lab_equipment (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  lab_id        UUID NOT NULL REFERENCES labs(id) ON DELETE CASCADE,
  name          VARCHAR(120) NOT NULL,
  model         VARCHAR(80),
  quantity      INT NOT NULL DEFAULT 1,
  category      VARCHAR(32) NOT NULL DEFAULT 'general',
  hazard_level  VARCHAR(16) NOT NULL DEFAULT 'none',
  status        VARCHAR(16) NOT NULL DEFAULT 'available',
  note          TEXT,
  created_at    TIMESTAMPTZ(6) NOT NULL DEFAULT now(),
  updated_at    TIMESTAMPTZ(6) NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS v2_lab_equipment_lab_idx ON v2_lab_equipment (lab_id, status);

-- 耗材 / 危化品领用归还
CREATE TABLE IF NOT EXISTS v2_consumable_logs (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  lab_id       UUID REFERENCES labs(id) ON DELETE SET NULL,
  student_id   UUID REFERENCES users(id) ON DELETE SET NULL,
  session_id   UUID REFERENCES v2_sessions(id) ON DELETE SET NULL,
  name         VARCHAR(120) NOT NULL,
  quantity     NUMERIC(12,3) NOT NULL DEFAULT 0,
  unit         VARCHAR(24) NOT NULL DEFAULT '份',
  action       VARCHAR(16) NOT NULL DEFAULT 'take',
  -- 危化品必须登记领用人与归还状态
  is_hazardous BOOLEAN NOT NULL DEFAULT FALSE,
  returned_at  TIMESTAMPTZ(6),
  operator_id  UUID REFERENCES users(id) ON DELETE SET NULL,
  note         TEXT,
  created_at   TIMESTAMPTZ(6) NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS v2_consumable_logs_lab_idx ON v2_consumable_logs (lab_id, created_at DESC);
CREATE INDEX IF NOT EXISTS v2_consumable_logs_hazard_idx ON v2_consumable_logs (is_hazardous, returned_at);

-- 安全须知签收：预约审核通过后，学生须签收该实验室的安全须知
CREATE TABLE IF NOT EXISTS v2_safety_acks (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  lab_id      UUID NOT NULL REFERENCES labs(id) ON DELETE CASCADE,
  version     VARCHAR(32) NOT NULL DEFAULT 'v1',
  content_md  TEXT NOT NULL,
  acked_at    TIMESTAMPTZ(6) NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS v2_safety_acks_uq ON v2_safety_acks (user_id, lab_id, version);

-- ---------------------------------------------------------------- 灵感 4：课题流程化
-- 选题 → 开题 → 中期 → 结题。每个节点有交付要求与审核人。
CREATE TABLE IF NOT EXISTS v2_project_stages (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id   UUID NOT NULL REFERENCES v2_projects(id) ON DELETE CASCADE,
  stage_key    VARCHAR(24) NOT NULL,      -- proposal / midterm / final
  stage_no     INT NOT NULL DEFAULT 1,
  title        VARCHAR(160) NOT NULL,
  requirement  TEXT,
  status       VARCHAR(16) NOT NULL DEFAULT 'todo',  -- todo / doing / submitted / passed / rejected
  due_date     DATE,
  reviewer_id  UUID REFERENCES users(id) ON DELETE SET NULL,
  review_note  TEXT,
  submitted_at TIMESTAMPTZ(6),
  reviewed_at  TIMESTAMPTZ(6),
  created_at   TIMESTAMPTZ(6) NOT NULL DEFAULT now(),
  updated_at   TIMESTAMPTZ(6) NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS v2_project_stages_uq
  ON v2_project_stages (project_id, stage_key, stage_no);

-- 阶段模板：新建课题时按模板自动铺节点
CREATE TABLE IF NOT EXISTS v2_stage_templates (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name        VARCHAR(64) NOT NULL,
  stage_key   VARCHAR(24) NOT NULL,
  title       VARCHAR(160) NOT NULL,
  requirement TEXT,
  sort_no     INT NOT NULL DEFAULT 0,
  is_default  BOOLEAN NOT NULL DEFAULT FALSE,
  created_at  TIMESTAMPTZ(6) NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS v2_stage_templates_sort_idx ON v2_stage_templates (sort_no);

-- ---------------------------------------------------------------- 灵感 5：轻教研
-- 评语库：教师沉淀常用评语，避免每次从零写。
CREATE TABLE IF NOT EXISTS v2_comment_library (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  category   VARCHAR(32) NOT NULL DEFAULT 'general',
  content    TEXT NOT NULL,
  -- 等级标签（如"坚持""突破"），便于按维度检索
  dimension  VARCHAR(32),
  use_count  INT NOT NULL DEFAULT 0,
  author_id  UUID REFERENCES users(id) ON DELETE SET NULL,
  author_name VARCHAR(64),
  created_at TIMESTAMPTZ(6) NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ(6) NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS v2_comment_library_cat_idx ON v2_comment_library (category, use_count DESC);

-- 自建评分量规（教师共建）。官方内置量规仍走 v2_rubrics。
CREATE TABLE IF NOT EXISTS v2_custom_rubrics (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name         VARCHAR(80) NOT NULL,
  version_label VARCHAR(32) NOT NULL,
  framework_note TEXT,
  dimensions   JSONB NOT NULL DEFAULT '[]'::jsonb,
  status       VARCHAR(16) NOT NULL DEFAULT 'draft',
  author_id    UUID REFERENCES users(id) ON DELETE SET NULL,
  author_name  VARCHAR(64),
  reviewed_by  UUID REFERENCES users(id) ON DELETE SET NULL,
  reviewed_at  TIMESTAMPTZ(6),
  created_at   TIMESTAMPTZ(6) NOT NULL DEFAULT now(),
  updated_at   TIMESTAMPTZ(6) NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS v2_custom_rubrics_version_uq ON v2_custom_rubrics (version_label);

-- ---------------------------------------------------------------- 灵感 6：家校与展示
-- 家长简报订阅：不需要账号，靠 token 订阅。
CREATE TABLE IF NOT EXISTS v2_digest_subscriptions (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  student_id  UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  school_year VARCHAR(16) NOT NULL,
  term        VARCHAR(8) NOT NULL DEFAULT '上',
  token       VARCHAR(48) NOT NULL,
  channel     VARCHAR(16) NOT NULL DEFAULT 'link',
  enabled     BOOLEAN NOT NULL DEFAULT TRUE,
  created_at  TIMESTAMPTZ(6) NOT NULL DEFAULT now(),
  updated_at  TIMESTAMPTZ(6) NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS v2_digest_subs_uq ON v2_digest_subscriptions (student_id, school_year, term);
CREATE UNIQUE INDEX IF NOT EXISTS v2_digest_subs_token_uq ON v2_digest_subscriptions (token);

-- 成果展示的证据链：一条成果挂多条原始证据
CREATE TABLE IF NOT EXISTS v2_showcase_evidence (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  showcase_id   UUID NOT NULL REFERENCES showcases(id) ON DELETE CASCADE,
  evidence_type VARCHAR(16) NOT NULL,   -- project / record / session / cobuild
  ref_id        UUID,
  title         VARCHAR(200),
  created_at    TIMESTAMPTZ(6) NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS v2_showcase_evidence_showcase_idx ON v2_showcase_evidence (showcase_id);

-- ---------------------------------------------------------------- 灵感 7：数据治理
-- 学年归档：冻结后该学年数据只读
CREATE TABLE IF NOT EXISTS v2_school_year_archives (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  school_year VARCHAR(16) NOT NULL,
  status      VARCHAR(16) NOT NULL DEFAULT 'draft',  -- draft / archived / restored
  frozen_at   TIMESTAMPTZ(6),
  frozen_by   UUID REFERENCES users(id) ON DELETE SET NULL,
  stats       JSONB NOT NULL DEFAULT '{}'::jsonb,
  note        TEXT,
  created_at  TIMESTAMPTZ(6) NOT NULL DEFAULT now(),
  updated_at  TIMESTAMPTZ(6) NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS v2_school_year_archives_uq ON v2_school_year_archives (school_year);

-- 一键导出成长档案的导出记录（可追溯谁在什么时候导出了谁的档案）
CREATE TABLE IF NOT EXISTS v2_growth_exports (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  student_id UUID REFERENCES users(id) ON DELETE SET NULL,
  school_year VARCHAR(16) NOT NULL,
  format     VARCHAR(16) NOT NULL DEFAULT 'json',
  operator_id UUID REFERENCES users(id) ON DELETE SET NULL,
  operator_name VARCHAR(64),
  created_at TIMESTAMPTZ(6) NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS v2_growth_exports_idx ON v2_growth_exports (student_id, created_at DESC);
