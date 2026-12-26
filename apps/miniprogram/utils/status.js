/**
 * 状态文案与色调，口径与 Web 端 apps/web/src/lib/status.ts 完全一致。
 * 两端文案一旦漂移，学生看到的"已驳回"理由就会对不上审核端的操作。
 */

const STATUS_LABEL = {
  pending: '待审核',
  approved: '已通过',
  rejectedConflict: '已驳回-时段冲突',
  rejectedSafety: '已驳回-安全原因',
  rejectedFeasibility: '已驳回-可行性',
  cancelled: '已取消',
  expired: '已过期',
  completed: '已完成',
  withdrawn: '已撤回',
};

const REJECT_REASON_LABEL = {
  safety: '安全风险',
  materials: '材料试剂不足',
  equipment: '仪器设备不可用',
  time_conflict: '时段冲突',
  procedure: '实验方案不完整',
  other: '其他',
};

function rejectedLabel(reasonType) {
  const raw = reasonType || '';
  const v = raw.toLowerCase();
  if (raw === 'TIME_CONFLICT' || v === 'time_conflict' || v.includes('conflict')) {
    return STATUS_LABEL.rejectedConflict;
  }
  if (raw === 'SAFETY_REJECT' || v === 'safety' || v.includes('safety')) {
    return STATUS_LABEL.rejectedSafety;
  }
  if (
    raw === 'RESOURCE_UNAVAILABLE' ||
    v === 'feasibility' ||
    v.includes('feasib') ||
    v.includes('resource')
  ) {
    return STATUS_LABEL.rejectedFeasibility;
  }
  return '已驳回';
}

function rejectReasonLabel(code) {
  if (!code) return '未填写原因';
  return REJECT_REASON_LABEL[code] || code;
}

/** 预约 / 申请 / 报名 共用一个状态机文案。 */
function statusLabel(status, reasonType) {
  switch (status) {
    case 'pending':
      return STATUS_LABEL.pending;
    case 'approved':
    case 'enrolled':
      return STATUS_LABEL.approved;
    case 'waitlisted':
      return '已候补';
    case 'cancelled':
    case 'withdrawn':
      return STATUS_LABEL.cancelled;
    case 'expired':
      return STATUS_LABEL.expired;
    case 'completed':
      return STATUS_LABEL.completed;
    case 'rejected':
      return rejectedLabel(reasonType);
    default:
      return String(status || '');
  }
}

/** 返回 design-tokens 里的状态色名，供 wxss 里挂 class。 */
function statusTone(status, reasonType) {
  if (status === 'pending') return 'pending';
  if (status === 'approved' || status === 'enrolled') return 'approved';
  if (status === 'waitlisted') return 'waitlisted';
  if (status === 'cancelled' || status === 'withdrawn') return 'cancelled';
  if (status === 'expired') return 'expired';
  if (status === 'completed') return 'done';
  if (status === 'rejected') {
    return rejectedLabel(reasonType) === STATUS_LABEL.rejectedConflict ? 'conflict' : 'rejected';
  }
  return 'cancelled';
}

function courseStatusLabel(status) {
  const map = {
    draft: '草稿',
    published: '已发布',
    signup_closed: '报名已截止',
    completed: '已完成',
    cancelled: '已取消',
  };
  return map[status] || status || '';
}

function sourceLabel(source) {
  if (source === 'teacher') return '教师预约';
  if (source === 'experiment_request') return '学生自主实验';
  if (source === 'open_course') return '开放课';
  if (source === 'legacy_migration') return '迁移占用';
  return source || '';
}

module.exports = {
  STATUS_LABEL,
  REJECT_REASON_LABEL,
  statusLabel,
  statusTone,
  rejectReasonLabel,
  courseStatusLabel,
  sourceLabel,
};
