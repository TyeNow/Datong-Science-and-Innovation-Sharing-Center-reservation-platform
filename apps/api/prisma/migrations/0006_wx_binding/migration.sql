-- 小程序：手机号 + 微信 openid 绑定。
-- phone 可空（存量用户不补数据），仅作为小程序首次绑定时的身份校验凭据；
-- wx_bindings 一对一，避免同一账号在多台手机上产生无法追溯的重复提交。

ALTER TABLE "users"
  ADD COLUMN "phone" TEXT;

COMMENT ON COLUMN "users"."phone" IS '11 位手机号，仅用于小程序手机号登录时校验本人身份';

CREATE INDEX "users_phone_idx" ON "users" ("phone");

CREATE TABLE "wx_bindings" (
  "id"       UUID        NOT NULL DEFAULT gen_random_uuid(),
  "openid"   TEXT        NOT NULL,
  "user_id"  UUID        NOT NULL,
  "bound_at" TIMESTAMPTZ(6) NOT NULL DEFAULT now(),
  CONSTRAINT "wx_bindings_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "wx_bindings_user_id_fkey" FOREIGN KEY ("user_id")
    REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "wx_bindings_openid_key" ON "wx_bindings" ("openid");
CREATE UNIQUE INDEX "wx_bindings_user_id_key" ON "wx_bindings" ("user_id");
