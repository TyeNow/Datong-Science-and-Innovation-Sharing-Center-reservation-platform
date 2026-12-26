-- V2.4.35 · 账号唯一键改为「仅存活账号唯一」
-- 0042_users_principal_live_unique
--
-- 背景：users.principal 原本是全表 UNIQUE，回收站软删的行也占着登录名。
-- V2.4.33 为了让同名学生能重新注册，加了「复活占位账号」逻辑：把软删行
-- UPDATE 回存活状态。但那是同一个 id —— 77 个指向 users 的外键里包含整套
-- 成长档案（v2_sessions / v2_snapshots / v2_failure_cases / v2_consent_records /
-- v2_scale_results / v2_report_sections …）都挂在这个 id 上，于是
-- 「同名不同人」重新注册会完整继承前一个人的成长数据，属隐私/身份混淆风险。
--
-- 正解是让软删行不再占登录名：唯一性只对 deleted_at IS NULL 的行生效。
-- 这样同名注册直接 INSERT 一条全新 id 的账号，旧账号连同其成长档案保持软删
-- 可追溯，两者身份彻底隔离。注册代码里的「复活」分支随之整个删除。
--
-- 安全性：77 个指向 users 的外键全部引用 id（主键），没有任何外键引用
-- principal 列，DROP CONSTRAINT 不会被依赖阻塞。原全表唯一约束已保证
-- 「存活账号之间」不存在同名，因此新建部分唯一索引不会与现有数据冲突。

-- 0001_init 用的是列级 `principal TEXT NOT NULL UNIQUE`，PostgreSQL 会生成
-- 名为 users_principal_key 的 UNIQUE 约束。但灾备重建 / 手工改过库的场景里，
-- 这个唯一键也可能是同名 UNIQUE INDEX 形态，DROP CONSTRAINT 对它无效。
-- 用 DO 块按系统目录判断形态分别删除，保证两种起点都落到同一个终态。
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM pg_constraint
     WHERE conrelid = 'users'::regclass AND conname = 'users_principal_key'
       AND contype = 'u'
  ) THEN
    ALTER TABLE "users" DROP CONSTRAINT "users_principal_key";
  ELSIF EXISTS (
    SELECT 1 FROM pg_indexes
     WHERE schemaname = current_schema() AND tablename = 'users'
       AND indexname = 'users_principal_key'
  ) THEN
    DROP INDEX "users_principal_key";
  END IF;
END $$;

-- 兜底：无论上面命中哪个分支，全表唯一键都不能残留，否则软删账号仍占登录名。
DROP INDEX IF EXISTS "users_principal_key";
DROP INDEX IF EXISTS "users_principal_live_key";
CREATE UNIQUE INDEX "users_principal_live_key"
  ON "users" ("principal") WHERE deleted_at IS NULL;

COMMENT ON INDEX "users_principal_live_key" IS
  '登录名唯一性仅约束存活账号；软删账号让出登录名，同名重新注册会拿到全新 id，不继承旧成长档案。';
