-- V2.4 · 未成年人授权完整闭环（灵感 5）
--
-- 背景：此前成果表上有三个字段（consent_status / consent_verified_by / consent_verified_at），
-- 但它们是「挂在单条成果上的手填状态」，不是「一份授权」：
--   - 管理员只能一条条去改，改完没有记录谁改的、为什么改；
--   - 家长撤回授权后，系统不知道该下架哪些内容 —— 撤回这件事根本无处可提；
--   - 授权有有效期这件事，此前完全没有地方记录，也就无从提醒；
--   - 家长没有账号，无法自助签署或撤回 —— 只能通过微信/电话口头传达，由管理员代填。
--
-- 本次建两张表，把「授权」从字段提升为一等公民：
--
--   1) v2_consent_records —— 一名学生一份授权（可多版本，按当前有效版本取用）
--        - guardian_name / guardian_relation：监护人身份
--        - scope：授权范围（公开范围，逗号分隔的受控枚举）
--        - status：pending 待签 / signed 已签待核 / verified 已核验 / rejected 已驳回
--                  / expired 已到期 / revoked 已撤回
--        - valid_from / expires_at：有效期，到期自动失效
--        - signature_text：电子签署留痕（签署人姓名 + 勾选项摘要）
--        - revoked_at / revoke_reason：撤回留痕
--
--   2) v2_consent_events —— 授权事件流水（签署 / 核验 / 驳回 / 到期 / 撤回）
--        单独一张流水表而不是在主表上覆盖，是为了让「家长什么时候撤的、
--        撤之前有没有核验过」这类问题有据可查 —— 撤回后主表状态被改写，
--        但历史不能丢。
--
-- 关键设计：
--   - 授权挂在「学生」上而不是「某条成果」上。家长撤回的是「这个孩子的授权」，
--     不是「某篇文章的授权」。成果侧通过 student_id 关联生效。
--   - scope 受控枚举：公开范围与成果可见性口径对齐，避免授权范围比成果可见性宽。
--   - 不存家长身份证号等敏感信息，只存监护人姓名与关系。

-- 1) 授权主表
CREATE TABLE IF NOT EXISTS v2_consent_records (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  student_id     uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  school_year    varchar(16) NOT NULL DEFAULT '',
  -- 监护人
  guardian_name  varchar(80) NOT NULL,
  guardian_relation varchar(24) NOT NULL DEFAULT 'parent',
  guardian_contact varchar(120),
  -- 授权范围：public（可对外公开）/ school（校内展示）/ photo（含照片影像）
  scope          varchar(120) NOT NULL DEFAULT 'school',
  -- pending / signed / verified / rejected / expired / revoked
  status         varchar(16) NOT NULL DEFAULT 'pending',
  -- 电子签署留痕
  signature_text varchar(2000),
  signed_at      timestamptz(6),
  signed_by      varchar(80),
  -- 家长免账号操作入口（签署 / 撤回）。家长没有账号，靠这条一次性链接。
  access_token   varchar(48) UNIQUE,
  -- 核验
  verified_by    uuid REFERENCES users(id) ON DELETE SET NULL,
  verified_at    timestamptz(6),
  verify_note    varchar(1000),
  -- 有效期
  valid_from     timestamptz(6),
  expires_at     timestamptz(6),
  -- 撤回
  revoked_at     timestamptz(6),
  revoke_reason  varchar(1000),
  revoked_by     uuid REFERENCES users(id) ON DELETE SET NULL,
  note           varchar(1000),
  created_by     uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at     timestamptz(6) NOT NULL DEFAULT now(),
  updated_at     timestamptz(6) NOT NULL DEFAULT now(),
  deleted_at     timestamptz(6)
);

CREATE INDEX IF NOT EXISTS v2_consent_records_student_idx
  ON v2_consent_records(student_id, created_at DESC);
CREATE INDEX IF NOT EXISTS v2_consent_records_status_idx
  ON v2_consent_records(status, created_at DESC);
CREATE INDEX IF NOT EXISTS v2_consent_records_expires_idx
  ON v2_consent_records(expires_at) WHERE deleted_at IS NULL;

-- 状态约束
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'v2_consent_records_status_check'
  ) THEN
    ALTER TABLE v2_consent_records
      ADD CONSTRAINT v2_consent_records_status_check
      CHECK (status IN ('pending','signed','verified','rejected','expired','revoked'));
  END IF;
END$$;

-- 授权范围约束：只允许三种，且 public 必须显式出现
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'v2_consent_records_scope_check'
  ) THEN
    ALTER TABLE v2_consent_records
      ADD CONSTRAINT v2_consent_records_scope_check
      CHECK (scope ~ '^(school|public|photo)(,(school|public|photo))*$');
  END IF;
END$$;

-- 2) 授权事件流水
CREATE TABLE IF NOT EXISTS v2_consent_events (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  consent_id    uuid NOT NULL REFERENCES v2_consent_records(id) ON DELETE CASCADE,
  student_id    uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  -- created / signed / verified / rejected / expired / revoked / reminder_sent / content_hidden
  event         varchar(24) NOT NULL,
  detail        varchar(1000),
  actor_id      uuid REFERENCES users(id) ON DELETE SET NULL,
  actor_name    varchar(80),
  payload       jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at    timestamptz(6) NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS v2_consent_events_consent_idx
  ON v2_consent_events(consent_id, created_at DESC);
CREATE INDEX IF NOT EXISTS v2_consent_events_student_idx
  ON v2_consent_events(student_id, created_at DESC);
CREATE INDEX IF NOT EXISTS v2_consent_events_event_idx
  ON v2_consent_events(event, created_at DESC);

-- 事件类型约束
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'v2_consent_events_event_check'
  ) THEN
    ALTER TABLE v2_consent_events
      ADD CONSTRAINT v2_consent_events_event_check
      CHECK (event IN ('created','signed','verified','rejected','expired','revoked',
                       'reminder_sent','content_hidden'));
  END IF;
END$$;
