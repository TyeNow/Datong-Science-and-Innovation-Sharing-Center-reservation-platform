-- V2.4 · 失败与试错档案（灵感 4）
--
-- 背景：成长档案里只有「做成了什么」，没有「没做成什么」。
-- v2_experiment_records.failure_note 虽然存在，但它只是一段自由文本：
--   - 学生常常不写，或者只写「没成功」三个字；
--   - 教师看到一堆文字，回答不了「最常在哪一步卡住」；
--   - 成长报告里无法呈现「我试了几次才成功」这条最有说服力的证据链。
--
-- 本次建一张表 v2_failure_cases，把「这次没成功 + 原因分析 + 怎么改」结构化：
--
--   1) symptom —— 没做成什么（现象）
--   2) cause   —— 为什么没成功（原因分析，学生写，教师可追问）
--   3) change  —— 下一版改什么（改进措施）
--   4) category —— 失败原因分类（受控枚举，见 failure-taxonomy.ts 的 9 类）
--   5) attempt_no —— 这是第几次尝试（来自该课题的迭代轮次）
--   6) status —— open 未解决 / resolved 已解决（解决时记 resolved_at）
--
-- 设计要点：
--   - 一个课题可有多条失败档案，正好对应「试了几次」的证据；
--   - 同一课题同一轮次只允许一条（unique(project_id, version_no)），避免重复计数；
--   - 软删保留：删掉的档案进回收站口径，统计一律排除 deleted_at。

CREATE TABLE IF NOT EXISTS v2_failure_cases (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id    uuid NOT NULL REFERENCES v2_projects(id) ON DELETE CASCADE,
  student_id    uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  record_id     uuid REFERENCES v2_experiment_records(id) ON DELETE SET NULL,
  version_no    integer NOT NULL DEFAULT 1,
  attempt_no    integer NOT NULL DEFAULT 1,
  category      varchar(32) NOT NULL DEFAULT 'other',
  symptom       varchar(2000) NOT NULL,
  cause         varchar(4000),
  change        varchar(4000),
  status        varchar(16) NOT NULL DEFAULT 'open',
  occurred_on   date,
  resolved_at   timestamptz(6),
  created_by    uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at    timestamptz(6) NOT NULL DEFAULT now(),
  updated_at    timestamptz(6) NOT NULL DEFAULT now(),
  deleted_at    timestamptz(6)
);

-- 同一课题同一轮次只留一条失败档案
CREATE UNIQUE INDEX IF NOT EXISTS v2_failure_cases_project_version_idx
  ON v2_failure_cases(project_id, version_no)
  WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS v2_failure_cases_student_idx
  ON v2_failure_cases(student_id, occurred_on DESC);
CREATE INDEX IF NOT EXISTS v2_failure_cases_project_idx
  ON v2_failure_cases(project_id, attempt_no);
CREATE INDEX IF NOT EXISTS v2_failure_cases_category_idx
  ON v2_failure_cases(category, status);
CREATE INDEX IF NOT EXISTS v2_failure_cases_status_idx
  ON v2_failure_cases(status, created_at DESC);

-- 状态约束：只能是 open / resolved
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'v2_failure_cases_status_check'
  ) THEN
    ALTER TABLE v2_failure_cases
      ADD CONSTRAINT v2_failure_cases_status_check
      CHECK (status IN ('open','resolved'));
  END IF;
END$$;

-- 分类约束：9 类受控枚举（与 failure-taxonomy.ts 保持一致）
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'v2_failure_cases_category_check'
  ) THEN
    ALTER TABLE v2_failure_cases
      ADD CONSTRAINT v2_failure_cases_category_check
      CHECK (category IN ('operation','reagent','equipment','timing','variable',
                           'measurement','safety','design','other'));
  END IF;
END$$;
