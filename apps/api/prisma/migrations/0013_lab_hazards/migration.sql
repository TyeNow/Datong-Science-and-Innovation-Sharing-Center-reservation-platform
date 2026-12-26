-- 实验室安全隐患标注：管理员在设置页从平台预设清单里勾选，主页按配置展示。
ALTER TABLE "labs" ADD COLUMN "hazards" TEXT[] NOT NULL DEFAULT '{}';
