-- 成果展示博客化：正文 + 图文块；AI 助手配置全局单行。
-- 全部为新增列/新增表，不改存量数据；实验室开放状态保持不变（由老师手动开放）。

ALTER TABLE "showcases"
  ADD COLUMN "content" TEXT,
  ADD COLUMN "blocks" JSONB NOT NULL DEFAULT '[]'::jsonb;

CREATE TABLE "ai_configs" (
  "id"             UUID        NOT NULL DEFAULT gen_random_uuid(),
  "provider"       TEXT        NOT NULL,
  "model"          TEXT        NOT NULL,
  "base_url"       TEXT        NOT NULL,
  "api_key_cipher" TEXT,
  "api_key_hint"   TEXT,
  "enabled"        BOOLEAN     NOT NULL DEFAULT false,
  "system_prompt"  TEXT,
  "welcome"        TEXT,
  "updated_at"     TIMESTAMPTZ(6) NOT NULL DEFAULT now(),
  CONSTRAINT "ai_configs_pkey" PRIMARY KEY ("id")
);
