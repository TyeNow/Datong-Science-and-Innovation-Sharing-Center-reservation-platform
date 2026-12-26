-- 0003_reject_reason_enum_unify
--
-- 背景：0002 曾以 text 列 + CHECK 白名单落地，白名单值是
--   safety / material / instrument / schedule_conflict / incomplete_info / other
-- 而后端 DTO 与前端下拉使用的是另一套
--   safety / materials / equipment / time_conflict / procedure / other
-- 两套值不一致的结果：实验员选「材料试剂不足」提交时被数据库 CHECK 拒绝，
-- 接口 500，学生看不到任何驳回原因。
--
-- 本迁移把历史值映射到统一口径，并把列升级为真正的 enum 类型，
-- 与 schema.prisma 的 RejectReasonCode 对齐，避免再次漂移。

-- 1) 先拆掉旧白名单，否则 UPDATE 成新值会被约束挡住
ALTER TABLE experiment_requests
  DROP CONSTRAINT IF EXISTS experiment_requests_reject_reason_code_check;
ALTER TABLE experiment_requests
  DROP CONSTRAINT IF EXISTS experiment_requests_reject_reason_chk;

-- 2) 历史值映射（幂等：只动旧值）
--    只在列仍是 text 时执行。线上库此前手工改为 enum，这一步会被跳过，
--    否则把字符串与 enum 直接比较会直接报 22P02，全新库从零迁移同样跑不通。
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
     WHERE table_name = 'experiment_requests'
       AND column_name = 'reject_reason_code'
       AND data_type <> 'USER-DEFINED'
  ) THEN
    UPDATE experiment_requests
       SET reject_reason_code = CASE reject_reason_code
             WHEN 'material'          THEN 'materials'
             WHEN 'instrument'        THEN 'equipment'
             WHEN 'schedule_conflict' THEN 'time_conflict'
             WHEN 'incomplete_info'   THEN 'procedure'
             ELSE reject_reason_code
           END
     WHERE reject_reason_code IN ('material', 'instrument', 'schedule_conflict', 'incomplete_info');
  END IF;
END
$$;

-- 3) 建枚举类型（新库上 0002 可能已经建过，这里跳过）
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'RejectReasonCode') THEN
    CREATE TYPE "RejectReasonCode" AS ENUM (
      'safety', 'materials', 'equipment', 'time_conflict', 'procedure', 'other'
    );
  END IF;
END
$$;

-- 4) 列升级为 enum。先转 text 再转 enum，兼容旧的 text 列与新的 enum 列两种起点
ALTER TABLE experiment_requests
  ALTER COLUMN reject_reason_code TYPE "RejectReasonCode"
  USING reject_reason_code::text::"RejectReasonCode";

-- 5) 状态与原因的对应关系：驳回必须有原因，未驳回必须没有
ALTER TABLE experiment_requests
  ADD CONSTRAINT experiment_requests_reject_reason_state_chk
  CHECK (
    (status <> 'rejected' AND reject_reason_code IS NULL)
    OR (status = 'rejected' AND reject_reason_code IS NOT NULL)
  );

CREATE INDEX IF NOT EXISTS experiment_requests_reject_code_idx
  ON experiment_requests (reject_reason_code);
