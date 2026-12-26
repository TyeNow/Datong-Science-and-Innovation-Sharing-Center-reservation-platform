-- 学生免审核白名单。注册逻辑改为：
-- 学生填「班级 + 姓名」，命中本表即直接开通；教师用 18 位身份证号码（不再带 G 前缀）。
-- 存量 G 账号不迁移，登录时继续兼容。

CREATE TABLE "student_rosters" (
  "id"         UUID        NOT NULL DEFAULT gen_random_uuid(),
  "class_name" TEXT        NOT NULL,
  "name"       TEXT        NOT NULL,
  "grade"      TEXT,
  "note"       TEXT,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT now(),
  CONSTRAINT "student_rosters_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "student_rosters_class_name_name_key"
  ON "student_rosters" ("class_name", "name");
