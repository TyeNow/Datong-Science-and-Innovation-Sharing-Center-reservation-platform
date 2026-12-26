-- 自助注册审核：新增字段均为可空或有默认值，存量用户直接视为已审核。
CREATE TYPE "UserApprovalStatus" AS ENUM ('pending', 'approved', 'rejected');

ALTER TABLE "users"
  ADD COLUMN "approval_status" "UserApprovalStatus" NOT NULL DEFAULT 'approved',
  ADD COLUMN "registration_submitted_at" TIMESTAMPTZ(6),
  ADD COLUMN "registration_reviewed_at" TIMESTAMPTZ(6),
  ADD COLUMN "registration_reviewed_by" UUID,
  ADD COLUMN "registration_reject_reason" TEXT;

CREATE INDEX "users_approval_status_created_at_idx"
  ON "users"("approval_status", "created_at");
