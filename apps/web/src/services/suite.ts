import { apiFetch } from '../lib/http';
import { qs } from '../lib/paginate';

export type SuiteQuery = Record<string, string | number | boolean | undefined>;
export type SuiteRow = Record<string, unknown>;

const q = (p: string, query?: SuiteQuery) => `/v2-ext/suite${p}${qs(query ?? {})}`;
const get = <T>(p: string, query?: SuiteQuery) => apiFetch<T>(q(p, query));
const post = <T>(p: string, body: SuiteRow = {}) =>
  apiFetch<T>(q(p), { method: 'POST', body: JSON.stringify(body) });
const patch = <T>(p: string, body: SuiteRow = {}) =>
  apiFetch<T>(q(p), { method: 'PATCH', body: JSON.stringify(body) });
const del = <T>(p: string) => apiFetch<T>(q(p), { method: 'DELETE' });

/**
 * V2.0 正式版 · 成长套件前端 API（灵感 1–7）
 *
 * 与 v2extApi 分开：v2ext 是既有五个模块的增强接口，这里是全新套件，
 * 便于后续独立演进或整体下线。
 */
/** V2.1 · 预约 → 成长 转化漏斗 */
export interface FunnelStage {
  key: string;
  label: string;
  count: number;
  rateFromPrev: number;
  rateFromTop: number;
  dropped: number;
}

export interface FunnelData {
  stages: FunnelStage[];
  durations: { key: string; label: string; medianDays: number | null }[];
  trend: { month: string; submitted: number; approved: number; archived: number }[];
  scope: string;
  generatedAt: string;
}

/** V2.2 · 漏斗待办队列（H3） */
export interface FunnelTodo {
  stage_key: string;
  stage_label: string;
  record_id: string;
  title: string;
  student_name: string;
  stalled_days: number;
  stalled_at: string | null;
  link: string;
}
export interface FunnelTodos {
  items: FunnelTodo[];
  total: number;
  by_stage: { key: string; label: string; count: number }[];
  generated_at: string;
}

export const suiteApi = {
  /** 预约 → 成长 转化漏斗 */
  funnel: (query: SuiteQuery = {}) => get<FunnelData>('/funnel', query),
  /** V2.2 · 卡点待办队列 */
  funnelTodos: (query: SuiteQuery = {}) => get<FunnelTodos>('/funnel/todos', query),

  // ---------------- 灵感 1：实验会话 ----------------
  sessions: (query: SuiteQuery = {}) =>
    get<{ items: SuiteRow[] }>('/sessions', query),
  session: (id: string) =>
    get<{ session: SuiteRow; evidence: SuiteRow[] }>(`/sessions/${id}`),
  checkin: (id: string, checkinToken: string) =>
    post<{ ok: boolean }>(`/sessions/${id}/checkin`, { checkin_token: checkinToken }),
  /** V2.2 · 签到带文字备注与现场照片 */
  checkinWithEvidence: (id: string, body: SuiteRow) =>
    post<{ ok: boolean; checkin_images?: string[] }>(`/sessions/${id}/checkin`, body),
  /** V2.2 · 上传现场照片，返回 key */
  uploadCheckinImage: (id: string, file: File) => {
    const fd = new FormData();
    fd.append('file', file);
    return apiFetch<{ key: string; url: string; size_bytes: number }>(
      `/v2-ext/suite/sessions/${id}/checkin-images`,
      { method: 'POST', body: fd },
    );
  },
  /** 现场照片需要带 Authorization，不能直接用 img src，转成 blob URL */
  checkinImageBlob: async (key: string) => {
    const res = await apiFetch<Response>(`/v2-ext/suite/checkin-images/${key}`, { raw: true });
    return URL.createObjectURL(await res.blob());
  },
  checkinByToken: (checkinToken: string) =>
    post<{ ok: boolean; session: SuiteRow }>('/sessions/checkin-by-token', { checkin_token: checkinToken }),
  completeSession: (id: string, body: SuiteRow = {}) =>
    post<{ ok: boolean }>(`/sessions/${id}/complete`, body),
  attachEvidence: (id: string, body: SuiteRow) =>
    post<{ ok: boolean }>(`/sessions/${id}/evidence`, body),
  ensureSession: (reservationId: string) =>
    post<{ ok: boolean; id: string; checkin_token: string }>(`/sessions/by-reservation/${reservationId}`),

  // ---------------- 灵感 2：时间线与快照 ----------------
  timeline: (query: SuiteQuery = {}) =>
    get<{ student_id: string; school_year: string; items: SuiteRow[]; snapshots: SuiteRow[] }>('/timeline', query),
  createSnapshot: (body: SuiteRow) => post<{ ok: boolean }>('/snapshots', body),

  // ---------------- 灵感 3：数字孪生 ----------------
  labBoard: (query: SuiteQuery = {}) =>
    get<{ date: string; labs: SuiteRow[]; upcoming: SuiteRow[]; anomalies: SuiteRow[] }>('/lab-board', query),
  labHeatmap: (query: SuiteQuery = {}) =>
    get<{ days: number; labs: SuiteRow[]; daily: SuiteRow[] }>('/lab-heatmap', query),
  /** 智能时段推荐：返回各节次热度打分与 recommended 标记（V2.9.5） */
  recommendSlots: (query: SuiteQuery = {}) =>
    get<{ lab_id: string; days: number; slots: SuiteRow[] }>('/recommend-slots', query),
  equipment: (query: SuiteQuery = {}) => get<{ items: SuiteRow[] }>('/equipment', query),
  saveEquipment: (body: SuiteRow) => post<{ ok: boolean; id: string }>('/equipment', body),
  deleteEquipment: (id: string) => del<{ ok: boolean }>(`/equipment/${id}`),
  consumables: (query: SuiteQuery = {}) =>
    get<{ items: SuiteRow[]; pending_returns: SuiteRow[] }>('/consumables', query),
  logConsumable: (body: SuiteRow) => post<{ ok: boolean }>('/consumables', body),
  returnConsumable: (id: string) => post<{ ok: boolean }>(`/consumables/${id}/return`),
  safetyAcks: (query: SuiteQuery = {}) => get<{ items: SuiteRow[] }>('/safety-acks', query),
  ackSafety: (body: SuiteRow) => post<{ ok: boolean }>('/safety-acks', body),

  // ---------------- 灵感 4：课题流程 ----------------
  stages: (projectId: string) => get<{ items: SuiteRow[] }>('/stages', { project_id: projectId }),
  initStages: (projectId: string, body: SuiteRow = {}) =>
    post<{ ok: boolean; count: number }>(`/stages/init/${projectId}`, body),
  reviewStage: (id: string, body: SuiteRow) => patch<{ ok: boolean }>(`/stages/${id}`, body),
  promoteCobuild: (postId: string, body: SuiteRow = {}) =>
    post<{ ok: boolean; project_id: string }>(`/cobuild/${postId}/promote`, body),
  stageTemplates: () => get<{ items: SuiteRow[] }>('/stage-templates'),

  // ---------------- 灵感 5：轻教研 ----------------
  commentLibrary: (query: SuiteQuery = {}) => get<{ items: SuiteRow[] }>('/comment-library', query),
  saveComment: (body: SuiteRow) => post<{ ok: boolean; id: string }>('/comment-library', body),
  useComment: (id: string) => post<{ ok: boolean }>(`/comment-library/${id}/use`),
  deleteComment: (id: string) => del<{ ok: boolean }>(`/comment-library/${id}`),
  customRubrics: () => get<{ items: SuiteRow[] }>('/custom-rubrics'),
  saveCustomRubric: (body: SuiteRow) => post<{ ok: boolean; id: string }>('/custom-rubrics', body),
  deleteCustomRubric: (id: string) => del<{ ok: boolean }>(`/custom-rubrics/${id}`),
  draftComment: (body: SuiteRow) =>
    post<{ ok: boolean; draft: string; source: string; evidence_count?: number }>('/ai/draft-comment', body),

  // ---------------- 灵感 6：家校与展示 ----------------
  digests: (query: SuiteQuery = {}) => get<{ items: SuiteRow[] }>('/digests', query),
  ensureDigest: (body: SuiteRow) =>
    post<{ ok: boolean; id: string; token: string; created: boolean }>('/digests', body),
  deleteDigest: (id: string) => del<{ ok: boolean }>(`/digests/${id}`),
  digestContent: (token: string) => get<SuiteRow>(`/digest/${token}`),
  showcaseEvidence: (showcaseId: string) =>
    get<{ items: SuiteRow[] }>(`/showcase/${showcaseId}/evidence`),
  attachShowcaseEvidence: (showcaseId: string, body: SuiteRow) =>
    post<{ ok: boolean }>(`/showcase/${showcaseId}/evidence`, body),
  detachShowcaseEvidence: (id: string) => del<{ ok: boolean }>(`/showcase-evidence/${id}`),
  labQrPayload: (labId: string) => get<SuiteRow>(`/lab/${labId}/qr`),

  // ---------------- 灵感 7：数据治理 ----------------
  auditTimeline: (query: SuiteQuery = {}) =>
    get<{ deletions: SuiteRow[]; logs: SuiteRow[]; archives: SuiteRow[] }>('/audit-timeline', query),
  archiveYear: (body: SuiteRow) => post<{ ok: boolean; stats: SuiteRow }>('/archives', body),
  restoreYear: (body: SuiteRow) => post<{ ok: boolean }>('/archives/restore', body),
  listExports: (query: SuiteQuery = {}) => get<{ items: SuiteRow[] }>('/exports', query),
  growthExport: (query: SuiteQuery = {}) => get<SuiteRow>('/growth-export', query),
};

/* ========================================================================
 * V2.4 · 实验前安全检查表
 *
 * 与会话接口分开放在独立前缀下：安全是独立的一块业务，
 * 将来加「安全演练」「隐患上报」时有个明确归属位置。
 * ======================================================================== */

export interface SafetyCheckItem {
  key: string;
  label: string;
  hint?: string;
  blocking: boolean;
  checked: boolean;
  note?: string | null;
  checked_at?: string | null;
}

export interface SafetyChecklist {
  session_id: string;
  lab_id: string | null;
  status: string;
  items: SafetyCheckItem[];
  total: number;
  checked_count: number;
  blocking_pending: number;
  all_blocking_done: boolean;
}

export const safetyCheckApi = {
  /** 会话的安全检查清单与当前确认状态 */
  session: (sessionId: string) =>
    apiFetch<SafetyChecklist>(`/v2-ext/safety-checks/sessions/${sessionId}`),
  /** 逐项确认（可一次提交多项，弱网现场批量补录用） */
  confirm: (sessionId: string, items: Array<{ key: string; checked: boolean; note?: string }>) =>
    apiFetch<SafetyChecklist>(`/v2-ext/safety-checks/sessions/${sessionId}/confirm`, {
      method: 'POST',
      body: JSON.stringify({ items }),
    }),
  /** 某实验室的检查项定义（管理员维护用） */
  labItems: (labId: string) =>
    apiFetch<{
      items: Array<{
        key: string;
        label: string;
        hint: string;
        hazard: string;
        blocking: boolean;
        /** 当前危险标签下必须存在，不允许停用 */
        mandatory?: boolean;
      }>;
    }>(`/v2-ext/safety-checks/labs/${labId}/items`),
  /** 管理员覆盖式保存检查项定义 */
  saveLabItems: (
    labId: string,
    items: Array<{ key: string; label?: string; hint?: string; blocking?: boolean; active?: boolean }>,
  ) =>
    apiFetch<{
      items: Array<{
        key: string;
        label: string;
        hint: string;
        hazard: string;
        blocking: boolean;
        mandatory?: boolean;
      }>;
    }>(`/v2-ext/safety-checks/labs/${labId}/items`, {
      method: 'POST',
      body: JSON.stringify({ items }),
    }),
  /** 漏斗用：进行中但安全检查未完成的会话 */
  pending: (limit = 50) =>
    apiFetch<{ items: SuiteRow[] }>(`/v2-ext/safety-checks/pending?limit=${limit}`),
};

/** V2.4 · 班级维度成长画像（灵感 3） */
export interface ClassSummary {
  class_name: string;
  students: number;
  projects: number;
  records: number;
  equipment_kinds: number;
}

export interface PortraitStudent {
  student_id: string;
  name: string;
  sessions: number;
  records: number;
  max_iteration: number;
  failures: number;
  projects: number;
  equipment_kinds: number;
  reports: number;
}

export interface ClassPortrait {
  school_year: string;
  class_name: string;
  scope: string;
  aggregate: {
    students: number;
    sessions: number;
    records: number;
    avg_records: number;
    avg_iteration: number;
    equipment_kinds: number;
    failure_reflect_rate: number;
    projects: number;
    reports: number;
    active_students: number;
  };
  buckets: Array<{ label: string; count: number }>;
  dimensions: Array<{ key: string; avg_level: number; samples: number; score: number }>;
  class_curve: Array<{ month: string; total: number }>;
  students: PortraitStudent[];
  curve: Array<{ student_id: string; name: string; points: Array<{ month: string; total: number; month_count: number }> }>;
  groups: Array<{
    project_id: string;
    title: string;
    status: string;
    members: number;
    stages: number;
    stages_done: number;
    records: number;
    max_iteration: number;
    equipment_kinds: number;
    radar: { members: number; stage_progress: number; records: number; iteration: number; equipment: number };
  }>;
}

export const classPortraitApi = {
  /** 班级列表 */
  classes: (query: SuiteQuery = {}) =>
    apiFetch<{ school_year: string; items: ClassSummary[] }>(
      `/v2-ext/class-portrait/classes${qs(query)}`,
    ),
  /** 班级画像详情 */
  detail: (query: SuiteQuery = {}) =>
    apiFetch<ClassPortrait>(`/v2-ext/class-portrait${qs(query)}`),
  /** 学生在班内的相对位置（分位，不是名次） */
  position: (query: SuiteQuery = {}) =>
    apiFetch<{ class_name: string; records: number; percentile: number; note: string }>(
      `/v2-ext/class-portrait/position${qs(query)}`,
    ),
};

/** V2.4 · 失败与试错档案（灵感 4） */
export interface FailureCategoryMeta {
  key: string;
  label: string;
  hint: string;
}

export interface FailureCase {
  id: string;
  project_id: string;
  project_title: string;
  student_id: string;
  student_name: string;
  class_name: string | null;
  record_id: string | null;
  version_no: number;
  attempt_no: number;
  category: string;
  category_label: string;
  symptom: string;
  cause: string | null;
  change: string | null;
  status: 'open' | 'resolved';
  occurred_on: string | null;
  resolved_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface FailureSummary {
  scope: string;
  total_cases: number;
  resolved: number;
  open: number;
  resolved_rate: number;
  projects: number;
  students: number;
  avg_attempt: number;
  buckets: Array<FailureCategoryMeta & { count: number; rate: number }>;
  depth: Array<{ attempts: number; projects: number }>;
  open_items: Array<{
    id: string;
    symptom: string;
    category: string;
    category_label: string;
    attempt_no: number;
    project_title: string;
    student_name: string;
    class_name: string | null;
    created_at: string;
  }>;
  note: string;
}

export interface FailureIteration {
  project_id: string;
  title: string;
  student_id: string;
  student_name: string;
  class_name: string | null;
  record_count: number;
  attempts: number;
  resolved: number;
  open: number;
  steps: Array<{
    id: string;
    attempt_no: number;
    version_no: number;
    category: string;
    category_label: string;
    symptom: string;
    cause: string | null;
    change: string | null;
    status: 'open' | 'resolved';
    occurred_on: string | null;
    resolved_at: string | null;
  }>;
}

// 注意：写操作必须用下面这两个方法，不能把 { method, body } 塞进 qs()。
// qs() 只负责拼查询串，塞进去的话 method/body 会变成 URL 查询参数，
// 请求就变成「GET /xxx?method=POST&body=...」—— 服务端收到的是 GET，
// 前端看起来「点了没反应」，接口却返回 404/405，很难排查。
const fq = (p: string, query?: SuiteQuery) => `/v2-ext/failure-archive${p}${qs(query ?? {})}`;
const fqWrite = <T>(p: string, init: RequestInit) =>
  apiFetch<T>(`/v2-ext/failure-archive${p}`, init);

export const failureArchiveApi = {
  /** 失败原因分类元数据（九类受控枚举） */
  categories: () => apiFetch<{ items: FailureCategoryMeta[] }>(fq('/categories')),
  /** 失败档案列表 */
  list: (query: SuiteQuery = {}) =>
    apiFetch<{ items: FailureCase[]; scope: string }>(fq('', query)),
  /** 单条失败档案 */
  detail: (id: string) => apiFetch<FailureCase>(fq(`/${id}`)),
  /** 迭代过程时间线 */
  iteration: (query: SuiteQuery = {}) =>
    apiFetch<{
      items: FailureIteration[];
      total_attempts: number;
      total_resolved: number;
      note: string;
    }>(fq('/iteration/timeline', query)),
  /** 汇总：原因分布、迭代深度、未解决清单 */
  summary: (query: SuiteQuery = {}) => apiFetch<FailureSummary>(fq('/summary/stats', query)),
  /** 新建失败档案 */
  create: (body: SuiteRow) =>
    fqWrite<{
      id: string;
      category: string;
      category_label: string;
      auto_matched: string | null;
      auto_attributed: boolean;
      attempt_no: number;
      version_no: number;
    }>('', { method: 'POST', body: JSON.stringify(body) }),
  /** 编辑 / 标记已解决 */
  update: (id: string, body: SuiteRow) =>
    fqWrite<FailureCase>(`/${id}`, { method: 'PATCH', body: JSON.stringify(body) }),
  /** 删除 */
  remove: (id: string) =>
    fqWrite<{ ok: boolean; id: string }>(`/${id}`, { method: 'DELETE' }),
};

/** V2.4 · 未成年人授权完整闭环（灵感 5） */
export interface ConsentRecord {
  id: string;
  student_id: string;
  student_name: string;
  class_name: string | null;
  school_year: string;
  guardian_name: string;
  guardian_relation: string;
  guardian_contact: string | null;
  scope: string;
  scope_list: string[];
  scope_labels: string[];
  status: 'pending' | 'signed' | 'verified' | 'rejected' | 'expired' | 'revoked';
  status_label: string;
  signature_text: string | null;
  signed_at: string | null;
  signed_by: string | null;
  verified_at: string | null;
  verify_note: string | null;
  valid_from: string | null;
  expires_at: string | null;
  revoked_at: string | null;
  revoke_reason: string | null;
  overdue: boolean;
  event_count: number;
  note: string | null;
  created_at: string;
}

export interface ConsentEvent {
  id: string;
  event: string;
  detail: string | null;
  actor_name: string | null;
  created_at: string;
  payload: Record<string, unknown>;
}

export interface ConsentQueueItem {
  id: string;
  student_id: string;
  student_name: string;
  class_name: string | null;
  guardian_name: string;
  guardian_relation: string;
  scope: string;
  scope_labels: string[];
  status: string;
  status_label: string;
  signed_at: string | null;
  signed_by: string | null;
  created_at: string;
}

export interface ConsentOverview {
  total: number;
  by_status: Record<string, number>;
  verified: number;
  pending_sign: number;
  revoked: number;
  expiring_soon: number;
  risky_students: number;
  status_labels: Record<string, string>;
  scope_labels: Record<string, string>;
  expiring_items: Array<{
    id: string;
    student_name: string;
    class_name: string | null;
    guardian_name: string;
    expires_at: string;
  }>;
  risky_items: Array<{
    student_id: string;
    student_name: string;
    class_name: string | null;
    public_count: number;
  }>;
}

export interface ConsentPublicView {
  student_name: string;
  class_name: string | null;
  grade: string | null;
  guardian_name: string;
  status: string;
  status_label: string;
  scope: string[];
  scope_labels: string[];
  signed_at: string | null;
  signed_by: string | null;
  expires_at: string | null;
  revoked_at: string | null;
  revoke_reason: string | null;
  can_sign: boolean;
  can_revoke: boolean;
}

export interface ConsentAgreementItem {
  key: string;
  label: string;
}

const cq = (p: string, query?: SuiteQuery) => `/v2-ext/consent${p}${qs(query ?? {})}`;
// 写操作走这里，原因同 fqWrite：qs() 只拼查询串，不能承载 method / body。
const cqWrite = <T>(p: string, init: RequestInit) => apiFetch<T>(`/v2-ext/consent${p}`, init);

export const consentApi = {
  /** 授权列表 */
  records: (query: SuiteQuery = {}) =>
    apiFetch<{ items: ConsentRecord[]; scope_labels: Record<string, string>; status_labels: Record<string, string> }>(
      cq('/records', query),
    ),
  /** 单条详情（含事件流水） */
  record: (id: string) => apiFetch<ConsentRecord & { events: ConsentEvent[] }>(cq(`/records/${id}`)),
  /** 总览 */
  overview: (query: SuiteQuery = {}) => apiFetch<ConsentOverview>(cq('/overview', query)),
  /** 批量核验队列 */
  queue: (query: SuiteQuery = {}) => apiFetch<{ items: ConsentQueueItem[] }>(cq('/queue', query)),
  /** 登记授权（生成家长链接） */
  create: (body: SuiteRow) =>
    cqWrite<{ id: string; access_token: string; sign_url: string; status: string; scope: string }>(
      '/records',
      { method: 'POST', body: JSON.stringify(body) },
    ),
  /** 核验通过 */
  verify: (id: string, body: SuiteRow = {}) =>
    cqWrite<ConsentRecord>(`/records/${id}/verify`, { method: 'PATCH', body: JSON.stringify(body) }),
  /** 驳回 */
  reject: (id: string, body: SuiteRow) =>
    cqWrite<ConsentRecord>(`/records/${id}/reject`, { method: 'PATCH', body: JSON.stringify(body) }),
  /** 批量核验 */
  batchVerify: (body: SuiteRow) =>
    cqWrite<{ total: number; succeeded: number; skipped: Array<{ id: string; reason: string }> }>(
      '/batch-verify',
      { method: 'POST', body: JSON.stringify(body) },
    ),
  /** 管理员代为撤回 */
  revoke: (id: string, body: SuiteRow = {}) =>
    cqWrite<{ ok: boolean; status: string; hidden_public_items: number }>(
      `/records/${id}/revoke`,
      { method: 'PATCH', body: JSON.stringify(body) },
    ),
  /** 手动触发到期扫描 */
  scanExpiry: () =>
    cqWrite<{ reminded: number; expired: number; hidden: number }>('/scan-expiry', {
      method: 'POST',
    }),
  /** 家长端：查看授权 */
  publicView: (token: string) => apiFetch<ConsentPublicView>(cq(`/public/${token}`)),
  /** 授权条款清单 */
  agreement: () => apiFetch<{ items: ConsentAgreementItem[] }>(cq('/agreement')),
  /** 家长端：电子签署 */
  sign: (token: string, body: SuiteRow) =>
    cqWrite<{ ok: boolean; status: string }>(`/public/${token}/sign`, {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  /** 家长端：撤回授权 */
  revokeByToken: (token: string, body: SuiteRow = {}) =>
    cqWrite<{ ok: boolean; status: string; hidden_public_items: number }>(
      `/public/${token}/revoke`,
      { method: 'POST', body: JSON.stringify(body) },
    ),
};

/** V2.4 · 课题全周期 + 跨班组队 + 结题答辩包（灵感 6） */
export interface ProposalField {
  key: string;
  label: string;
  type?: 'text' | 'textarea' | 'number';
  required?: boolean;
  placeholder?: string;
  guide?: string;
  min_len?: number;
  max_len?: number;
}

export interface ProposalTemplate {
  id: string;
  name: string;
  subject: string;
  stage: string | null;
  summary: string | null;
  fields: ProposalField[];
  is_default: boolean;
  sort_no: number;
  created_at?: string;
}

export interface Proposal {
  id: string;
  student_id: string;
  student_name: string;
  student_class: string | null;
  template_id: string | null;
  template_name: string | null;
  project_id: string | null;
  title: string;
  subject: string | null;
  answers: Record<string, string>;
  status: string;
  advisor_id: string | null;
  advisor_name: string | null;
  advisor_requested_at: string | null;
  advisor_decided_at: string | null;
  advisor_note: string | null;
  submitted_at: string | null;
  reviewed_at: string | null;
  review_note: string | null;
  created_at: string;
}

export interface AdvisorProfile {
  id: string;
  teacher_id: string;
  teacher_name: string;
  teacher_group: string | null;
  subject: string;
  directions: string | null;
  capacity: number;
  current_load: number;
  active: boolean;
  note: string | null;
}

export interface AdvisorSuggestion {
  teacher_id: string;
  teacher_name: string;
  teacher_group: string | null;
  subject: string;
  directions: string | null;
  capacity: number;
  current_load: number;
  matched: string[];
  score: number;
  has_slot: boolean;
}

export interface TeamMember {
  id: string;
  student_id: string;
  student_name: string;
  class_name: string | null;
  role_in_team: string;
  status: string;
  applied_at: string;
  decided_at: string | null;
  note: string | null;
}

export interface Team {
  id: string;
  name: string;
  owner_id: string;
  owner_name: string;
  owner_class: string | null;
  project_id: string | null;
  status: string;
  purpose: string | null;
  cross_class: boolean | null;
  class_names: string | null;
  approved_at: string | null;
  review_note: string | null;
  created_at: string;
  member_count: number;
  members: TeamMember[];
}

export interface DefenseSummary {
  record_count: number;
  failure_count: number;
  resolved_failure_count: number;
  stage_passed: number;
  stage_total: number;
  assessment_count: number;
  attachment_count: number;
}

export interface DefensePackage {
  id: string;
  project_id: string;
  student_id: string;
  student_name?: string;
  title: string;
  version_no: number;
  generated_at: string;
  summary?: DefenseSummary | null;
  content?: Record<string, unknown>;
}

const pl = (p: string, query?: SuiteQuery) => `/v2-ext/project-lifecycle${p}${qs(query ?? {})}`;
const plWrite = <T>(p: string, init: RequestInit) =>
  apiFetch<T>(`/v2-ext/project-lifecycle${p}`, init);

export const lifecycleApi = {
  // ---- 申报书模板 ----
  templates: (query: SuiteQuery = {}) =>
    apiFetch<{ items: ProposalTemplate[] }>(pl('/templates', query)),
  createTemplate: (body: SuiteRow) =>
    plWrite<{ id: string; ok: boolean }>('/templates', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  updateTemplate: (id: string, body: SuiteRow) =>
    plWrite<{ id: string; ok: boolean }>(`/templates/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(body),
    }),
  removeTemplate: (id: string) =>
    plWrite<{ ok: boolean; id: string }>(`/templates/${id}`, { method: 'DELETE' }),

  // ---- 申报书 ----
  proposals: (query: SuiteQuery = {}) =>
    apiFetch<{ items: Proposal[] }>(pl('/proposals', query)),
  createProposal: (body: SuiteRow) =>
    plWrite<{ id: string; status: string }>('/proposals', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  updateProposal: (id: string, body: SuiteRow) =>
    plWrite<{ ok: boolean }>(`/proposals/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(body),
    }),
  submitProposal: (id: string) =>
    plWrite<{ ok: boolean; status: string }>(`/proposals/${id}/submit`, { method: 'POST' }),
  withdrawProposal: (id: string) =>
    plWrite<{ ok: boolean }>(`/proposals/${id}/withdraw`, { method: 'POST' }),
  reviewProposal: (id: string, body: SuiteRow) =>
    plWrite<{ ok: boolean; status: string; project_id?: string }>(`/proposals/${id}/review`, {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  // ---- 导师 ----
  advisors: () => apiFetch<{ items: AdvisorProfile[] }>(pl('/advisors')),
  createAdvisor: (body: SuiteRow) =>
    plWrite<{ id: string; ok: boolean }>('/advisors', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  updateAdvisor: (id: string, body: SuiteRow) =>
    plWrite<{ id: string; ok: boolean }>(`/advisors/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(body),
    }),
  recommendAdvisors: (body: SuiteRow) =>
    plWrite<{ items: AdvisorSuggestion[] }>('/advisors/recommend', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  requestAdvisor: (proposalId: string, body: SuiteRow) =>
    plWrite<{ ok: boolean; advisor_id: string }>(`/proposals/${proposalId}/advisor-request`, {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  decideAdvisor: (proposalId: string, body: SuiteRow) =>
    plWrite<{ ok: boolean; accepted: boolean }>(`/proposals/${proposalId}/advisor-decide`, {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  // ---- 组队 ----
  teams: (query: SuiteQuery = {}) => apiFetch<{ items: Team[] }>(pl('/teams', query)),
  createTeam: (body: SuiteRow) =>
    plWrite<{ id: string; status: string }>('/teams', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  joinTeam: (teamId: string, body: SuiteRow) =>
    plWrite<{ ok: boolean; status: string }>(`/teams/${teamId}/join`, {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  decideMember: (teamId: string, memberId: string, body: SuiteRow) =>
    plWrite<{ ok: boolean; accepted: boolean }>(`/teams/${teamId}/members/${memberId}/decide`, {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  reviewTeam: (teamId: string, body: SuiteRow) =>
    plWrite<{
      ok: boolean;
      status: string;
      project_id?: string;
      cross_class?: boolean;
      class_names?: string;
    }>(`/teams/${teamId}/review`, { method: 'POST', body: JSON.stringify(body) }),
  dissolveTeam: (teamId: string) =>
    plWrite<{ ok: boolean }>(`/teams/${teamId}/dissolve`, { method: 'POST' }),

  // ---- 答辩包 ----
  defenses: (query: SuiteQuery = {}) => apiFetch<{ items: DefensePackage[] }>(pl('/defenses', query)),
  defense: (id: string) => apiFetch<DefensePackage>(pl(`/defenses/${id}`)),
  generateDefense: (projectId: string) =>
    plWrite<{ id: string; version_no: number; summary: DefenseSummary }>(
      `/projects/${projectId}/defense`,
      { method: 'POST' },
    ),
};

/** V2.4 · 家长端反馈回传（灵感 7） */
export interface DigestScope {
  scope: string;
  label: string;
  note: string;
  visible: boolean;
  remark: string | null;
  updated_at: string | null;
}

export interface ParentFeedbackItem {
  id: string;
  student_id: string;
  student_name: string;
  kind: string;
  kind_label: string;
  content: string;
  read_at: string | null;
  created_at: string;
}

export interface DigestSubscription {
  id: string;
  student_id: string;
  student_name: string;
  school_year: string;
  term: string;
  channel: string;
  enabled: boolean;
  expires_at: string | null;
  expired: boolean;
  disabled_reason: string | null;
  last_viewed_at: string | null;
  created_at: string;
}

export interface ParentFeedbackOverview {
  student_id: string;
  school_year: string;
  links: Array<{
    id: string;
    token: string;
    enabled: boolean;
    expired: boolean;
    expires_at: string | null;
    last_viewed_at: string | null;
  }>;
  unread_feedback: number;
  total_feedback: number;
  hidden_scopes: string[];
  scopes: Array<{ key: string; label: string; note: string }>;
}

const pf = (p: string, query?: SuiteQuery) => `/v2-ext/parent-feedback${p}${qs(query ?? {})}`;
const pfWrite = <T>(p: string, init: RequestInit) =>
  apiFetch<T>(`/v2-ext/parent-feedback${p}`, init);

export const parentFeedbackApi = {
  // ---- 家长链接 ----
  subscriptions: (query: SuiteQuery = {}) =>
    apiFetch<{ items: DigestSubscription[] }>(pf('/subscriptions', query)),
  updateSubscription: (id: string, body: SuiteRow) =>
    pfWrite<{ ok: boolean }>(`/subscriptions/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(body),
    }),

  // ---- 可见性 ----
  // 注意：这是 GET 查询，参数必须走查询串。
  // 用 GET + body 的话，浏览器/fetch 大多会直接丢弃请求体，
  // 后端拿到的是空对象，前端表现为「面板一直转圈 / 500」。
  visibility: (query: SuiteQuery = {}) =>
    apiFetch<{ student_id: string; items: DigestScope[] }>(pf('/visibility', query)),
  setVisibility: (body: SuiteRow) =>
    pfWrite<{ ok: boolean; scope: string; visible: boolean }>('/visibility', {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  // ---- 回执 ----
  feedback: (query: SuiteQuery = {}) =>
    apiFetch<{ items: ParentFeedbackItem[] }>(pf('/feedback', query)),
  markRead: (id: string) =>
    pfWrite<{ ok: boolean }>(`/feedback/${id}/read`, { method: 'POST' }),
  removeFeedback: (id: string) =>
    pfWrite<{ ok: boolean }>(`/feedback/${id}`, { method: 'DELETE' }),

  // ---- 概览 ----
  overview: (body: SuiteRow) =>
    pfWrite<ParentFeedbackOverview>('/overview', {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  // ---- 家长端（免账号） ----
  digest: (token: string) => apiFetch<SuiteRow>(pf(`/public/${token}`)),
  submitFeedback: (token: string, body: SuiteRow) =>
    pfWrite<{ ok: boolean; id: string }>(`/public/${token}/feedback`, {
      method: 'POST',
      body: JSON.stringify(body),
    }),
};

// ============================================================
// V2.4 #8 · 实验室实时占用平面图
// ============================================================

export type OccupancyState =
  | 'busy' | 'upcoming' | 'pending' | 'idle' | 'closed' | 'maintenance';

export type OccupancyStateMeta = {
  key: OccupancyState;
  label: string;
  tone: string;
  note: string;
  count: number;
};

export type FloorCell = {
  id: string | null;
  lab_id: string;
  lab_name: string;
  room_code: string;
  x: number;
  y: number;
  w: number;
  h: number;
  label: string;
  open_status: string;
  capacity: number | null;
  state: OccupancyState;
  /** 状态来源：临时标记 / 场地开放状态 / 预约派生 */
  state_source: 'override' | 'lab' | 'booking';
  occupancy: number;
  current_user: string | null;
  next_user: string | null;
  next_at: string | null;
  current_ends_at: string | null;
  periods: string[];
  manual_state: string | null;
  status_note: string | null;
  status_valid_from: string | null;
  status_valid_until: string | null;
  status_set_by: string | null;
};

/** 管理员在平面图点击格子能直接设置的四种状态。 */
export type SettableLabState = 'open' | 'closed' | 'maintenance' | 'upcoming';

export type LabStatusOverride = {
  id: string;
  state: string;
  note: string | null;
  valid_from: string;
  valid_until: string | null;
  set_by_name?: string | null;
};

export type LabStatusInfo = {
  lab_id: string;
  name: string;
  room_code: string;
  open_status: string;
  override: LabStatusOverride | null;
};

export type LabStatusResult = {
  ok: boolean;
  lab_id: string;
  state: string;
  mode: 'permanent' | 'temporary';
  open_status?: string | null;
  valid_until?: string;
  message: string;
  override: LabStatusOverride | null;
};

export type FloorPlan = {
  id: string | null;
  building: string;
  title: string;
  cols: number;
  note: string | null;
  auto_layout: boolean;
  cells: FloorCell[];
};

export type FloorPlanOverview = {
  date: string;
  states: OccupancyStateMeta[];
  summary: {
    total_labs: number;
    busy: number;
    idle: number;
    pending: number;
    plans: number;
    saved_plans: number;
  };
  items: FloorPlan[];
};

const lfp = (p: string, query?: SuiteQuery) => `/v2-ext/lab-floor-plan${p}${qs(query ?? {})}`;
const lfpWrite = <T>(p: string, init: RequestInit) =>
  apiFetch<T>(`/v2-ext/lab-floor-plan${p}`, init);

export const labFloorPlanApi = {
  plans: (query: SuiteQuery = {}) =>
    apiFetch<FloorPlanOverview>(lfp('/plans', query)),
  savePlan: (body: SuiteRow) =>
    lfpWrite<{ ok: boolean; id: string }>('/plans', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  removePlan: (id: string) =>
    lfpWrite<{ ok: boolean }>(`/plans/${id}`, { method: 'DELETE' }),
  snapshot: () =>
    lfpWrite<{ ok: boolean; saved: number }>('/snapshot', { method: 'POST' }),
  history: (query: SuiteQuery = {}) =>
    apiFetch<{ items: SuiteRow[] }>(lfp('/history', query)),
  /** 回显某间实验室的场地开放状态与临时标记（管理员）。 */
  getLabStatus: (labId: string) =>
    apiFetch<LabStatusInfo>(lfp(`/labs/${labId}/status`)),
  /** 在平面图上直接设置状态；upcoming 是带生效期的临时预留，其余是长期场地状态。 */
  setLabStatus: (labId: string, body: { state: SettableLabState; note?: string; valid_until?: string }) =>
    lfpWrite<LabStatusResult>(`/labs/${labId}/status`, {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  /** 清除临时标记，回到场地开放状态 + 预约派生。 */
  clearLabStatus: (labId: string) =>
    lfpWrite<{ ok: boolean; lab_id: string; cleared: number }>(`/labs/${labId}/status`, {
      method: 'DELETE',
    }),
};
