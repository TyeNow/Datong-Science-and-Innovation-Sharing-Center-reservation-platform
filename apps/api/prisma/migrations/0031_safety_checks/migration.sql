-- V2.4 · 实验前安全检查表
--
-- 背景：系统里此前只有「已知悉安全要求」这一层（v2_safety_acks），
-- 学生勾一个框表示「知道有危险」。但真实实验室里通风、护目镜、灭火器位置、
-- 危化品柜这几项是要动手确认的，勾框不构成现场检查。
--
-- 本次建两张表：
--   1) v2_safety_checks —— 某次实验会话的逐项确认记录（挂在 session 上）
--   2) v2_safety_check_items —— 检查项定义（按危险标签生成，可由管理员增删）
--
-- 设计要点：
--   - item_key 是稳定标识，改展示文案不影响历史记录；
--   - 确认人记是谁点的（可能是教师代学生确认）；
--   - 阻断项（blocking）未完成时不允许把会话推进到归档，由服务层判定。

-- 1) 检查项定义表
CREATE TABLE IF NOT EXISTS v2_safety_check_items (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  lab_id      uuid NOT NULL REFERENCES labs(id) ON DELETE CASCADE,
  item_key    varchar(64) NOT NULL,
  label       varchar(160) NOT NULL,
  hint        varchar(500),
  hazard      varchar(32) NOT NULL DEFAULT 'baseline',
  blocking    boolean NOT NULL DEFAULT true,
  sort_no     integer NOT NULL DEFAULT 0,
  active      boolean NOT NULL DEFAULT true,
  created_at  timestamptz(6) NOT NULL DEFAULT now(),
  updated_at  timestamptz(6) NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS v2_safety_check_items_lab_key_idx
  ON v2_safety_check_items(lab_id, item_key);
CREATE INDEX IF NOT EXISTS v2_safety_check_items_lab_active_idx
  ON v2_safety_check_items(lab_id, active);

-- 2) 会话级确认记录表
CREATE TABLE IF NOT EXISTS v2_safety_checks (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  session_id    uuid NOT NULL REFERENCES v2_sessions(id) ON DELETE CASCADE,
  item_key      varchar(64) NOT NULL,
  label_snapshot varchar(160) NOT NULL,
  blocking      boolean NOT NULL DEFAULT true,
  checked       boolean NOT NULL DEFAULT false,
  note          varchar(500),
  checked_by    uuid REFERENCES users(id) ON DELETE SET NULL,
  checked_at    timestamptz(6),
  created_at    timestamptz(6) NOT NULL DEFAULT now(),
  updated_at    timestamptz(6) NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS v2_safety_checks_session_key_idx
  ON v2_safety_checks(session_id, item_key);
CREATE INDEX IF NOT EXISTS v2_safety_checks_session_checked_idx
  ON v2_safety_checks(session_id, checked);
