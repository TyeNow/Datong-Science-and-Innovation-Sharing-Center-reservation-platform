-- V2.6.6 · 成长报告章节支持富文本
--
-- 背景：成长报告章节是最需要排版的地方（教师评语、下阶段计划都是长文），
-- 但它一直存纯文本，写出来只有一段流水账。加富文本编辑后，
-- 需要一个标记区分「这段是富文本 HTML」与「这段是老数据纯文本」——
-- 否则历史章节会被当 HTML 渲染，尖括号之类的东西会露出马脚。
--
-- is_html = false：body 是纯文本，按原样渲染（历史数据）
-- is_html = true ：body 是经白名单清洗过的 HTML

ALTER TABLE v2_report_sections
  ADD COLUMN IF NOT EXISTS is_html boolean NOT NULL DEFAULT false;

-- 历史数据统一标记为纯文本
UPDATE v2_report_sections SET is_html = false WHERE is_html IS NULL;
