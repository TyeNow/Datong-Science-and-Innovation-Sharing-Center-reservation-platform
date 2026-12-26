-- V2.0 更新 · 预约审核增强
-- 铁律沿用 0015：只 CREATE 新表，不 ALTER 任何 V1.0 表；全脚本幂等，线上零停机。
-- V1 reservations 表结构一字不改，扩展信息全部放在独立表里，避免影响已上线的占用排他约束。

-- 预约审核扩展元数据：审核人、驳回原因、取消原因、完成人、代预约归属等
CREATE TABLE IF NOT EXISTS ops_reservation_meta (
  reservation_id        UUID PRIMARY KEY REFERENCES reservations(id) ON DELETE CASCADE,
  reviewed_by           UUID REFERENCES users(id) ON DELETE SET NULL,
  reviewed_at           TIMESTAMPTZ(6),
  review_note           TEXT,
  reject_reason_code    VARCHAR(32),
  reject_reason_detail  TEXT,
  cancel_reason         TEXT,
  cancel_by             UUID REFERENCES users(id) ON DELETE SET NULL,
  cancelled_at          TIMESTAMPTZ(6),
  completed_at          TIMESTAMPTZ(6),
  completed_by          UUID REFERENCES users(id) ON DELETE SET NULL,
  created_by            UUID REFERENCES users(id) ON DELETE SET NULL,
  on_behalf_of_user_id  UUID REFERENCES users(id) ON DELETE SET NULL,
  admin_note            TEXT,
  created_at            TIMESTAMPTZ(6) NOT NULL DEFAULT now(),
  updated_at            TIMESTAMPTZ(6) NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ops_res_meta_reviewed_idx ON ops_reservation_meta(reviewed_at);
CREATE INDEX IF NOT EXISTS ops_res_meta_owner_idx ON ops_reservation_meta(on_behalf_of_user_id);

-- 预约操作时间线：每一次状态变更都留痕，详情抽屉直接展示
CREATE TABLE IF NOT EXISTS ops_reservation_events (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  reservation_id  UUID NOT NULL REFERENCES reservations(id) ON DELETE CASCADE,
  action          VARCHAR(32) NOT NULL,
  actor_id        UUID REFERENCES users(id) ON DELETE SET NULL,
  actor_name      VARCHAR(64),
  from_status     VARCHAR(16),
  to_status       VARCHAR(16),
  note            TEXT,
  created_at      TIMESTAMPTZ(6) NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ops_res_events_res_idx ON ops_reservation_events(reservation_id, created_at);
CREATE INDEX IF NOT EXISTS ops_res_events_created_idx ON ops_reservation_events(created_at DESC);

-- 已过期 / 已完成状态过去无人写入，补一个可重复执行的生命周期刷新函数。
-- 只在读取列表前调用，不额外起 cron；已结束且未被确认完成的 approved 自动转 expired。
CREATE OR REPLACE FUNCTION ops_refresh_reservation_lifecycle() RETURNS INTEGER AS $$
DECLARE
  affected INTEGER;
BEGIN
  UPDATE reservations
     SET status = 'expired', updated_at = now()
   WHERE status = 'approved'
     AND deleted_at IS NULL
     AND ends_at < now();
  GET DIAGNOSTICS affected = ROW_COUNT;
  RETURN affected;
END;
$$ LANGUAGE plpgsql;
