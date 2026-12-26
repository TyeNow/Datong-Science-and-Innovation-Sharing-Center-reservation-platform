/**
 * 驳回理由六档。前端下拉与后端校验共用同一份定义，
 * 避免出现的"前端能选、后端拒收"的错位。
 */
export const REJECT_REASON_CODES = [
  "safety",
  "materials",
  "equipment",
  "time_conflict",
  "procedure",
  "other",
] as const;

export type RejectReasonCode = (typeof REJECT_REASON_CODES)[number];

export const REJECT_REASON_LABELS: Record<RejectReasonCode, string> = {
  safety: "安全风险",
  materials: "材料试剂不足",
  equipment: "仪器设备不可用",
  time_conflict: "时段冲突",
  procedure: "实验方案不完整",
  other: "其他",
};

/** 拼给用户看的一句话，用于通知正文与预约表的历史字段。 */
export function rejectReasonText(code: RejectReasonCode, detail?: string | null): string {
  const label = REJECT_REASON_LABELS[code];
  const extra = detail?.trim();
  return extra ? `${label}：${extra}` : label;
}
