-- V2.4 #7 · 家长端反馈回传
-- 0037_parent_feedback

-- ============================================================
-- 1. 简报订阅补字段：有效期 + 停用原因
-- ============================================================
ALTER TABLE v2_digest_subscriptions
  ADD COLUMN IF NOT EXISTS expires_at TIMESTAMPTZ(6);

ALTER TABLE v2_digest_subscriptions
  ADD COLUMN IF NOT EXISTS disabled_reason VARCHAR(200);

ALTER TABLE v2_digest_subscriptions
  ADD COLUMN IF NOT EXISTS last_viewed_at TIMESTAMPTZ(6);

COMMENT ON COLUMN v2_digest_subscriptions.expires_at IS
  '家长链接有效期；为空表示长期有效。到期后链接自动失效。';
COMMENT ON COLUMN v2_digest_subscriptions.disabled_reason IS
  '停用原因，如「孩子要求不看了」「学期结束」。停用不删除链接，便于恢复。';

-- ============================================================
-- 2. 家长可见性配置：哪些内容不给家长看
-- ============================================================
CREATE TABLE IF NOT EXISTS v2_digest_visibility (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  student_id  UUID          NOT NULL,
  scope       VARCHAR(24)   NOT NULL,
              -- projects 课题 / records 实验记录 / contributions 共建贡献
              -- failures 失败档案 / scales 量表 / assessments 教师评语 / report 成长报告
  visible     BOOLEAN       NOT NULL DEFAULT TRUE,
  note        VARCHAR(300),
  created_at  TIMESTAMPTZ(6) NOT NULL DEFAULT now(),
  updated_at  TIMESTAMPTZ(6) NOT NULL DEFAULT now(),
  UNIQUE (student_id, scope)
);

CREATE INDEX IF NOT EXISTS v2_digest_visibility_student_idx
  ON v2_digest_visibility (student_id);

COMMENT ON TABLE v2_digest_visibility IS
  '家长能看到什么：按内容维度逐项开关。默认全部可见，收起由学生或教师决定。';

-- ============================================================
-- 3. 家长回执（家长写的一句话，回传到学生端）
-- ============================================================
CREATE TABLE IF NOT EXISTS v2_parent_feedback (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  student_id  UUID          NOT NULL,
  subscription_id UUID,
  -- 类型：ack 看过 / praise 表扬 / concern 有疑问 / suggest 建议
  kind        VARCHAR(16)   NOT NULL DEFAULT 'ack',
  content     VARCHAR(1000) NOT NULL,
  -- 是否已读（学生端看过）
  read_at     TIMESTAMPTZ(6),
  created_at  TIMESTAMPTZ(6) NOT NULL DEFAULT now(),
  deleted_at  TIMESTAMPTZ(6)
);

CREATE INDEX IF NOT EXISTS v2_parent_feedback_student_idx
  ON v2_parent_feedback (student_id, created_at DESC) WHERE deleted_at IS NULL;

ALTER TABLE v2_parent_feedback
  DROP CONSTRAINT IF EXISTS v2_parent_feedback_kind_check;
ALTER TABLE v2_parent_feedback
  ADD CONSTRAINT v2_parent_feedback_kind_check
  CHECK (kind IN ('ack', 'praise', 'concern', 'suggest'));

COMMENT ON TABLE v2_parent_feedback IS
  '家长回执：家长在简报页写的一���话，回传到学生端。不做打分、不做评价汇总。';
