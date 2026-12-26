-- 实验室实拍图：站内上传地址或图库路径，最多 8 张，由接口侧校验。
ALTER TABLE "labs" ADD COLUMN "images" TEXT[] NOT NULL DEFAULT '{}';
