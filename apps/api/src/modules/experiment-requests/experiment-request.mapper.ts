/** 实验申请对外形状。单独成文件，便于两端共用同一套字段口径。 */
export type ExperimentRequestRow = {
  id: string;
  userId: string;
  labId: string;
  title: string;
  description: string | null;
  status: string;
  dueAt: Date;
  slaOverdue: boolean;
  reservationId: string | null;
  submittedBy?: string | null;
  rejectReasonCode?: string | null;
  rejectReasonDetail?: string | null;
  reservation?: {
    date: Date;
    periodIds: string[];
    startsAt: Date;
    endsAt: Date;
    status: string;
  } | null;
};

export function experimentRequestPublic(row: ExperimentRequestRow) {
  return {
    id: row.id,
    user_id: row.userId,
    lab_id: row.labId,
    title: row.title,
    description: row.description,
    status: row.status,
    due_at: row.dueAt,
    sla_overdue: row.slaOverdue,
    reservation_id: row.reservationId,
    submitted_by: row.submittedBy ?? null,
    reject_reason_code: row.rejectReasonCode ?? null,
    reject_reason_detail: row.rejectReasonDetail ?? null,
    // 申请本身不存日期与节次，全都挂在关联的占用记录上。
    // 不返回来，小程序/网页只能显示"待定"，学生看不出自己申请的是哪节课。
    date: row.reservation ? row.reservation.date.toISOString().slice(0, 10) : null,
    period_ids: row.reservation?.periodIds ?? [],
    starts_at: row.reservation?.startsAt ?? null,
    ends_at: row.reservation?.endsAt ?? null,
    reservation_status: row.reservation?.status ?? null,
  };
}
