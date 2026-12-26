-- V2.3 · 学生端「发布免审」补齐（F1）
-- 背景：V2.2 交付口径写明「学生端成果入口保留、发布免审」，但后端 POST /showcases 仅 admin 可用，
-- 学生既无法发布、成果也无作者归属，无法区分「我发布的」与「平台发布的」。本次补齐。

-- 1) 成果加作者字段（可空：历史成果由管理员创建，没有作者）
ALTER TABLE showcases
  ADD COLUMN IF NOT EXISTS author_id uuid REFERENCES users(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS showcases_author_id_idx ON showcases(author_id);

