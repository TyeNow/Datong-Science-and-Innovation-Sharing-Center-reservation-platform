-- V2.6.4 · 学生成果公开申请 + 系统设置表
-- 0044_showcase_public_request_system_settings
--
-- 背景：
--   1) 学生成果与首页成果墙是两份数据。学生成果默认只在后台自己可见，
--      要上首页得先「申请公开」，由本班教师或管理员审核。
--      原来只有 status(published/rejected) 与 visibility，
--      没有「学生已申请、等审核」这个中间态，
--      导致无法区分「没申请」和「申请了还没人管」。
--   2) 管理员「系统设置」需要维护模式、重启请求等带说明与审计的状态，
--      feature_flags 是业务灰度用的（key + enabled + rollouts），语义不合适。

-- ---------- 学生成果的公开申请状态 ----------
-- 枚举类型必须与 schema.prisma 的 ShowcasePublicRequest 一致。
-- 若建成 VARCHAR + CHECK，Prisma 生成的 SQL 会带 ::"ShowcasePublicRequest" 转换，
-- 而库里没有这个类型，于是所有 showcases 写入与筛选都报 42704。
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'ShowcasePublicRequest') THEN
    CREATE TYPE "ShowcasePublicRequest" AS ENUM ('none', 'pending', 'approved', 'rejected');
  END IF;
END
$$;

ALTER TABLE showcases
  ADD COLUMN IF NOT EXISTS public_request "ShowcasePublicRequest" NOT NULL DEFAULT 'none';

ALTER TABLE showcases
  ADD COLUMN IF NOT EXISTS public_request_note VARCHAR(500),
  ADD COLUMN IF NOT EXISTS public_request_at   TIMESTAMPTZ(6),
  ADD COLUMN IF NOT EXISTS public_reviewed_by  UUID,
  ADD COLUMN IF NOT EXISTS public_reviewed_at  TIMESTAMPTZ(6);

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
     WHERE conrelid = 'showcases'::regclass AND conname = 'showcases_public_reviewed_by_fkey'
  ) THEN
    ALTER TABLE showcases
      ADD CONSTRAINT showcases_public_reviewed_by_fkey
      FOREIGN KEY (public_reviewed_by) REFERENCES users (id) ON DELETE SET NULL;
  END IF;
END $$;

-- 后台审核列表按「待审核优先 + 时间倒序」查，走这个索引
CREATE INDEX IF NOT EXISTS showcases_public_request_idx
  ON showcases (public_request, created_at DESC)
  WHERE deleted_at IS NULL;

COMMENT ON COLUMN showcases.public_request IS
  '学生成果的公开申请流转：none 未申请 / pending 待审核 / approved 已通过 / rejected 已驳回。';
COMMENT ON COLUMN showcases.public_request_note IS
  '公开申请被驳回的原因，直接展示给学生看。';

-- ---------- 系统设置 ----------
CREATE TABLE IF NOT EXISTS system_settings (
  key        VARCHAR(64) PRIMARY KEY,
  value      JSONB       NOT NULL DEFAULT '{}'::jsonb,
  updated_by UUID,
  updated_at TIMESTAMPTZ(6) NOT NULL DEFAULT now()
);

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
     WHERE conrelid = 'system_settings'::regclass AND conname = 'system_settings_updated_by_fkey'
  ) THEN
    ALTER TABLE system_settings
      ADD CONSTRAINT system_settings_updated_by_fkey
      FOREIGN KEY (updated_by) REFERENCES users (id) ON DELETE SET NULL;
  END IF;
END $$;

COMMENT ON TABLE system_settings IS
  '管理员系统设置：维护模式、重启请求等。改动写 audit_logs 留痕。';
