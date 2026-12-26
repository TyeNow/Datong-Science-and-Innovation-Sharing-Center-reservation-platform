/**
 * 保留历史导入路径：CSV 单元格防注入逻辑已上提到 common/utils/csv.ts，
 * 供预约台账、量表数据、教学资料质控三处导出共用，避免各写一份漏掉防护。
 */
export { sanitizeCell, csvCell, csvDocument } from "../../common/utils/csv";
