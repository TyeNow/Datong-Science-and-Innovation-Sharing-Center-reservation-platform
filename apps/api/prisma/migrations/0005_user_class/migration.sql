-- 班级 / 教研组：注册与后台建档时采集，用于预约审核表与导出。
-- 全部可空，存量用户不受影响；不设默认值，避免把"未填"伪装成某个班。
ALTER TABLE "users"
  ADD COLUMN "class_name" TEXT,
  ADD COLUMN "grade" TEXT;

COMMENT ON COLUMN "users"."class_name" IS '学生班级或教师教研组，如 高一二班 / 信息技术组';
COMMENT ON COLUMN "users"."grade" IS '年级或学段，如 高一 / 高二 / 教师，仅用于筛选排序';
