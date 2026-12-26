-- V2.1 · 放宽 v2_projects.source 检查约束
--
-- 背景（V2.1 实测发现的真缺陷，成长线 17 张表全空的**根因**）：
--
--   0015 迁移建表时把 source 约束成 CHECK (source IN ('new','relayed','quick'))，
--   但后来两条代码路径写入的值都不在这个白名单里：
--     1) growth-pipeline.service.ts 写 'reservation'
--        —— 预约通过后自动生成的「预约实验档案」课题；
--     2) growth-suite.service.ts 写 'cobuild'
--        —— 从共建课题库一键立项。
--
--   Postgres 直接抛 23514 check constraint violation。
--   而流水线把异常吞进 try/catch 只打一行 warn 日志，
--   业务接口照样返回 200 —— 于是表现为「接口都通、页面都能开，
--   但成长档案一条都长不出来」。这正是 17 张表 0 行的真正原因。
--
-- 处理：把两个合法来源补进约束白名单。
-- 注意 source 字段是 VARCHAR(16)，'reservation'(10) 与 'cobuild'(7) 长度都没问题。

ALTER TABLE v2_projects DROP CONSTRAINT IF EXISTS v2_projects_source_ck;
ALTER TABLE v2_projects
  ADD CONSTRAINT v2_projects_source_ck
  CHECK (source IN ('new','relayed','quick','reservation','cobuild'));
