-- V2.4.32 · 实验室状态：平面图直接设置 + 临时预留标记
-- 0041_lab_status_override
--
-- 为什么要分两层：
--   「开放 / 未开放 / 维护中」是场地的长期属性，继续写 labs.open_status，
--   isBookable() 已经按它拦截预约，不能另起一份真相。
--   「即将使用」是当天的运营预告（外面有一批人要来、系统里还没排预约），
--   本质是临时的，放一张带生效期的覆盖表，到期自动从平面图上消失。
--   使用中 / 待审核 / 空闲仍由预约实时派生，永远不允许手工写死。

CREATE TABLE IF NOT EXISTS v2_lab_status_overrides (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  lab_id       UUID          NOT NULL,
  -- 当前 UI 只写 upcoming；预留 maintenance/closed/open 供以后做「临时维护」用。
  state        VARCHAR(16)   NOT NULL DEFAULT 'upcoming',
  note         VARCHAR(200),
  valid_from   DATE          NOT NULL DEFAULT CURRENT_DATE,
  -- NULL = 一直有效到管理员手动清除
  valid_until  DATE,
  set_by       UUID,
  set_by_name  VARCHAR(64),
  created_at   TIMESTAMPTZ(6) NOT NULL DEFAULT now(),
  cleared_at   TIMESTAMPTZ(6)
);

-- 一间实验室同时只保留一条有效覆盖。设置新状态时先把旧的清掉，
-- 这个部分唯一索引是兜底，防止并发写入产生两条互相打架的标记。
CREATE UNIQUE INDEX IF NOT EXISTS v2_lab_status_overrides_live_key
  ON v2_lab_status_overrides (lab_id) WHERE cleared_at IS NULL;

CREATE INDEX IF NOT EXISTS v2_lab_status_overrides_lab_idx
  ON v2_lab_status_overrides (lab_id, valid_from DESC);

COMMENT ON TABLE v2_lab_status_overrides IS
  '实验室临时状态标记：如「即将使用」预留。到期或清除后回到 labs.open_status 与预约派生结果。';
COMMENT ON COLUMN v2_lab_status_overrides.valid_until IS
  '含当日；NULL 表示长期有效直到手动清除。';
