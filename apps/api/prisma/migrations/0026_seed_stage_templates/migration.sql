-- V2.1 · 预置课题流程模板
--
-- 背景：v2_stage_templates 表建好后一直是空的（0 行）。
-- 而「新建课题自动铺流程节点」这条链路（initStages）的前提就是要有模板，
-- 没有模板就直接抛 404「没有可用的阶段模板」。
-- 于是「灵感 4 · 课题流程化」在生产环境从来没能跑起来过 ——
-- 建课题 → 自动铺节点这条路是断的。
--
-- 这里预置两套模板：
--   1) 标准科创探究流程（默认）：问题 → 方案 → 实施 → 反思 → 成果
--   2) 快速验证流程：立项 → 验证 → 结论
--
-- 用 ON CONFLICT DO NOTHING 去重：先建唯一索引，
-- 否则这张表没有唯一约束，重复执行本迁移会插出重复行。
-- 部分唯一索引保证「默认模板」全局只有一套。
CREATE UNIQUE INDEX IF NOT EXISTS v2_stage_templates_uniq
  ON v2_stage_templates (name, stage_key);
CREATE UNIQUE INDEX IF NOT EXISTS v2_stage_templates_default_uniq
  ON v2_stage_templates (is_default)
  WHERE is_default;

-- 1) 标准科创探究流程（默认模板）
INSERT INTO v2_stage_templates (name, stage_key, title, requirement, sort_no, is_default)
VALUES
  ('标准科创探究流程', 'question', '提出研究问题',
   '用一句话说清你要研究的现象与想回答的问题，必须是可被实验证伪的陈述。', 1, TRUE),
  ('标准科创探究流程', 'plan', '设计实验方案',
   '写明变量、器材、步骤与数据采集方式，说明每一步预期看到什么结果。', 2, FALSE),
  ('标准科创探究流程', 'execute', '实施并记录过程',
   '如实记录关键数据与异常情况；失败也要写，写清楚当时怎么处理的。', 3, FALSE),
  ('标准科创探究流程', 'reflect', '反思与迭代',
   '对照方案检查实际过程，指出偏差在哪里、下一次怎么改，而不是只写感受。', 4, FALSE),
  ('标准科创探究流程', 'conclude', '形成结论与成果',
   '给出结论及其证据来源，说明结论的适用边界，整理可展示的成果形式。', 5, FALSE)
ON CONFLICT DO NOTHING;

-- 2) 快速验证流程（适合一两节课的小探究）
INSERT INTO v2_stage_templates (name, stage_key, title, requirement, sort_no, is_default)
VALUES
  ('快速验证流程', 'question', '明确验证目标',
   '说明要验证的是哪一条已有结论或猜想，以及用什么现象来判断对错。', 1, FALSE),
  ('快速验证流程', 'verify', '动手验证',
   '按步骤完成验证并保留原始数据，不得只写结论不写数据。', 2, FALSE),
  ('快速验证流程', 'conclude', '结论与反思',
   '写明验证结果是否支持原判断，并说明这个结论能推广到哪里。', 3, FALSE)
ON CONFLICT DO NOTHING;
