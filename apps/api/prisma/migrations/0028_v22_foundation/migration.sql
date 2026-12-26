-- ============================================================================
-- V2.2 · 地基迁移（0028）
--
-- 覆盖本轮 6 项需求 + 4 条灵感所需的全部数据结构，全部幂等、不改既有业务数据：
--   B 实验器材  → labs 指导老师三字段、v2_equipment / v2_equipment_lab（器材可挂多间
--                 实验室、每间单独数量与状态）、v2_request_equipment（申请单器材明细，溯源）
--   C 删除回收  → v2_recycle_bin（统一回收站，存删除前快照，可一键恢复）
--   F 成果删除  → showcase_deletion_requests（删除申请审核流）
--   H2 现场证据 → v2_sessions 签到备注与图片
--   H1/H3/H4/G/D → 纯配置或纯前端/查询，无需新表
--
-- 兼容说明：旧的 v2_lab_equipment（数字孪生设备台账）保留不删，仅把数据一次性
-- 迁进新表，避免历史使用率断档；V2 工作台的「设备台账」面板本轮移除。
-- ============================================================================

-- ---------------------------------------------------------------- 1. 实验室指导老师
ALTER TABLE labs ADD COLUMN IF NOT EXISTS subject       VARCHAR(32);
ALTER TABLE labs ADD COLUMN IF NOT EXISTS stage         VARCHAR(16);
ALTER TABLE labs ADD COLUMN IF NOT EXISTS advisor_name  VARCHAR(64);
CREATE INDEX IF NOT EXISTS labs_subject_stage_idx ON labs (subject, stage) WHERE deleted_at IS NULL;

-- 按「学科 + 房间号段」预填 5 位指导老师（后台可逐间改）。
-- 规则：1xx 化学（强基=高中，其余=初中）；2xx 生物=高中；
--       3xx 物理（强基/数字化=高中，吊装=初中）；4xx/5xx 非学科教室不预填。
UPDATE labs SET subject='化学', stage='初中', advisor_name='陈方睿'
 WHERE deleted_at IS NULL AND advisor_name IS NULL
   AND room_code ~ '^1' AND name LIKE '%化学%' AND name NOT LIKE '%强基%';
UPDATE labs SET subject='化学', stage='高中', advisor_name='余莉'
 WHERE deleted_at IS NULL AND advisor_name IS NULL
   AND room_code ~ '^1' AND name LIKE '%化学%' AND name LIKE '%强基%';
UPDATE labs SET subject='生物', stage='高中', advisor_name='王增瑶'
 WHERE deleted_at IS NULL AND advisor_name IS NULL
   AND room_code ~ '^2' AND name LIKE '%生物%';
UPDATE labs SET subject='物理', stage='初中', advisor_name='肖瀚'
 WHERE deleted_at IS NULL AND advisor_name IS NULL
   AND room_code ~ '^3' AND name LIKE '%物理%' AND name LIKE '%吊装%';
UPDATE labs SET subject='物理', stage='高中', advisor_name='王赛兰'
 WHERE deleted_at IS NULL AND advisor_name IS NULL
   AND room_code ~ '^3' AND name LIKE '%物理%'
   AND (name LIKE '%强基%' OR name LIKE '%数字化%');

-- ---------------------------------------------------------------- 2. 器材主数据
-- 器材是全局定义，不属于某一间实验室；危险标签为固定枚举多选：
-- dangerous(危险品) / fire(用火) / electricity(用电) / ppe(需护具)
-- / precursor(易制毒) / teacher_required(需教师在场)
CREATE TABLE IF NOT EXISTS v2_equipment (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code        VARCHAR(64),
  name        VARCHAR(120) NOT NULL,
  model       VARCHAR(80),
  category    VARCHAR(32)  NOT NULL DEFAULT 'general',
  hazard_tags TEXT[]       NOT NULL DEFAULT '{}',
  note        TEXT,
  created_at  TIMESTAMPTZ(6) NOT NULL DEFAULT now(),
  updated_at  TIMESTAMPTZ(6) NOT NULL DEFAULT now(),
  deleted_at  TIMESTAMPTZ(6)
);
CREATE UNIQUE INDEX IF NOT EXISTS v2_equipment_code_uq
  ON v2_equipment (code) WHERE code IS NOT NULL AND deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS v2_equipment_active_idx
  ON v2_equipment (name) WHERE deleted_at IS NULL;

-- 器材 × 实验室：同一器材可挂多间，每间单独记数量与状态（可用/维修/停用）
CREATE TABLE IF NOT EXISTS v2_equipment_lab (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  equipment_id UUID NOT NULL REFERENCES v2_equipment(id) ON DELETE CASCADE,
  lab_id       UUID NOT NULL REFERENCES labs(id) ON DELETE CASCADE,
  quantity     INTEGER      NOT NULL DEFAULT 1,
  status       VARCHAR(16)  NOT NULL DEFAULT 'available',
  created_at   TIMESTAMPTZ(6) NOT NULL DEFAULT now(),
  updated_at   TIMESTAMPTZ(6) NOT NULL DEFAULT now(),
  deleted_at   TIMESTAMPTZ(6)
);
CREATE UNIQUE INDEX IF NOT EXISTS v2_equipment_lab_uq
  ON v2_equipment_lab (equipment_id, lab_id) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS v2_equipment_lab_lab_idx
  ON v2_equipment_lab (lab_id) WHERE deleted_at IS NULL;

-- 申请单器材明细：每选中一件器材写一行，带名称与危险标签快照，
-- 器材被删/改名后历史仍读得懂；时段取申请日期与节次标签。
CREATE TABLE IF NOT EXISTS v2_request_equipment (
  id                    UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  request_type          VARCHAR(24)  NOT NULL DEFAULT 'experiment_request',
  request_id            UUID         NOT NULL,
  lab_id                UUID,
  equipment_id          UUID,
  equipment_lab_id      UUID,
  name_snapshot         VARCHAR(120) NOT NULL,
  hazard_tags_snapshot  TEXT[]       NOT NULL DEFAULT '{}',
  quantity              INTEGER      NOT NULL DEFAULT 1,
  student_id            UUID,
  session_date          DATE,
  period_label          VARCHAR(120),
  created_at            TIMESTAMPTZ(6) NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS v2_request_equipment_usage_idx
  ON v2_request_equipment (equipment_id, created_at DESC);
CREATE INDEX IF NOT EXISTS v2_request_equipment_lab_idx
  ON v2_request_equipment (lab_id, created_at DESC);
CREATE INDEX IF NOT EXISTS v2_request_equipment_student_idx
  ON v2_request_equipment (student_id, created_at DESC);
CREATE INDEX IF NOT EXISTS v2_request_equipment_request_idx
  ON v2_request_equipment (request_type, request_id);

-- 旧设备台账一次性迁入新表（幂等：同一编号只迁一次）
INSERT INTO v2_equipment (code, name, model, category, hazard_tags, note, created_at, updated_at)
SELECT 'LEGACY-' || LEFT(e.id::text, 8), e.name, e.model, e.category,
       CASE WHEN COALESCE(e.hazard_level,'none') <> 'none'
            THEN ARRAY[e.hazard_level]::TEXT[] ELSE '{}'::TEXT[] END,
       e.note, e.created_at, e.updated_at
  FROM v2_lab_equipment e
 WHERE NOT EXISTS (
   SELECT 1 FROM v2_equipment x WHERE x.code = 'LEGACY-' || LEFT(e.id::text, 8)
 );

INSERT INTO v2_equipment_lab (equipment_id, lab_id, quantity, status, created_at, updated_at)
SELECT x.id, e.lab_id, GREATEST(e.quantity,1),
       CASE WHEN e.status IN ('available','maintenance','disabled') THEN e.status ELSE 'available' END,
       e.created_at, e.updated_at
  FROM v2_lab_equipment e
  JOIN v2_equipment x ON x.code = 'LEGACY-' || LEFT(e.id::text, 8)
 WHERE e.lab_id IS NOT NULL
   AND NOT EXISTS (
     SELECT 1 FROM v2_equipment_lab y
      WHERE y.equipment_id = x.id AND y.lab_id = e.lab_id AND y.deleted_at IS NULL
   );

-- ---------------------------------------------------------------- 3. 统一回收站
-- 删除前把整行快照存 JSONB，恢复时按 module 回填；与 v2_deletion_audit 互补
-- （审计只记「谁删了什么」，回收站额外记「删之前长什么样」）。
CREATE TABLE IF NOT EXISTS v2_recycle_bin (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  module       VARCHAR(32)  NOT NULL,
  resource_id  UUID         NOT NULL,
  title        VARCHAR(200),
  payload      JSONB        NOT NULL DEFAULT '{}'::jsonb,
  actor_id     UUID,
  actor_name   VARCHAR(64),
  deleted_at   TIMESTAMPTZ(6) NOT NULL DEFAULT now(),
  restored_at  TIMESTAMPTZ(6),
  restored_by  UUID
);
CREATE INDEX IF NOT EXISTS v2_recycle_bin_active_idx
  ON v2_recycle_bin (module, deleted_at DESC) WHERE restored_at IS NULL;
CREATE INDEX IF NOT EXISTS v2_recycle_bin_resource_idx
  ON v2_recycle_bin (module, resource_id);

-- ---------------------------------------------------------------- 4. 成果删除申请
-- 学生端保留成果入口、发布免审；只有「删除成果」要提交申请，
-- 由老师 / 实验员 / 管理员任一审核通过后才真正删除。
CREATE TABLE IF NOT EXISTS showcase_deletion_requests (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  showcase_id  UUID NOT NULL REFERENCES showcases(id) ON DELETE CASCADE,
  requester_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  reason       VARCHAR(1000),
  status       VARCHAR(16) NOT NULL DEFAULT 'pending',
  reviewed_by  UUID REFERENCES users(id) ON DELETE SET NULL,
  reviewed_at  TIMESTAMPTZ(6),
  review_note  VARCHAR(1000),
  created_at   TIMESTAMPTZ(6) NOT NULL DEFAULT now(),
  updated_at   TIMESTAMPTZ(6) NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS showcase_deletion_pending_uq
  ON showcase_deletion_requests (showcase_id) WHERE status = 'pending';
CREATE INDEX IF NOT EXISTS showcase_deletion_status_idx
  ON showcase_deletion_requests (status, created_at DESC);

-- ---------------------------------------------------------------- 5. 现场证据链
-- 签到时补文字备注与图片（上传 key 数组），不做 AI 识别；
-- 弱网时前端本地暂存，恢复后补传。
ALTER TABLE v2_sessions ADD COLUMN IF NOT EXISTS checkin_note   TEXT;
ALTER TABLE v2_sessions ADD COLUMN IF NOT EXISTS checkin_images TEXT[] NOT NULL DEFAULT '{}';
ALTER TABLE v2_sessions ADD COLUMN IF NOT EXISTS offline_merged BOOLEAN NOT NULL DEFAULT FALSE;

-- ---------------------------------------------------------------- 6. V1 遗留表补齐软删列（C 组）
-- 这几张表在 0019 时没纳入软删规范，导致删除只能硬删、无法进回收站。
-- 统一加 deleted_at，配合 v2_recycle_bin 存删除前快照实现可恢复删除。
ALTER TABLE school_holidays ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ(6);
ALTER TABLE feedbacks       ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ(6);
ALTER TABLE enrollments     ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ(6);
ALTER TABLE notifications   ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ(6);
CREATE INDEX IF NOT EXISTS school_holidays_active_idx ON school_holidays (date) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS feedbacks_active_idx ON feedbacks (created_at DESC) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS enrollments_active_idx ON enrollments (course_id) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS notifications_active_idx ON notifications (user_id, created_at DESC) WHERE deleted_at IS NULL;

-- ---------------------------------------------------------------- 7. 教程文案后台（G 组 N1）
-- 面板说明与三套角色上手步骤都可后台编辑；编辑后进入草稿，需管理员点「发布」才生效，
-- 没配过的条目回退到代码内置文案，保证不会开天窗。
CREATE TABLE IF NOT EXISTS v2_guide_contents (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  scope        VARCHAR(16) NOT NULL,          -- panel / role
  key          VARCHAR(64) NOT NULL,          -- 面板 tab 名 / 角色名
  role         VARCHAR(16) NOT NULL DEFAULT 'all',
  content      JSONB NOT NULL DEFAULT '{}'::jsonb,
  status       VARCHAR(16) NOT NULL DEFAULT 'draft',   -- draft / published
  updated_by   UUID REFERENCES users(id) ON DELETE SET NULL,
  published_at TIMESTAMPTZ(6),
  created_at   TIMESTAMPTZ(6) NOT NULL DEFAULT now(),
  updated_at   TIMESTAMPTZ(6) NOT NULL DEFAULT now(),
  UNIQUE (scope, key, role)
);
CREATE INDEX IF NOT EXISTS v2_guide_contents_status_idx ON v2_guide_contents (status, scope);
