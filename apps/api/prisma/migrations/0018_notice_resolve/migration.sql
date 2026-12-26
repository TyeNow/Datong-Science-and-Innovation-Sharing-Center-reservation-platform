-- ============================================================================
-- 0018 · 待办型通知闭环
-- 背景：「待审预约 / 待审自主实验」这类通知会发给所有管理员，属于「待办」而非
-- 「结果」。以前审核通过 / 驳回 / 撤回时只给学生推结果通知，管理员那条待办通知
-- 永远不清理，于是铃铛里一直挂着「待审 XXX」，未读数也不下降。
-- 方案：加 resolved_at 语义列；审核事务内闭环；列表与未读数默认排除已闭环项。
-- 本迁移幂等，可重复执行；不改动任何业务表、不删除任何历史通知。
-- ============================================================================

ALTER TABLE notifications
  ADD COLUMN IF NOT EXISTS resolved_at TIMESTAMPTZ(6);

CREATE INDEX IF NOT EXISTS notifications_active_idx
  ON notifications (user_id, resolved_at, created_at DESC);

-- 一次性回填：把业务单已不再待审、却仍挂在铃铛里的历史待办通知标记为已闭环。
-- 只标记，不删除，历史记录仍可通过 include_resolved=1 查回。
UPDATE notifications n
   SET resolved_at = COALESCE(n.read_at, now()),
       read_at     = COALESCE(n.read_at, now())
 WHERE n.resolved_at IS NULL
   AND n.event IN ('reservation_pending', 'experiment_pending', 'cobuild_pending')
   AND (
     (n.event = 'reservation_pending' AND EXISTS (
        SELECT 1 FROM reservations r
         WHERE r.id = n.resource_id AND r.status <> 'pending'))
     OR
     (n.event = 'experiment_pending' AND EXISTS (
        SELECT 1 FROM experiment_requests e
         WHERE e.id = n.resource_id AND e.status <> 'pending'))
     OR
     (n.event = 'cobuild_pending' AND NOT EXISTS (
        SELECT 1 FROM v2_cobuild_posts c
         WHERE c.id = n.resource_id AND c.review_status = 'pending' AND c.deleted_at IS NULL))
   );
