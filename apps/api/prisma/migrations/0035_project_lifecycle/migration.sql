-- V2.4 #6 · 课题全周期 + 跨班组队 + 结题答辩包
-- 0035_project_lifecycle

-- ============================================================
-- 1. 申报书模板（管理员维护，学生基于模板填写）
-- ============================================================
CREATE TABLE IF NOT EXISTS v2_proposal_templates (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name          VARCHAR(80)  NOT NULL,
  subject       VARCHAR(32)  NOT NULL,
  stage         VARCHAR(16),                     -- 初中 / 高中 / 通用
  summary       VARCHAR(500),
  -- 字段定义：[{ key, label, type, required, placeholder, guide, min_len, max_len }]
  fields        JSONB         NOT NULL DEFAULT '[]'::JSONB,
  is_default    BOOLEAN       NOT NULL DEFAULT FALSE,
  sort_no       INTEGER       NOT NULL DEFAULT 0,
  created_by    UUID,
  created_at    TIMESTAMPTZ(6) NOT NULL DEFAULT now(),
  updated_at    TIMESTAMPTZ(6) NOT NULL DEFAULT now(),
  deleted_at    TIMESTAMPTZ(6)
);

CREATE INDEX IF NOT EXISTS v2_proposal_templates_subject_idx
  ON v2_proposal_templates (subject) WHERE deleted_at IS NULL;

COMMENT ON TABLE v2_proposal_templates IS '课题申报书模板：管理员维护字段，学生照着填';

-- ============================================================
-- 2. 申报书（学生的课题申报，一份可提交可评审）
-- ============================================================
CREATE TABLE IF NOT EXISTS v2_proposals (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  student_id    UUID          NOT NULL,
  template_id   UUID,
  project_id    UUID,                            -- 评审通过后立项生成
  title         VARCHAR(160)  NOT NULL,
  subject       VARCHAR(32),
  -- 字段填写值：{ fieldKey: value }
  answers       JSONB         NOT NULL DEFAULT '{}'::JSONB,
  status        VARCHAR(16)   NOT NULL DEFAULT 'draft',
                -- draft 草稿 / submitted 已提交 / approved 通过 / rejected 驳回 / withdrawn 撤回
  advisor_id    UUID,                            -- 匹配的导师
  advisor_requested_at TIMESTAMPTZ(6),
  advisor_decided_at    TIMESTAMPTZ(6),
  advisor_note  VARCHAR(500),
  submitted_at  TIMESTAMPTZ(6),
  reviewed_at   TIMESTAMPTZ(6),
  reviewed_by   UUID,
  review_note   VARCHAR(1000),
  created_at    TIMESTAMPTZ(6) NOT NULL DEFAULT now(),
  updated_at    TIMESTAMPTZ(6) NOT NULL DEFAULT now(),
  deleted_at    TIMESTAMPTZ(6)
);

CREATE INDEX IF NOT EXISTS v2_proposals_student_idx
  ON v2_proposals (student_id) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS v2_proposals_status_idx
  ON v2_proposals (status) WHERE deleted_at IS NULL;

ALTER TABLE v2_proposals
  DROP CONSTRAINT IF EXISTS v2_proposals_status_check;
ALTER TABLE v2_proposals
  ADD CONSTRAINT v2_proposals_status_check
  CHECK (status IN ('draft', 'submitted', 'approved', 'rejected', 'withdrawn'));

COMMENT ON TABLE v2_proposals IS '课题申报书：学生填写 → 教师评审 → 通过后立项';

-- ============================================================
-- 3. 导师档案（匹配用：学科、擅长方向、可带学生数）
-- ============================================================
CREATE TABLE IF NOT EXISTS v2_advisor_profiles (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  teacher_id    UUID          NOT NULL,
  subject       VARCHAR(32)   NOT NULL,
  -- 擅长方向关键词，逗号分隔，用于与申报书标题/摘要做匹配
  directions    VARCHAR(300),
  capacity      INTEGER       NOT NULL DEFAULT 5,   -- 可同时指导的申报数
  active        BOOLEAN       NOT NULL DEFAULT TRUE,
  note          VARCHAR(500),
  created_at    TIMESTAMPTZ(6) NOT NULL DEFAULT now(),
  updated_at    TIMESTAMPTZ(6) NOT NULL DEFAULT now(),
  deleted_at    TIMESTAMPTZ(6)
);

CREATE UNIQUE INDEX IF NOT EXISTS v2_advisor_profiles_teacher_idx
  ON v2_advisor_profiles (teacher_id) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS v2_advisor_profiles_subject_idx
  ON v2_advisor_profiles (subject) WHERE deleted_at IS NULL;

COMMENT ON TABLE v2_advisor_profiles IS '导师档案：按学科与方向匹配指导老师';

-- ============================================================
-- 4. 跨班组队
-- ============================================================
CREATE TABLE IF NOT EXISTS v2_teams (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name          VARCHAR(120)  NOT NULL,
  owner_id      UUID          NOT NULL,           -- 队长（学生）
  project_id    UUID,                            -- 审批通过后关联的课题
  status        VARCHAR(16)   NOT NULL DEFAULT 'forming',
                -- forming 组队中 / pending 待审批 / approved 已批准 / rejected 已驳回 / dissolved 已解散
  purpose       VARCHAR(500),
  -- 审批时判定是否真的跨班
  cross_class   BOOLEAN,
  class_names   VARCHAR(300),
  approved_at   TIMESTAMPTZ(6),
  approved_by   UUID,
  review_note   VARCHAR(1000),
  created_at    TIMESTAMPTZ(6) NOT NULL DEFAULT now(),
  updated_at    TIMESTAMPTZ(6) NOT NULL DEFAULT now(),
  deleted_at    TIMESTAMPTZ(6)
);

CREATE INDEX IF NOT EXISTS v2_teams_owner_idx
  ON v2_teams (owner_id) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS v2_teams_status_idx
  ON v2_teams (status) WHERE deleted_at IS NULL;

ALTER TABLE v2_teams
  DROP CONSTRAINT IF EXISTS v2_teams_status_check;
ALTER TABLE v2_teams
  ADD CONSTRAINT v2_teams_status_check
  CHECK (status IN ('forming', 'pending', 'approved', 'rejected', 'dissolved'));

CREATE TABLE IF NOT EXISTS v2_team_members (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  team_id       UUID          NOT NULL,
  student_id    UUID          NOT NULL,
  role_in_team  VARCHAR(16)   NOT NULL DEFAULT 'member',  -- leader / member
  status        VARCHAR(16)   NOT NULL DEFAULT 'applied',
                -- applied 待确认 / accepted 已加入 / rejected 已拒绝
  class_name    VARCHAR(64),
  applied_at    TIMESTAMPTZ(6) NOT NULL DEFAULT now(),
  decided_at    TIMESTAMPTZ(6),
  note          VARCHAR(500),
  UNIQUE (team_id, student_id)
);

CREATE INDEX IF NOT EXISTS v2_team_members_team_idx ON v2_team_members (team_id);
CREATE INDEX IF NOT EXISTS v2_team_members_student_idx ON v2_team_members (student_id);

COMMENT ON TABLE v2_teams IS '跨班组队：学生组队 → 教师审批 → 成员写入课题';

-- ============================================================
-- 5. 结题答辩包（生成时对证据做快照，答辩时不受后续改动影响）
-- ============================================================
CREATE TABLE IF NOT EXISTS v2_defense_packages (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id    UUID          NOT NULL,
  student_id    UUID          NOT NULL,
  title         VARCHAR(160)  NOT NULL,
  -- 打包内容快照：课题、申报书、实验记录、失败档案、量表、评语、授权材料
  content       JSONB         NOT NULL DEFAULT '{}'::JSONB,
  version_no    INTEGER       NOT NULL DEFAULT 1,
  generated_by  UUID,
  generated_at  TIMESTAMPTZ(6) NOT NULL DEFAULT now(),
  deleted_at    TIMESTAMPTZ(6)
);

CREATE INDEX IF NOT EXISTS v2_defense_packages_project_idx
  ON v2_defense_packages (project_id) WHERE deleted_at IS NULL;

COMMENT ON TABLE v2_defense_packages IS '结题答辩包：一次生成、内容快照、可重新生成新版本';
