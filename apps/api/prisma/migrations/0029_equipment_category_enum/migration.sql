-- V2.3 · 器材类别收敛为受控枚举
--
-- 背景：category 此前是自由文本，单条创建时任何字符串都能进，
-- Excel 批量导入又硬编码成 'general'，库里同时躺着 'general' 与 '测量仪器' 两种写法，
-- 按类别筛选无从下手。
--
-- 做法：
--   1. 把中文标签归一到英文 key（'测量仪器' → 'instrument'）；
--   2. 把不在枚举内的历史值收敛到 'general'；
--   3. 加 CHECK 约束挡住后续非法值；
--   4. 类别本身不做唯一约束——同一类别下可以有任意多件器材。
--
-- 枚举：general 通用器材 / instrument 测量仪器 / glassware 玻璃器皿 /
--        reagent 试剂耗材 / machine 大型设备 / safety 安全防护 / other 其他

UPDATE v2_equipment
   SET category = 'instrument'
 WHERE category IN ('测量仪器', 'instrument');

UPDATE v2_equipment
   SET category = 'glassware'
 WHERE category IN ('玻璃器皿', 'glassware');

UPDATE v2_equipment
   SET category = 'reagent'
 WHERE category IN ('试剂耗材', 'reagent');

UPDATE v2_equipment
   SET category = 'machine'
 WHERE category IN ('大型设备', 'machine');

UPDATE v2_equipment
   SET category = 'safety'
 WHERE category IN ('安全防护', 'safety');

UPDATE v2_equipment
   SET category = 'other'
 WHERE category IN ('其他', 'other');

-- 兜底：任何不在枚举内的历史值收敛到通用器材
UPDATE v2_equipment
   SET category = 'general'
 WHERE category IS NULL
    OR category NOT IN ('general','instrument','glassware','reagent','machine','safety','other');

-- 加上取值约束
ALTER TABLE v2_equipment
  DROP CONSTRAINT IF EXISTS v2_equipment_category_check;

ALTER TABLE v2_equipment
  ADD CONSTRAINT v2_equipment_category_check
  CHECK (category IN ('general','instrument','glassware','reagent','machine','safety','other'));
