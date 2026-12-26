-- AI 助手二期：首页预设问题改为后台可配置（换行分隔），旧配置行自动为 NULL，由服务端提供默认问题。
ALTER TABLE "ai_configs"
  ADD COLUMN "quick_asks" TEXT;
