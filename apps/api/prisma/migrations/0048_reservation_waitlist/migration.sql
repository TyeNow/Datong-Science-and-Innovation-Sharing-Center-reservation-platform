-- V2.9.5 · 预约候补/排队
--
-- 候补记录独立于 reservations 主表：主表有 GiST 时段排他约束
-- (reservations_no_overlap)，候补若写进主表会误占时段。
-- 候补只在正式预约被取消/驳回/过期释放时段后，按先来后到 FIFO 转正。
-- 本表仅用于时段排队与递补，不含任何到场核验字段。

CREATE TABLE IF NOT EXISTS reservation_waitlists (
  id                     uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  lab_id                 uuid NOT NULL REFERENCES labs(id),
  user_id                uuid NOT NULL REFERENCES users(id),
  date                   date NOT NULL,
  period_ids             uuid[] NOT NULL,
  starts_at              timestamptz(6) NOT NULL,
  ends_at                timestamptz(6) NOT NULL,
  status                 varchar(16) NOT NULL DEFAULT 'waiting',
  client_token           varchar(64) NOT NULL,
  promoted_reservation_id uuid,
  remark                 text,
  created_at             timestamptz(6) NOT NULL DEFAULT now(),
  updated_at             timestamptz(6) NOT NULL DEFAULT now(),
  CONSTRAINT reservation_waitlists_status_chk
    CHECK (status IN ('waiting', 'promoted', 'cancelled'))
);

-- FIFO 转正扫描：按实验室+日期+活跃状态+创建时间
CREATE INDEX IF NOT EXISTS idx_waitlist_fifo
  ON reservation_waitlists (lab_id, date, status, created_at);
CREATE INDEX IF NOT EXISTS idx_waitlist_user
  ON reservation_waitlists (user_id, created_at);

-- 幂等：同一 client_token 只入队一次
CREATE UNIQUE INDEX IF NOT EXISTS reservation_waitlists_token_unique
  ON reservation_waitlists (client_token);

-- 同一用户+实验室+日期+节次只允许一条活跃候补，防止反复排队。
-- period_ids 是数组，btree 支持数组比较，可用于部分唯一索引。
CREATE UNIQUE INDEX IF NOT EXISTS reservation_waitlists_active_unique
  ON reservation_waitlists (user_id, lab_id, date, period_ids)
  WHERE status = 'waiting';
