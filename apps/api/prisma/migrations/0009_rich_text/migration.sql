-- 成果展示升级为富文本博客：新增已清洗的 HTML 正文列。
-- 旧 content / blocks 保留，供历史文章回退渲染，无需数据迁移。
ALTER TABLE "showcases"
  ADD COLUMN "body_html" TEXT;
