-- V2.1 · 邮箱通知通道（主动触达）
--
-- 背景：系统的通知此前只有「站内信」——用户不打开网站就收不到消息。
-- 校内真实场景里，「学生提交预约后老师不知道」是硬伤。
-- 本次新增邮件通道，让关键事件能真正送出去。
--
-- 设计要点：
--  1. 邮箱不是用户自己填了就完事，必须先验证归属（验证码），
--     否则任何人可以往系统里塞一个别人的邮箱，把系统当成发信跳板。
--  2. 每次发信都留痕（email_deliveries），失败可查、可重试。
--  3. 已验证邮箱唯一——一个邮箱只能绑一个账号，避免互发骚扰。
--  4. 全部幂等（IF NOT EXISTS），不改动任何既有业务数据。

-- ---------------------------------------------------------------- 1. 用户邮箱
-- 邮箱是「待验证」的，验证通过才写 email_verified_at。
-- 一个用户最多一个邮箱（换邮箱走重新验证）。
ALTER TABLE users ADD COLUMN IF NOT EXISTS email VARCHAR(160);
ALTER TABLE users ADD COLUMN IF NOT EXISTS email_verified_at TIMESTAMPTZ(6);
ALTER TABLE users ADD COLUMN IF NOT EXISTS email_notify_enabled BOOLEAN NOT NULL DEFAULT FALSE;

-- 已验证的邮箱必须唯一；未验证的邮箱不参与唯一性检查（允许重复填写待验证）。
CREATE UNIQUE INDEX IF NOT EXISTS users_email_verified_uniq
  ON users (lower(email)) WHERE email_verified_at IS NOT NULL AND deleted_at IS NULL;

-- ---------------------------------------------------------------- 2. 邮箱验证码
-- 绑定邮箱时先发 6 位验证码，用户填对才能完成绑定。
-- 只保留最近的有效记录（同一邮箱重复申请会覆盖旧的）。
CREATE TABLE IF NOT EXISTS email_verifications (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  email       VARCHAR(160) NOT NULL,
  code_hash   VARCHAR(128) NOT NULL,
  purpose     VARCHAR(32) NOT NULL DEFAULT 'bind',
  expires_at  TIMESTAMPTZ(6) NOT NULL,
  consumed_at TIMESTAMPTZ(6),
  attempts    INTEGER NOT NULL DEFAULT 0,
  created_at  TIMESTAMPTZ(6) NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS email_verifications_user_idx
  ON email_verifications (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS email_verifications_expire_idx
  ON email_verifications (expires_at);

-- ---------------------------------------------------------------- 3. 发信留痕
-- 每封邮件的投递结果都记一行：成功、失败、被限流跳过。
-- 管理员可以在后台看到「谁没收到通知」。
CREATE TABLE IF NOT EXISTS email_deliveries (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id      UUID REFERENCES users(id) ON DELETE SET NULL,
  recipient    VARCHAR(160) NOT NULL,
  subject      VARCHAR(300) NOT NULL,
  template     VARCHAR(64) NOT NULL,
  event        VARCHAR(64) NOT NULL,
  resource_type VARCHAR(64),
  resource_id  UUID,
  status       VARCHAR(16) NOT NULL DEFAULT 'sent',
  error        TEXT,
  provider_msg_id VARCHAR(200),
  attempts     INTEGER NOT NULL DEFAULT 1,
  sent_at      TIMESTAMPTZ(6) NOT NULL DEFAULT now(),
  created_at   TIMESTAMPTZ(6) NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS email_deliveries_user_idx
  ON email_deliveries (user_id, sent_at DESC);
CREATE INDEX IF NOT EXISTS email_deliveries_event_idx
  ON email_deliveries (event, sent_at DESC);
CREATE INDEX IF NOT EXISTS email_deliveries_status_idx
  ON email_deliveries (status, sent_at DESC);
