-- V2.4 · 接口幂等键全链路化（灵感 #127-4）
--
-- 全局拦截器复用已有的 idempotency_keys 表，表结构不用改。
-- 但从此每个带 Idempotency-Key 的写请求都会落一行，它从「只有四个 V1
-- 创建接口偶尔写」变成了一张真正的流水表。#103 已经在 reconcile_runs 上
-- 踩过「流水无限增长」的坑，这里补一个 created_at 索引，
-- 让服务端 1% 概率的 24 小时过期清理不走全表扫。
CREATE INDEX IF NOT EXISTS idempotency_keys_created_idx
  ON idempotency_keys (created_at);

COMMENT ON TABLE idempotency_keys IS '写接口幂等键：V1 四个服务在业务事务内使用 client_token；V2.4 起全局拦截器使用 g: 前缀的 Idempotency-Key，两者共用本表但命名空间隔离';
