-- 实验室不再需要「核验」环节：核验不作为开放、展示、预约的前置条件。
-- 保留 verification_status 字段只为兼容历史数据与原有接口，界面上不再出现核验状态。
ALTER TABLE labs DROP CONSTRAINT IF EXISTS labs_open_requires_verified;

-- 历史数据统一为已核验，避免遗留状态影响其它仍读取该字段的判断。
UPDATE labs SET verification_status = 'verified' WHERE verification_status <> 'verified';
