-- V2.6.9 · 学生昵称修改需审核
--
-- 背景：昵称会出现在成果署名、共建帖子、成长报告等公开位置。若允许学生
-- 随手改，等于把署名的可信度交给了最不重要的一次点击。所以昵称改动走审核：
-- 学生提交先落到 nickname_pending，管理员通过后才会写进 name / nickname。
--
-- nickname_status：none（没改过）/ pending（待审）/ approved（已通过）/ rejected（被驳回）
-- 重新提交会把状态从 rejected/approved 拉回 pending，并清掉旧的驳回原因。

ALTER TABLE users
  ADD COLUMN IF NOT EXISTS nickname varchar(64),
  ADD COLUMN IF NOT EXISTS nickname_pending varchar(64),
  ADD COLUMN IF NOT EXISTS nickname_status varchar(16) NOT NULL DEFAULT 'none',
  ADD COLUMN IF NOT EXISTS nickname_reject_reason text,
  ADD COLUMN IF NOT EXISTS nickname_reviewed_at timestamptz(6);

-- 存量账号的昵称即当前姓名，避免前端展示出现空白处
UPDATE users SET nickname = name WHERE nickname IS NULL;
