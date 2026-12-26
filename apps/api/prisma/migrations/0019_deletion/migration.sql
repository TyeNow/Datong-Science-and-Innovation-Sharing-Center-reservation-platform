-- ============================================================================
-- 0019 · 记录删除能力支撑
-- 背景：V2 五大模块的主体记录（课题 / 随手记 / 共建 / 量表 / 报告章节 / 分享）
-- 以前一个都删不掉。课题、实验记录、共建、评论已有 deleted_at，走软删；
-- 量表结果、量表模板、报告章节、统计、分享链接带 UNIQUE 约束且可重建，走硬删
-- （软删会挡住「删掉后重新建同 key」），删除痕迹统一写审计表。
-- 本迁移幂等，不改动任何既有业务数据。
-- ============================================================================

-- 1. 删除审计：谁、什么时候、删了哪个模块的哪条记录。硬删也能追溯。
CREATE TABLE IF NOT EXISTS v2_deletion_audit (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_id      UUID REFERENCES users(id) ON DELETE SET NULL,
  actor_name    VARCHAR(64),
  module        VARCHAR(32) NOT NULL,
  resource_id   UUID NOT NULL,
  title         VARCHAR(200),
  mode          VARCHAR(8)  NOT NULL DEFAULT 'soft',
  created_at    TIMESTAMPTZ(6) NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS v2_deletion_audit_time_idx
  ON v2_deletion_audit (created_at DESC);
CREATE INDEX IF NOT EXISTS v2_deletion_audit_module_idx
  ON v2_deletion_audit (module, created_at DESC);

-- 2. 软删表的活跃数据部分索引：列表 / 统计查询都带 deleted_at IS NULL，
--    部分索引比全表索引更小、命中更准。
CREATE INDEX IF NOT EXISTS v2_projects_active_idx
  ON v2_projects (owner_user_id, created_at DESC) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS v2_records_active_idx
  ON v2_experiment_records (project_id, created_at DESC) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS v2_cobuild_active_idx
  ON v2_cobuild_posts (review_status, created_at DESC) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS v2_comments_active_idx
  ON v2_comments (target_type, target_id, created_at) WHERE deleted_at IS NULL;
