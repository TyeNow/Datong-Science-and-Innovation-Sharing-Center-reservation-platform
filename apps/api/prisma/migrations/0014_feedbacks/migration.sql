-- 意见反馈：教师 / 学生提交，实验员（管理员）接收、回复、流转状态。
-- 全脚本幂等：容器每次启动都会跑 migrate deploy，重复执行不应报错。

DO $$ BEGIN
  CREATE TYPE "FeedbackCategory" AS ENUM ('lab', 'reservation', 'course', 'account', 'showcase', 'other');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE TYPE "FeedbackStatus" AS ENUM ('pending', 'processing', 'resolved', 'closed');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

CREATE TABLE IF NOT EXISTS "feedbacks" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "user_id" UUID NOT NULL,
  "category" "FeedbackCategory" NOT NULL DEFAULT 'other',
  "title" VARCHAR(120) NOT NULL,
  "content" TEXT NOT NULL,
  "contact" VARCHAR(120),
  "status" "FeedbackStatus" NOT NULL DEFAULT 'pending',
  "reply" TEXT,
  "replied_by" UUID,
  "replied_at" TIMESTAMPTZ(6),
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "feedbacks_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "feedbacks_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "feedbacks_replied_by_fkey" FOREIGN KEY ("replied_by") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE
);

CREATE INDEX IF NOT EXISTS "feedbacks_user_id_created_at_idx" ON "feedbacks"("user_id", "created_at" DESC);
CREATE INDEX IF NOT EXISTS "feedbacks_status_created_at_idx" ON "feedbacks"("status", "created_at" DESC);
