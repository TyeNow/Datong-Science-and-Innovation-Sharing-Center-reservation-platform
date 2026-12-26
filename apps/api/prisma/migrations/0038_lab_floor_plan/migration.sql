-- V2.4 #8 · 实验室实时占用平面图
-- 0038_lab_floor_plan

-- ============================================================
-- 1. 楼层面板：一层楼一张平面图
-- ============================================================
CREATE TABLE IF NOT EXISTS v2_lab_floor_plans (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  building    VARCHAR(32)   NOT NULL,
  title       VARCHAR(64)   NOT NULL DEFAULT '',
  -- 底图网格列数（行数按格子数自动算）
  cols        INTEGER       NOT NULL DEFAULT 4,
  note        VARCHAR(300),
  created_at  TIMESTAMPTZ(6) NOT NULL DEFAULT now(),
  updated_at  TIMESTAMPTZ(6) NOT NULL DEFAULT now(),
  deleted_at  TIMESTAMPTZ(6)
);

CREATE UNIQUE INDEX IF NOT EXISTS v2_lab_floor_plans_building_key
  ON v2_lab_floor_plans (building) WHERE deleted_at IS NULL;

COMMENT ON TABLE v2_lab_floor_plans IS
  '实验室平面图：每层楼一张底图。格子位置由管理员调整，没调整时按门牌号自动排。';

-- ============================================================
-- 2. 平面图格子：一间实验室 = 一个格子
-- ============================================================
CREATE TABLE IF NOT EXISTS v2_lab_floor_cells (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  plan_id     UUID          NOT NULL,
  lab_id      UUID          NOT NULL,
  -- 格子坐标（网格单位，左上角为 0,0）
  x           INTEGER       NOT NULL DEFAULT 0,
  y           INTEGER       NOT NULL DEFAULT 0,
  w           INTEGER       NOT NULL DEFAULT 1,
  h           INTEGER       NOT NULL DEFAULT 1,
  label       VARCHAR(64),
  created_at  TIMESTAMPTZ(6) NOT NULL DEFAULT now(),
  updated_at  TIMESTAMPTZ(6) NOT NULL DEFAULT now(),
  deleted_at  TIMESTAMPTZ(6)
);

CREATE INDEX IF NOT EXISTS v2_lab_floor_cells_plan_idx
  ON v2_lab_floor_cells (plan_id) WHERE deleted_at IS NULL;

-- ON CONFLICT (plan_id, lab_id) 要能命中，得有同谓词的唯一索引。
-- 表定义里的 UNIQUE (plan_id, lab_id) 是全量唯一，软删后会挡住重新插入，
-- 所以这里补一个只约束未删除记录的部分唯一索引。
CREATE UNIQUE INDEX IF NOT EXISTS v2_lab_floor_cells_plan_lab_key
  ON v2_lab_floor_cells (plan_id, lab_id) WHERE deleted_at IS NULL;

COMMENT ON TABLE v2_lab_floor_cells IS
  '平面图格子：实验室在底图上的位置与大小。';

-- ============================================================
-- 3. 实时占用快照（可选，用于离线兜底与历史回看）
-- ============================================================
CREATE TABLE IF NOT EXISTS v2_lab_occupancy_snapshots (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  plan_id     UUID          NOT NULL,
  lab_id      UUID          NOT NULL,
  taken_at    TIMESTAMPTZ(6) NOT NULL DEFAULT now(),
  -- idle 空闲 / busy 使用中 / pending 待审核 / upcoming 即将使用
  -- closed 未开放 / maintenance 维护中
  state       VARCHAR(16)   NOT NULL DEFAULT 'idle',
  occupancy   INTEGER       NOT NULL DEFAULT 0,
  detail      JSONB         NOT NULL DEFAULT '{}'::jsonb
);

CREATE INDEX IF NOT EXISTS v2_lab_occupancy_snapshots_plan_idx
  ON v2_lab_occupancy_snapshots (plan_id, taken_at DESC);

COMMENT ON TABLE v2_lab_occupancy_snapshots IS
  '实验室占用快照：定期落一份，便于回看「当时谁在用」。只记录状态与人数，不记录评价。';
