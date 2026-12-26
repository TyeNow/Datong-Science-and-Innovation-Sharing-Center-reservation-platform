-- 0002_structured_reject_reason
-- 目的：把"驳回理由"从自由文本改为六档结构化枚举 + 可选补充说明，
--       并记录教师/管理员代学生提交时的操作者。
-- 幂等：全部使用 IF NOT EXISTS，可重复执行。

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'RejectReasonCode') THEN
    CREATE TYPE "RejectReasonCode" AS ENUM (
      'safety', 'materials', 'equipment', 'time_conflict', 'procedure', 'other'
    );
  END IF;
END
$$;

ALTER TABLE experiment_requests
  ADD COLUMN IF NOT EXISTS reject_reason_code "RejectReasonCode",
  ADD COLUMN IF NOT EXISTS reject_reason_detail TEXT,
  ADD COLUMN IF NOT EXISTS submitted_by UUID REFERENCES users(id);

-- 历史 rejected 行回填 other，否则下面的 CHECK 无法建立
UPDATE experiment_requests
   SET reject_reason_code = 'other'
 WHERE status = 'rejected' AND reject_reason_code IS NULL;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'experiment_requests_reject_reason_chk'
  ) THEN
    ALTER TABLE experiment_requests
      ADD CONSTRAINT experiment_requests_reject_reason_chk
      CHECK (
        (status <> 'rejected' AND reject_reason_code IS NULL)
        OR (status = 'rejected' AND reject_reason_code IS NOT NULL)
      );
  END IF;
END
$$;

CREATE INDEX IF NOT EXISTS experiment_requests_reject_code_idx
  ON experiment_requests (reject_reason_code);

CREATE INDEX IF NOT EXISTS experiment_requests_submitted_by_idx
  ON experiment_requests (submitted_by);
