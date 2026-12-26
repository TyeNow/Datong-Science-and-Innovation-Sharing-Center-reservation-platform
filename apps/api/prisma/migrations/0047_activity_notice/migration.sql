-- V2.7.16 · 活动与比赛模块
--
-- 活动通知（管理员发布，visibility 控制可见对象，status 控制流转）与
-- 参赛提交（学生单次提交、软删除、附件仅管理员可下载）两张表。
--
-- 可见性三选一：teacher / student / both（师生共建）
-- 状态流转：draft → published → off_shelf，下架可重发

CREATE TYPE activity_visibility AS ENUM ('teacher', 'student', 'both');
CREATE TYPE activity_status AS ENUM ('draft', 'published', 'off_shelf');

CREATE TABLE IF NOT EXISTS activity_notices (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title        varchar(200) NOT NULL,
  content      text NOT NULL,
  visibility   activity_visibility NOT NULL DEFAULT 'teacher',
  status       activity_status NOT NULL DEFAULT 'draft',
  deadline_at  timestamptz(6),
  attachments  text[] NOT NULL DEFAULT '{}',
  created_by   uuid NOT NULL REFERENCES users(id),
  published_at timestamptz(6),
  created_at   timestamptz(6) NOT NULL DEFAULT now(),
  updated_at   timestamptz(6) NOT NULL DEFAULT now(),
  deleted_at   timestamptz(6)
);

CREATE INDEX IF NOT EXISTS idx_activity_notices_status_vis_created
  ON activity_notices (status, visibility, created_at);
CREATE INDEX IF NOT EXISTS idx_activity_notices_creator
  ON activity_notices (created_by);

CREATE TABLE IF NOT EXISTS activity_submissions (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  notice_id   uuid NOT NULL REFERENCES activity_notices(id),
  student_id  uuid NOT NULL REFERENCES users(id),
  work_title  varchar(200) NOT NULL,
  direction   varchar(120) NOT NULL,
  description text NOT NULL,
  contact     varchar(200),
  attachments text[] NOT NULL DEFAULT '{}',
  created_at  timestamptz(6) NOT NULL DEFAULT now(),
  updated_at  timestamptz(6) NOT NULL DEFAULT now(),
  deleted_at  timestamptz(6)
);

-- 单次提交：同一学生对同一活动只能有一条未删除记录；软删除后可重新提交。
CREATE UNIQUE INDEX IF NOT EXISTS uq_activity_submission_live
  ON activity_submissions (notice_id, student_id) WHERE deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_activity_submissions_notice_created
  ON activity_submissions (notice_id, created_at);
CREATE INDEX IF NOT EXISTS idx_activity_submissions_student
  ON activity_submissions (student_id);
