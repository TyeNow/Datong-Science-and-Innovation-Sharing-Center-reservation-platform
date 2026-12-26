-- V2.1 · 补齐自主实验申请通过后的预约审核痕迹
--
-- 背景：学生自主实验申请审核通过时，旧代码只把关联预约的 status 改成 'approved'，
-- 没有写 ops_reservation_meta.reviewed_at，也没有写 ops_reservation_events。
-- 后果有两处：
--   1) 预约详情里的「审核时间线」是空的，看不出这条预约是怎么通过的；
--   2) 转化漏斗若按「曾通过的痕迹」统计，这批预约会被漏掉。
-- 代码侧已在 0024 之后的版本补上实时写入，这里只补历史存量。
--
-- 关于时间与操作人：
--   experiment_requests 表本身不记录审核人与审核时间（这是旧表设计的缺口），
--   所以历史数据只能用「申请最后更新时间」近似审核时间，
--   操作人留空 —— 宁可信息缺一点，也不要编造出一个人名。
--   新产生的数据由代码实时写入 reviewed_by / reviewed_at，是准确的。

-- 1) 审核痕迹（meta）
INSERT INTO ops_reservation_meta (reservation_id, reviewed_at, updated_at)
SELECT er.reservation_id, er.updated_at, now()
  FROM experiment_requests er
  JOIN reservations r ON r.id = er.reservation_id
 WHERE er.status = 'approved'
   AND er.reservation_id IS NOT NULL
   AND er.deleted_at IS NULL
   AND r.deleted_at IS NULL
   AND r.status IN ('approved','completed','expired')
   AND NOT EXISTS (
     SELECT 1 FROM ops_reservation_meta m
      WHERE m.reservation_id = er.reservation_id
        AND m.reviewed_at IS NOT NULL
   )
ON CONFLICT (reservation_id) DO UPDATE
   SET reviewed_at = COALESCE(ops_reservation_meta.reviewed_at, EXCLUDED.reviewed_at),
       updated_at = now();

-- 2) 时间线事件
INSERT INTO ops_reservation_events
  (reservation_id, action, actor_id, actor_name, from_status, to_status, note, created_at)
SELECT er.reservation_id,
       'approve',
       NULL,
       '管理员',
       'pending',
       'approved',
       '自主实验申请审核通过（V2.1 历史补录）',
       er.updated_at
  FROM experiment_requests er
  JOIN reservations r ON r.id = er.reservation_id
 WHERE er.status = 'approved'
   AND er.reservation_id IS NOT NULL
   AND er.deleted_at IS NULL
   AND r.deleted_at IS NULL
   AND r.status IN ('approved','completed','expired')
   AND NOT EXISTS (
     SELECT 1 FROM ops_reservation_events e
      WHERE e.reservation_id = er.reservation_id
        AND e.to_status = 'approved'
   );
