-- V3 · 成长数据流水线：预约 → 实验档案
--
-- 目标：让「预约被批准」能自动落成一份实验档案（v2_experiment_records），
-- 把事务线（预约审核）与成长线（课题/档案/报告）接上。
--
-- 幂等保障：同一预约只允许对应一份有效档案。PostgreSQL 唯一索引本身无法
-- 直接施加在可空列上（NULL 不算冲突），因此这里用部分唯一索引
-- （只约束 deleted_at IS NULL 的存活记录），既能防重复，又允许历史软删记录共存。
--
-- 迁移是幂等的：重复执行不报错，也不改变已有数据。

CREATE UNIQUE INDEX IF NOT EXISTS v2_experiment_records_reservation_idx
  ON v2_experiment_records (reservation_id)
  WHERE reservation_id IS NOT NULL AND deleted_at IS NULL;

-- 支撑「预约生成的课题」按学生 + 学年查找（流水线复用同一课题，不重复建卡）。
CREATE INDEX IF NOT EXISTS v2_projects_reservation_source_idx
  ON v2_projects (owner_user_id, school_year, source)
  WHERE deleted_at IS NULL;
