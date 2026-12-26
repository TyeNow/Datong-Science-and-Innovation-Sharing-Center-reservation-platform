-- V2.1 · 清理历史对账记录（reconcile_runs）
--
-- 背景：reconcile_runs 每 5 分钟 × 5 个 job 各写一行，一天 1440 行。
-- 应用侧已加入自动清理（保留最近 7 天 / 最多 2000 行），
-- 但历史上已经堆积的行需要一次性清掉。
--
-- 只删已结束的记录（status <> 'running'），正在跑的任务不动。

DELETE FROM reconcile_runs
 WHERE status <> 'running'
   AND started_at < now() - interval '7 days';

-- 行数兜底：即使还在 7 天内，超过 2000 行也删最旧的
DELETE FROM reconcile_runs
 WHERE id IN (
   SELECT id FROM reconcile_runs
    WHERE status <> 'running'
    ORDER BY started_at DESC
    OFFSET 2000
 );
