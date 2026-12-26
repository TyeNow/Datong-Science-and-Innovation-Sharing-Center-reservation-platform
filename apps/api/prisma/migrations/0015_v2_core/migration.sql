-- V2.0 科创成长证据平台：10 张独立新表。
-- 铁律：只 CREATE，不 ALTER 任何 V1.0 表；全脚本幂等，线上零停机、老师录入不受影响。

CREATE TABLE IF NOT EXISTS v2_projects (
  id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  title             VARCHAR(160) NOT NULL,
  owner_user_id     UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  advisor_user_id   UUID REFERENCES users(id) ON DELETE SET NULL,
  class_name        VARCHAR(64),
  school_year       VARCHAR(16) NOT NULL,
  source            VARCHAR(16) NOT NULL DEFAULT 'new',
  parent_project_id UUID REFERENCES v2_projects(id) ON DELETE SET NULL,
  status            VARCHAR(16) NOT NULL DEFAULT 'active',
  summary           TEXT,
  created_at        TIMESTAMPTZ(6) NOT NULL DEFAULT now(),
  updated_at        TIMESTAMPTZ(6) NOT NULL DEFAULT now(),
  deleted_at        TIMESTAMPTZ(6),
  CONSTRAINT v2_projects_status_ck CHECK (status IN ('active','archived','closed')),
  CONSTRAINT v2_projects_source_ck CHECK (source IN ('new','relayed','quick'))
);
CREATE INDEX IF NOT EXISTS v2_projects_owner_idx ON v2_projects(owner_user_id, school_year);
CREATE INDEX IF NOT EXISTS v2_projects_class_idx ON v2_projects(class_name, school_year);

CREATE TABLE IF NOT EXISTS v2_project_members (
  project_id      UUID NOT NULL REFERENCES v2_projects(id) ON DELETE CASCADE,
  user_id         UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role_in_project VARCHAR(16) NOT NULL DEFAULT 'member',
  joined_at       TIMESTAMPTZ(6) NOT NULL DEFAULT now(),
  PRIMARY KEY (project_id, user_id)
);

CREATE TABLE IF NOT EXISTS v2_experiment_records (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id      UUID NOT NULL REFERENCES v2_projects(id) ON DELETE CASCADE,
  version_no      INT NOT NULL DEFAULT 1,
  lab_id          UUID REFERENCES labs(id) ON DELETE SET NULL,
  reservation_id  UUID REFERENCES reservations(id) ON DELETE SET NULL,
  question        TEXT,
  hypothesis      TEXT,
  plan            TEXT,
  failure_note    TEXT,
  iteration_note  TEXT,
  reflection      TEXT,
  happened_at     DATE,
  created_by      UUID NOT NULL REFERENCES users(id),
  created_at      TIMESTAMPTZ(6) NOT NULL DEFAULT now(),
  updated_at      TIMESTAMPTZ(6) NOT NULL DEFAULT now(),
  deleted_at      TIMESTAMPTZ(6),
  UNIQUE (project_id, version_no)
);
CREATE INDEX IF NOT EXISTS v2_records_project_idx ON v2_experiment_records(project_id, version_no);

CREATE TABLE IF NOT EXISTS v2_attachments (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  record_id    UUID REFERENCES v2_experiment_records(id) ON DELETE CASCADE,
  project_id   UUID REFERENCES v2_projects(id) ON DELETE CASCADE,
  storage_key  VARCHAR(255) NOT NULL,
  file_name    VARCHAR(255) NOT NULL,
  mime_type    VARCHAR(120),
  size_bytes   BIGINT,
  version_no   INT NOT NULL DEFAULT 1,
  uploaded_by  UUID NOT NULL REFERENCES users(id),
  created_at   TIMESTAMPTZ(6) NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS v2_attachments_record_idx ON v2_attachments(record_id);

CREATE TABLE IF NOT EXISTS v2_rubrics (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  version_label   VARCHAR(32) NOT NULL UNIQUE,
  framework_note  TEXT,
  dimensions      JSONB NOT NULL,
  status          VARCHAR(16) NOT NULL DEFAULT 'published',
  reviewed_by     UUID REFERENCES users(id),
  published_at    TIMESTAMPTZ(6),
  created_at      TIMESTAMPTZ(6) NOT NULL DEFAULT now(),
  updated_at      TIMESTAMPTZ(6) NOT NULL DEFAULT now(),
  CONSTRAINT v2_rubrics_status_ck CHECK (status IN ('draft','review','published','retired'))
);

CREATE TABLE IF NOT EXISTS v2_assessments (
  id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  record_id         UUID REFERENCES v2_experiment_records(id) ON DELETE CASCADE,
  project_id        UUID REFERENCES v2_projects(id) ON DELETE CASCADE,
  rubric_id         UUID NOT NULL REFERENCES v2_rubrics(id),
  assessor_id       UUID NOT NULL REFERENCES users(id),
  assessor_role     VARCHAR(16) NOT NULL,
  round             VARCHAR(16) NOT NULL,
  school_year       VARCHAR(16) NOT NULL,
  dimension_scores  JSONB NOT NULL,
  comment           TEXT,
  created_at        TIMESTAMPTZ(6) NOT NULL DEFAULT now(),
  updated_at        TIMESTAMPTZ(6) NOT NULL DEFAULT now(),
  CONSTRAINT v2_assess_role_ck CHECK (assessor_role IN ('teacher','self','peer')),
  CONSTRAINT v2_assess_round_ck CHECK (round IN ('pre','post','process'))
);
CREATE UNIQUE INDEX IF NOT EXISTS v2_assess_unique
  ON v2_assessments(record_id, rubric_id, assessor_id, round);
CREATE INDEX IF NOT EXISTS v2_assess_lookup_idx
  ON v2_assessments(assessor_id, school_year, round);

CREATE TABLE IF NOT EXISTS v2_scale_results (
  id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  student_id        UUID NOT NULL REFERENCES users(id),
  school_year       VARCHAR(16) NOT NULL,
  round             VARCHAR(16) NOT NULL,
  instrument        VARCHAR(64) NOT NULL,
  dimension_scores  JSONB NOT NULL,
  raw_total         DOUBLE PRECISION,
  administered_by   UUID REFERENCES users(id),
  administered_at   DATE,
  note              TEXT,
  created_at        TIMESTAMPTZ(6) NOT NULL DEFAULT now(),
  CONSTRAINT v2_scale_round_ck CHECK (round IN ('pre','post'))
);
CREATE INDEX IF NOT EXISTS v2_scale_student_idx
  ON v2_scale_results(student_id, school_year, round);

CREATE TABLE IF NOT EXISTS v2_activity_stats (
  id                          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  school_year                 VARCHAR(16) NOT NULL,
  term                        VARCHAR(8) NOT NULL,
  class_name                  VARCHAR(64),
  experiment_count            INT NOT NULL DEFAULT 0,
  student_participation_count INT NOT NULL DEFAULT 0,
  exhibition_count            INT NOT NULL DEFAULT 0,
  scale_score_summary         JSONB,
  entered_by                  UUID NOT NULL REFERENCES users(id),
  created_at                  TIMESTAMPTZ(6) NOT NULL DEFAULT now(),
  updated_at                  TIMESTAMPTZ(6) NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS v2_cobuild_posts (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  post_type     VARCHAR(24) NOT NULL,
  project_id    UUID REFERENCES v2_projects(id) ON DELETE SET NULL,
  class_name    VARCHAR(64) NOT NULL,
  title         VARCHAR(160) NOT NULL,
  body          TEXT,
  attachments   JSONB NOT NULL DEFAULT '[]',
  author_id     UUID NOT NULL REFERENCES users(id),
  display_name  VARCHAR(64) NOT NULL,
  review_status VARCHAR(16) NOT NULL DEFAULT 'pending',
  reviewed_by   UUID REFERENCES users(id),
  reviewed_at   TIMESTAMPTZ(6),
  created_at    TIMESTAMPTZ(6) NOT NULL DEFAULT now(),
  updated_at    TIMESTAMPTZ(6) NOT NULL DEFAULT now(),
  deleted_at    TIMESTAMPTZ(6),
  CONSTRAINT v2_cobuild_type_ck CHECK (post_type IN ('topic','plan','failure_note','knowledge')),
  CONSTRAINT v2_cobuild_review_ck CHECK (review_status IN ('pending','approved','rejected'))
);
CREATE INDEX IF NOT EXISTS v2_cobuild_class_idx
  ON v2_cobuild_posts(class_name, review_status, created_at);

CREATE TABLE IF NOT EXISTS v2_growth_report_shares (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  student_id   UUID NOT NULL REFERENCES users(id),
  school_year  VARCHAR(16) NOT NULL,
  token_hash   VARCHAR(128) NOT NULL UNIQUE,
  expires_at   TIMESTAMPTZ(6) NOT NULL,
  created_by   UUID NOT NULL REFERENCES users(id),
  created_at   TIMESTAMPTZ(6) NOT NULL DEFAULT now(),
  revoked_at   TIMESTAMPTZ(6)
);
