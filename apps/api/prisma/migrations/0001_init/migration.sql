-- Hand-written Day-0 migration. Do not let prisma migrate generate GiST.
-- btree_gist failure must fail this migration (architecture §7.1). §7.2 is a separate branch.

CREATE EXTENSION IF NOT EXISTS btree_gist;

CREATE TYPE "UserRole" AS ENUM ('admin', 'teacher', 'student');
CREATE TYPE "UserStatus" AS ENUM ('active', 'disabled');
CREATE TYPE "LabOpenStatus" AS ENUM ('open', 'closed', 'maintenance');
CREATE TYPE "LabVerificationStatus" AS ENUM ('pending_verification', 'verified');
CREATE TYPE "OccupancySource" AS ENUM (
  'teacher',
  'experiment_request',
  'open_course',
  'legacy_migration'
);
CREATE TYPE "ReservationStatus" AS ENUM (
  'pending', 'approved', 'rejected', 'cancelled', 'completed', 'expired'
);
CREATE TYPE "ExperimentRequestStatus" AS ENUM (
  'pending', 'approved', 'rejected', 'withdrawn', 'completed'
);
CREATE TYPE "CourseStatus" AS ENUM (
  'draft', 'published', 'signup_closed', 'completed', 'cancelled'
);
CREATE TYPE "EnrollmentStatus" AS ENUM ('enrolled', 'waitlisted', 'cancelled');
CREATE TYPE "IdempotencyState" AS ENUM ('processing', 'completed', 'failed');
CREATE TYPE "ShowcaseStatus" AS ENUM ('pending_review', 'published', 'rejected');
CREATE TYPE "ShowcaseVisibility" AS ENUM (
  'school_only', 'campus_network_readonly', 'internet_public'
);
CREATE TYPE "ConsentStatus" AS ENUM ('unverified', 'verified', 'not_applicable');
CREATE TYPE "HolidayKind" AS ENUM ('holiday');
CREATE TYPE "MigrationKind" AS ENUM ('timetable', 'activity', 'occupancy');
CREATE TYPE "MigrationBatchStatus" AS ENUM (
  'uploaded', 'reviewed', 'committed', 'cutover', 'rejected'
);
CREATE TYPE "StagingValidationStatus" AS ENUM (
  'pending', 'valid', 'invalid', 'committed'
);
CREATE TYPE "ReconcileRunStatus" AS ENUM ('running', 'succeeded', 'failed');

CREATE TABLE users (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  principal TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  role "UserRole" NOT NULL,
  password_hash TEXT NOT NULL,
  token_ver INT NOT NULL DEFAULT 1,
  must_change_password BOOLEAN NOT NULL DEFAULT TRUE,
  status "UserStatus" NOT NULL DEFAULT 'active',
  external_id TEXT,
  sso_issuer TEXT,
  last_login_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  deleted_at TIMESTAMPTZ
);

CREATE TABLE kiosk_sessions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id),
  device_id TEXT NOT NULL,
  last_seen_at TIMESTAMPTZ NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  revoked_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX kiosk_sessions_user_device_seen
  ON kiosk_sessions (user_id, device_id, last_seen_at);

CREATE TABLE labs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  room_code TEXT NOT NULL,
  name TEXT NOT NULL,
  campus TEXT,
  building TEXT,
  room_no TEXT,
  capacity INT,
  open_status "LabOpenStatus" NOT NULL DEFAULT 'closed',
  verification_status "LabVerificationStatus" NOT NULL DEFAULT 'pending_verification',
  verified_by UUID REFERENCES users(id),
  verified_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  deleted_at TIMESTAMPTZ,
  CONSTRAINT labs_room_code_key UNIQUE (room_code),
  CONSTRAINT labs_open_requires_verified CHECK (
    open_status <> 'open' OR verification_status = 'verified'
  )
);

CREATE TABLE lab_aliases (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  lab_id UUID NOT NULL REFERENCES labs(id),
  alias TEXT NOT NULL,
  source TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX lab_aliases_lab_id ON lab_aliases (lab_id);

CREATE TABLE periods (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  sort_no INT NOT NULL,
  starts_local TIME(0) NOT NULL,
  ends_local TIME(0) NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  deleted_at TIMESTAMPTZ,
  CONSTRAINT periods_range_valid CHECK (starts_local < ends_local)
);

CREATE TABLE school_holidays (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  date DATE NOT NULL,
  name TEXT NOT NULL,
  kind "HolidayKind" NOT NULL DEFAULT 'holiday',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT school_holidays_date_key UNIQUE (date)
);

CREATE TABLE reservations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  lab_id UUID NOT NULL REFERENCES labs(id),
  user_id UUID NOT NULL REFERENCES users(id),
  date DATE NOT NULL,
  period_ids UUID[] NOT NULL,
  starts_at TIMESTAMPTZ NOT NULL,
  ends_at TIMESTAMPTZ NOT NULL,
  during tstzrange GENERATED ALWAYS AS (tstzrange(starts_at, ends_at, '[)')) STORED,
  status "ReservationStatus" NOT NULL,
  source "OccupancySource" NOT NULL,
  source_id UUID,
  group_id UUID,
  remark TEXT,
  reject_reason TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  deleted_at TIMESTAMPTZ,
  CONSTRAINT reservations_range_valid CHECK (
    starts_at < ends_at AND NOT isempty(during)
  ),
  CONSTRAINT reservations_source_allowed CHECK (
    source IN ('teacher', 'experiment_request', 'open_course', 'legacy_migration')
  ),
  CONSTRAINT reservations_no_overlap EXCLUDE USING gist (
    lab_id WITH =,
    during WITH &&
  ) WHERE (status IN ('pending', 'approved') AND deleted_at IS NULL)
);
CREATE INDEX reservations_lab_starts ON reservations (lab_id, starts_at);
CREATE INDEX reservations_user_created ON reservations (user_id, created_at);
CREATE INDEX reservations_source_source_id ON reservations (source, source_id);
CREATE INDEX reservations_group_id ON reservations (group_id);

CREATE TABLE experiment_requests (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id),
  lab_id UUID NOT NULL REFERENCES labs(id),
  title TEXT NOT NULL,
  description TEXT,
  status "ExperimentRequestStatus" NOT NULL DEFAULT 'pending',
  due_at TIMESTAMPTZ NOT NULL,
  sla_overdue BOOLEAN NOT NULL DEFAULT FALSE,
  reservation_id UUID UNIQUE REFERENCES reservations(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  deleted_at TIMESTAMPTZ
);
CREATE INDEX experiment_requests_status_due ON experiment_requests (status, due_at);

CREATE TABLE courses (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  title TEXT NOT NULL,
  description TEXT,
  lab_id UUID NOT NULL REFERENCES labs(id),
  course_date DATE NOT NULL,
  period_ids UUID[] NOT NULL,
  starts_at TIMESTAMPTZ NOT NULL,
  ends_at TIMESTAMPTZ NOT NULL,
  signup_open_at TIMESTAMPTZ NOT NULL,
  signup_close_at TIMESTAMPTZ NOT NULL,
  reservation_id UUID UNIQUE REFERENCES reservations(id),
  capacity INT NOT NULL,
  enrolled_count INT NOT NULL DEFAULT 0,
  version INT NOT NULL DEFAULT 0,
  status "CourseStatus" NOT NULL DEFAULT 'draft',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  deleted_at TIMESTAMPTZ,
  CONSTRAINT courses_status_allowed CHECK (
    status IN ('draft', 'published', 'signup_closed', 'completed', 'cancelled')
  ),
  CONSTRAINT courses_signup_window CHECK (signup_close_at > signup_open_at),
  CONSTRAINT courses_capacity_ok CHECK (capacity >= 1 AND enrolled_count >= 0 AND enrolled_count <= capacity)
);

CREATE TABLE enrollments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  course_id UUID NOT NULL REFERENCES courses(id),
  user_id UUID NOT NULL REFERENCES users(id),
  status "EnrollmentStatus" NOT NULL,
  note TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX enrollments_course_user ON enrollments (course_id, user_id);
CREATE UNIQUE INDEX enrollments_user_active
  ON enrollments (course_id, user_id)
  WHERE status IN ('enrolled', 'waitlisted');
CREATE UNIQUE INDEX enrollments_one_waitlisted
  ON enrollments (course_id)
  WHERE status = 'waitlisted';

CREATE TABLE idempotency_keys (
  user_id UUID NOT NULL REFERENCES users(id),
  client_token TEXT NOT NULL,
  endpoint TEXT NOT NULL,
  request_hash TEXT NOT NULL,
  state "IdempotencyState" NOT NULL,
  status_code INT,
  response_json JSONB,
  resource_type TEXT,
  resource_id UUID,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, client_token)
);

CREATE TABLE reconcile_leases (
  job_name TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL,
  lease_until TIMESTAMPTZ NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE reconcile_runs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  job_name TEXT NOT NULL,
  status "ReconcileRunStatus" NOT NULL,
  retry_count INT NOT NULL DEFAULT 0,
  processed_count INT NOT NULL DEFAULT 0,
  last_error TEXT,
  started_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  finished_at TIMESTAMPTZ
);
CREATE INDEX reconcile_runs_job_started ON reconcile_runs (job_name, started_at);

CREATE TABLE showcases (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  title TEXT NOT NULL,
  summary TEXT,
  cover_storage_key TEXT,
  status "ShowcaseStatus" NOT NULL DEFAULT 'pending_review',
  visibility "ShowcaseVisibility" NOT NULL DEFAULT 'school_only',
  contains_minors BOOLEAN NOT NULL DEFAULT FALSE,
  consent_status "ConsentStatus" NOT NULL DEFAULT 'unverified',
  consent_verified_by UUID,
  consent_verified_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  deleted_at TIMESTAMPTZ
);

CREATE TABLE media_objects (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  storage_key TEXT NOT NULL UNIQUE,
  detected_type TEXT NOT NULL,
  size_bytes INT NOT NULL,
  owner_id UUID NOT NULL REFERENCES users(id),
  visibility "ShowcaseVisibility" NOT NULL DEFAULT 'school_only',
  showcase_id UUID REFERENCES showcases(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE notifications (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id),
  event TEXT NOT NULL,
  resource_type TEXT NOT NULL,
  resource_id UUID NOT NULL,
  dedupe_key TEXT NOT NULL UNIQUE,
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  read_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX notifications_user_created ON notifications (user_id, created_at);
CREATE INDEX notifications_unread ON notifications (user_id, created_at) WHERE read_at IS NULL;

CREATE TABLE migration_batches (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  kind "MigrationKind" NOT NULL,
  status "MigrationBatchStatus" NOT NULL DEFAULT 'uploaded',
  uploaded_by UUID NOT NULL REFERENCES users(id),
  reviewed_by UUID REFERENCES users(id),
  reviewed_at TIMESTAMPTZ,
  committed_at TIMESTAMPTZ,
  cutover_by UUID REFERENCES users(id),
  cutover_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE migration_staging_rows (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  batch_id UUID NOT NULL REFERENCES migration_batches(id),
  row_no INT NOT NULL,
  payload_json JSONB NOT NULL,
  normalized_json JSONB,
  validation_status "StagingValidationStatus" NOT NULL DEFAULT 'pending',
  error_codes TEXT[] NOT NULL DEFAULT '{}',
  target_id UUID,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT migration_staging_rows_batch_row UNIQUE (batch_id, row_no)
);

CREATE TABLE audit_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_id UUID REFERENCES users(id),
  action TEXT NOT NULL,
  resource TEXT NOT NULL,
  resource_id UUID,
  payload_json JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX audit_logs_created ON audit_logs (created_at);
CREATE INDEX audit_logs_resource ON audit_logs (resource, resource_id);

CREATE TABLE feature_flags (
  key TEXT PRIMARY KEY,
  enabled BOOLEAN NOT NULL DEFAULT FALSE,
  rollouts JSONB NOT NULL DEFAULT '{}'::jsonb,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE reservation_period_slots (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  reservation_id UUID NOT NULL REFERENCES reservations(id),
  group_id UUID,
  lab_id UUID NOT NULL REFERENCES labs(id),
  date DATE NOT NULL,
  period_id UUID NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX reservation_period_slots_reservation_id ON reservation_period_slots (reservation_id);

INSERT INTO reconcile_leases (job_name, owner_id, lease_until)
VALUES
  ('sla_scan', 'bootstrap', TIMESTAMPTZ '1970-01-01 00:00:00+00'),
  ('reservation_expire', 'bootstrap', TIMESTAMPTZ '1970-01-01 00:00:00+00'),
  ('occupancy_complete', 'bootstrap', TIMESTAMPTZ '1970-01-01 00:00:00+00'),
  ('course_close', 'bootstrap', TIMESTAMPTZ '1970-01-01 00:00:00+00'),
  ('course_complete', 'bootstrap', TIMESTAMPTZ '1970-01-01 00:00:00+00');
