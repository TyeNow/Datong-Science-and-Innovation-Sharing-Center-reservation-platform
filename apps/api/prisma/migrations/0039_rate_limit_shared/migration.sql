-- V2.4 · 限流计数共享存储（灵感 #127-1）
--
-- 之前所有限流计数都在 api 进程内存里：容器重启即清零，多副本各算各的。
-- 现在改成 PostgreSQL 原子计数表，所有副本共享同一份，重启不丢。
--
-- 计数逻辑在服务端用一条 INSERT ... ON CONFLICT DO UPDATE ... RETURNING 完成：
-- 窗口没过期就 hits+1，过期就把窗口重置成 now() 并从 1 重数。
-- 单条 SQL + 主键冲突保证原子性，不需要先 SELECT 再 UPDATE，也就没有竞态。
CREATE TABLE IF NOT EXISTS rate_limit_counters (
  scope        text        NOT NULL,
  bucket_key   text        NOT NULL,
  window_start timestamptz NOT NULL DEFAULT now(),
  hits         integer     NOT NULL DEFAULT 1,
  expires_at   timestamptz NOT NULL,
  PRIMARY KEY (scope, bucket_key)
);

-- 过期行靠概率触发的清理扫掉；有索引才不会全表扫。
CREATE INDEX IF NOT EXISTS rate_limit_counters_expires_idx
  ON rate_limit_counters (expires_at);

COMMENT ON TABLE rate_limit_counters IS '限流计数共享存储；scope 区分限流器，bucket_key 为 IP/账号/路由族等维度';
COMMENT ON COLUMN rate_limit_counters.hits IS '当前窗口内已发生的请求数，超过阈值即 429';
