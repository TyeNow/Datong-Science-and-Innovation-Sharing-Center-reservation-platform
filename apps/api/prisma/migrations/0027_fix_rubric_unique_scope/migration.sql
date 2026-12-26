-- V2.1 · 修正自建量规的唯一约束维度
--
-- 背景：0021 迁移把唯一索引建成 `UNIQUE (version_label)`，
-- 也就是「版本号在全系统唯一」。
-- 这意味着整个学校只能存在一个叫 v1 的量规 —— 建第二个不同名的 v1 量规就会
-- 撞唯一索引。V2.1 实测创建第二个量规时 500 就是这么来的。
--
-- 语义上正确的约束是「同名量规的版本号唯一」：
--   同一份量规不能有两个 v1，但不同量规各自有 v1 完全没问题。
--
-- 处理：把唯一索引改成 (name, version_label)。
-- 先删旧索引再建新的；数据本身不受影响（现存数据的 version_label 各不相同）。

DROP INDEX IF EXISTS v2_custom_rubrics_version_uq;
CREATE UNIQUE INDEX IF NOT EXISTS v2_custom_rubrics_name_version_uq
  ON v2_custom_rubrics (name, version_label);
