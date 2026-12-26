-- V2.0 更新 · 成长证据平台大幅扩展
-- 只 CREATE 新表 + 给 V2 自有表 ADD COLUMN IF NOT EXISTS；
-- 一字不改 V1.0 表，已上线的 V2 十个接口与页面继续可用。

-- ── 课题档案：标签、里程碑 ────────────────────────────────
CREATE TABLE IF NOT EXISTS v2_project_tags (
  project_id  UUID NOT NULL REFERENCES v2_projects(id) ON DELETE CASCADE,
  tag         VARCHAR(32) NOT NULL,
  color       VARCHAR(16) NOT NULL DEFAULT 'blue',
  created_at  TIMESTAMPTZ(6) NOT NULL DEFAULT now(),
  PRIMARY KEY (project_id, tag)
);
CREATE INDEX IF NOT EXISTS v2_project_tags_tag_idx ON v2_project_tags(tag);

CREATE TABLE IF NOT EXISTS v2_project_milestones (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id  UUID NOT NULL REFERENCES v2_projects(id) ON DELETE CASCADE,
  title       VARCHAR(160) NOT NULL,
  detail      TEXT,
  due_date    DATE,
  status      VARCHAR(16) NOT NULL DEFAULT 'todo',
  sort_no     INT NOT NULL DEFAULT 0,
  created_by  UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at  TIMESTAMPTZ(6) NOT NULL DEFAULT now(),
  updated_at  TIMESTAMPTZ(6) NOT NULL DEFAULT now(),
  CONSTRAINT v2_milestone_status_ck CHECK (status IN ('todo','doing','done'))
);
CREATE INDEX IF NOT EXISTS v2_milestones_project_idx ON v2_project_milestones(project_id, sort_no);

-- ── 通用协作：评论 / 回复 / 点赞（共建、随手记、课题共用） ──────
CREATE TABLE IF NOT EXISTS v2_comments (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  target_type  VARCHAR(24) NOT NULL,
  target_id    UUID NOT NULL,
  author_id    UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  author_name  VARCHAR(64) NOT NULL,
  body         TEXT NOT NULL,
  parent_id    UUID REFERENCES v2_comments(id) ON DELETE CASCADE,
  created_at   TIMESTAMPTZ(6) NOT NULL DEFAULT now(),
  deleted_at   TIMESTAMPTZ(6),
  CONSTRAINT v2_comment_target_ck CHECK (target_type IN ('cobuild','record','project'))
);
CREATE INDEX IF NOT EXISTS v2_comments_target_idx ON v2_comments(target_type, target_id, created_at);

CREATE TABLE IF NOT EXISTS v2_reactions (
  target_type VARCHAR(24) NOT NULL,
  target_id   UUID NOT NULL,
  user_id     UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind        VARCHAR(16) NOT NULL DEFAULT 'like',
  created_at  TIMESTAMPTZ(6) NOT NULL DEFAULT now(),
  PRIMARY KEY (target_type, target_id, user_id, kind)
);

-- ── 量表统计：自定义量表模板 ──────────────────────────────
CREATE TABLE IF NOT EXISTS v2_scale_templates (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  instrument   VARCHAR(64) NOT NULL UNIQUE,
  name         VARCHAR(120) NOT NULL,
  description  TEXT,
  dimensions   JSONB NOT NULL,
  max_score    NUMERIC(8,2) NOT NULL DEFAULT 100,
  status       VARCHAR(16) NOT NULL DEFAULT 'active',
  created_by   UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at   TIMESTAMPTZ(6) NOT NULL DEFAULT now(),
  updated_at   TIMESTAMPTZ(6) NOT NULL DEFAULT now(),
  CONSTRAINT v2_scale_tpl_status_ck CHECK (status IN ('active','retired'))
);

-- ── 成长报告：自定义章节 ──────────────────────────────────
CREATE TABLE IF NOT EXISTS v2_report_sections (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  student_id    UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  school_year   VARCHAR(16) NOT NULL,
  section_key   VARCHAR(32) NOT NULL,
  title         VARCHAR(120) NOT NULL,
  body          TEXT,
  author_id     UUID REFERENCES users(id) ON DELETE SET NULL,
  author_name   VARCHAR(64),
  sort_no       INT NOT NULL DEFAULT 0,
  created_at    TIMESTAMPTZ(6) NOT NULL DEFAULT now(),
  updated_at    TIMESTAMPTZ(6) NOT NULL DEFAULT now(),
  CONSTRAINT v2_report_sections_uq UNIQUE (student_id, school_year, section_key)
);
CREATE INDEX IF NOT EXISTS v2_report_sections_lookup_idx ON v2_report_sections(student_id, school_year, sort_no);

-- ── 分享链接访问日志 ──────────────────────────────────────
CREATE TABLE IF NOT EXISTS v2_share_access (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  share_id    UUID NOT NULL REFERENCES v2_growth_report_shares(id) ON DELETE CASCADE,
  accessed_at TIMESTAMPTZ(6) NOT NULL DEFAULT now(),
  ip_hint     VARCHAR(64)
);
CREATE INDEX IF NOT EXISTS v2_share_access_share_idx ON v2_share_access(share_id, accessed_at DESC);

-- ── 最近动态 / 站内通知 ───────────────────────────────────
CREATE TABLE IF NOT EXISTS v2_activity_feed (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_id     UUID REFERENCES users(id) ON DELETE SET NULL,
  actor_name   VARCHAR(64),
  module       VARCHAR(24) NOT NULL,
  action       VARCHAR(32) NOT NULL,
  title        VARCHAR(200) NOT NULL,
  target_type  VARCHAR(24),
  target_id    UUID,
  created_at   TIMESTAMPTZ(6) NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS v2_feed_created_idx ON v2_activity_feed(created_at DESC);

CREATE TABLE IF NOT EXISTS v2_notifications (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title       VARCHAR(160) NOT NULL,
  body        TEXT,
  link        VARCHAR(200),
  is_read     BOOLEAN NOT NULL DEFAULT false,
  created_at  TIMESTAMPTZ(6) NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS v2_notice_user_idx ON v2_notifications(user_id, is_read, created_at DESC);

-- ── 给 V2 自有表补列（不影响 Prisma 既有查询：Prisma 只 SELECT 它认识的字段） ──
ALTER TABLE v2_projects ADD COLUMN IF NOT EXISTS tags TEXT[] NOT NULL DEFAULT '{}';
ALTER TABLE v2_projects ADD COLUMN IF NOT EXISTS progress INT NOT NULL DEFAULT 0;
ALTER TABLE v2_projects ADD COLUMN IF NOT EXISTS cover_color VARCHAR(16) NOT NULL DEFAULT 'blue';
ALTER TABLE v2_projects ADD COLUMN IF NOT EXISTS keywords TEXT;
ALTER TABLE v2_projects ADD COLUMN IF NOT EXISTS started_on DATE;
ALTER TABLE v2_projects ADD COLUMN IF NOT EXISTS ended_on DATE;
ALTER TABLE v2_projects ADD COLUMN IF NOT EXISTS view_count INT NOT NULL DEFAULT 0;

ALTER TABLE v2_experiment_records ADD COLUMN IF NOT EXISTS tags TEXT[] NOT NULL DEFAULT '{}';
ALTER TABLE v2_experiment_records ADD COLUMN IF NOT EXISTS mood VARCHAR(16);
ALTER TABLE v2_experiment_records ADD COLUMN IF NOT EXISTS location VARCHAR(120);
ALTER TABLE v2_experiment_records ADD COLUMN IF NOT EXISTS is_quick BOOLEAN NOT NULL DEFAULT false;

ALTER TABLE v2_cobuild_posts ADD COLUMN IF NOT EXISTS is_pinned BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE v2_cobuild_posts ADD COLUMN IF NOT EXISTS is_featured BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE v2_cobuild_posts ADD COLUMN IF NOT EXISTS reject_note TEXT;
ALTER TABLE v2_cobuild_posts ADD COLUMN IF NOT EXISTS likes_count INT NOT NULL DEFAULT 0;
ALTER TABLE v2_cobuild_posts ADD COLUMN IF NOT EXISTS comments_count INT NOT NULL DEFAULT 0;

ALTER TABLE v2_growth_report_shares ADD COLUMN IF NOT EXISTS view_count INT NOT NULL DEFAULT 0;
ALTER TABLE v2_growth_report_shares ADD COLUMN IF NOT EXISTS note VARCHAR(200);
ALTER TABLE v2_growth_report_shares ADD COLUMN IF NOT EXISTS last_accessed_at TIMESTAMPTZ(6);

ALTER TABLE v2_scale_results ADD COLUMN IF NOT EXISTS class_name VARCHAR(64);
ALTER TABLE v2_scale_results ADD COLUMN IF NOT EXISTS batch_no VARCHAR(32);

ALTER TABLE v2_activity_stats ADD COLUMN IF NOT EXISTS note TEXT;

CREATE INDEX IF NOT EXISTS v2_projects_tags_idx ON v2_projects USING gin(tags);
CREATE INDEX IF NOT EXISTS v2_records_tags_idx ON v2_experiment_records USING gin(tags);
CREATE INDEX IF NOT EXISTS v2_cobuild_pinned_idx ON v2_cobuild_posts(is_pinned, created_at DESC);
CREATE INDEX IF NOT EXISTS v2_scale_class_idx ON v2_scale_results(class_name, school_year, round);

-- 内置两套量表模板，教师开箱即用；重复部署靠 ON CONFLICT 幂等
INSERT INTO v2_scale_templates (instrument, name, description, dimensions, max_score, status)
VALUES
  ('innovation_v1', '创新思维六维量表', '前后测通用，六维等级 L1–L4，不给总分不排名',
   '[{"key":"curiosity","label":"好奇与提问"},{"key":"ideation","label":"构想与创意"},{"key":"design","label":"方案设计"},{"key":"practice","label":"动手实践"},{"key":"collaboration","label":"协作沟通"},{"key":"reflection","label":"反思迭代"}]'::jsonb,
   100, 'active'),
  ('self_efficacy_v1', '科创自我效能感量表', '五维 1–5 分，用于前后测对比',
   '[{"key":"confidence","label":"我能完成实验"},{"key":"persistence","label":"遇到失败会坚持"},{"key":"resource","label":"会主动找资料"},{"key":"teamwork","label":"能与同伴合作"},{"key":"expression","label":"能清楚表达结论"}]'::jsonb,
   25, 'active')
ON CONFLICT (instrument) DO NOTHING;
