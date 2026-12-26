-- V2.4 #6 · 课题来源枚举扩容：申报立项（proposal）与组队立项（team）
-- 0036_project_lifecycle_source

ALTER TABLE v2_projects DROP CONSTRAINT IF EXISTS v2_projects_source_ck;
ALTER TABLE v2_projects ADD CONSTRAINT v2_projects_source_ck
  CHECK (source::text = ANY (ARRAY[
    'new', 'relayed', 'quick', 'reservation', 'cobuild',
    'proposal', 'team'
  ]::character varying[]));

COMMENT ON COLUMN v2_projects.source IS
  '课题来源：new 自建 / relayed 转交 / quick 随手记 / reservation 预约 / cobuild 共建 / proposal 申报立项 / team 组队立项';
