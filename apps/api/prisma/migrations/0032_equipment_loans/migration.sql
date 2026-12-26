-- V2.4 · 器材领用 — 归还 — 损耗闭环
--
-- 背景：系统里器材有「数量 / 状态 / 使用率」，但没有领用单。
-- 学生借了 3 个烧杯、实际烧坏 1 个，系统不知道；实验室的烧杯快用完了也没人知道。
-- 现有 v2_consumable_logs 只记耗材名，不指向 v2_equipment，且只有 take/return 两种动作，
-- 记不下「完好 / 损坏 / 缺失」这个关键信息。
--
-- 本次补三样：
--   1) v2_equipment_loans —— 器材领用单：借用 → 归还，归还时登记完好/损坏/缺失；
--   2) v2_equipment_lab 加三列 —— 告警阈值、累计损坏、累计缺失；
--   3) 可用数量 = quantity - 未归还的借出数 - 累计损坏 - 累计缺失。

-- 1) 领用单
CREATE TABLE IF NOT EXISTS v2_equipment_loans (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  equipment_id   uuid NOT NULL REFERENCES v2_equipment(id) ON DELETE CASCADE,
  equipment_lab_id uuid REFERENCES v2_equipment_lab(id) ON DELETE SET NULL,
  lab_id         uuid NOT NULL REFERENCES labs(id) ON DELETE CASCADE,
  session_id     uuid REFERENCES v2_sessions(id) ON DELETE SET NULL,
  borrower_id    uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  quantity       integer NOT NULL DEFAULT 1,
  unit           varchar(24) NOT NULL DEFAULT '件',
  name_snapshot  varchar(120) NOT NULL,
  -- borrowed / returned / lost
  status         varchar(16) NOT NULL DEFAULT 'borrowed',
  -- 归还时登记：intact 完好 / damaged 损坏 / missing 缺失
  condition      varchar(16),
  returned_qty   integer,
  returned_by    uuid REFERENCES users(id) ON DELETE SET NULL,
  returned_at    timestamptz(6),
  note           varchar(1000),
  created_at     timestamptz(6) NOT NULL DEFAULT now(),
  updated_at     timestamptz(6) NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS v2_equipment_loans_status_idx
  ON v2_equipment_loans(status, created_at DESC);
CREATE INDEX IF NOT EXISTS v2_equipment_loans_lab_idx
  ON v2_equipment_loans(lab_id, created_at DESC);
CREATE INDEX IF NOT EXISTS v2_equipment_loans_borrower_idx
  ON v2_equipment_loans(borrower_id, created_at DESC);
CREATE INDEX IF NOT EXISTS v2_equipment_loans_equipment_idx
  ON v2_equipment_loans(equipment_id, status);

-- 2) 库存台账列（挂在器材×实验室上，数量本来就是这层的概念）
ALTER TABLE v2_equipment_lab
  ADD COLUMN IF NOT EXISTS stock_threshold integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS damaged_count integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS missing_count integer NOT NULL DEFAULT 0;

-- 3) 归还状态约束：只能是这三个值
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'v2_equipment_loans_condition_check'
  ) THEN
    ALTER TABLE v2_equipment_loans
      ADD CONSTRAINT v2_equipment_loans_condition_check
      CHECK (condition IS NULL OR condition IN ('intact','damaged','missing'));
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'v2_equipment_loans_status_check'
  ) THEN
    ALTER TABLE v2_equipment_loans
      ADD CONSTRAINT v2_equipment_loans_status_check
      CHECK (status IN ('borrowed','returned','lost'));
  END IF;
END$$;
