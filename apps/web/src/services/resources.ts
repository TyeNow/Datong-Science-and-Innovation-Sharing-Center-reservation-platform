import { apiFetch } from '../lib/http';
import { asPage, qs } from '../lib/paginate';
import type {
  ActivityCounts,
  AiChatMessage,
  AiConfig,
  AiProvider,
  AiStatus,
  SystemSettingsOverview,
  BatchResult,
  BatchReviewResult,
  Course,
  CreateCourseRequest,
  CreateExperimentRequestBody,
  CreateReservationRequest,
  CreateShowcaseRequest,
  Enrollment,
  ExperimentRequest,
  CreateFeedbackBody,
  FeedbackCategoryPreset,
  FeedbackItem,
  FeedbackStats,
  FeedbackStatusPreset,
  HazardPreset,
  HazardTemplate,
  Holiday,
  JobSummary,
  Lab,
  LabRequest,
  MigrationBatch,
  NotificationItem,
  PageQuery,
  Paginated,
  Period,
  PublicOverview,
  RegistrationItem,
  RejectReasonType,
  Role,
  Reservation,
  ReservationDetail,
  ReservationPage,
  RosterItem,
  Showcase,
  ShowcaseBlock,
  UnreadCount,
  UserAccount,
  UserPermissionAction,
} from '../types/api';

export const labsApi = {
  list: async (q: PageQuery & Record<string, string | number | undefined> = {}) =>
    asPage<Lab>(await apiFetch(`/labs${qs(q)}`)),
  create: (body: LabRequest) =>
    apiFetch<Lab>('/labs', { method: 'POST', body: JSON.stringify(body) }),
  patch: (id: string, body: Partial<LabRequest>) =>
    apiFetch<Lab>(`/labs/${id}`, { method: 'PATCH', body: JSON.stringify(body) }),
  batch: (ids: string[], action: 'open' | 'close' | 'maintenance' | 'verify' | 'delete') =>
    apiFetch<BatchResult>('/labs/batch', {
      method: 'POST',
      body: JSON.stringify({ ids, action }),
    }),
  remove: (id: string) => apiFetch(`/labs/${id}`, { method: 'DELETE' }),
  setImages: (id: string, images: string[]) =>
    apiFetch<Lab>(`/labs/${id}/images`, { method: 'PATCH', body: JSON.stringify({ images }) }),
  /** 平台统一维护的安全隐患预设与快捷组合 */
  hazardPresets: () =>
    apiFetch<{ items: HazardPreset[]; templates: HazardTemplate[] }>('/labs/hazard-presets'),
  /** 保存某间实验室勾选的安全隐患 */
  setHazards: (id: string, hazards: string[]) =>
    apiFetch<Lab>(`/labs/${id}/hazards`, { method: 'PATCH', body: JSON.stringify({ hazards }) }),
};

export const periodsApi = {
  list: async () => {
    const data = await apiFetch<Period[] | Paginated<Period>>('/periods');
    return Array.isArray(data) ? data : asPage<Period>(data).items;
  },
  create: (body: { name: string; sort_no?: number; starts_local: string; ends_local: string }) =>
    apiFetch<Period>('/periods', { method: 'POST', body: JSON.stringify(body) }),
  patch: (id: string, body: Partial<{ name: string; sort_no: number; starts_local: string; ends_local: string }>) =>
    apiFetch<Period>(`/periods/${id}`, { method: 'PATCH', body: JSON.stringify(body) }),
  remove: (id: string) => apiFetch(`/periods/${id}`, { method: 'DELETE' }),
  batchDelete: (ids: string[]) =>
    apiFetch<BatchResult>('/periods/batch', {
      method: 'POST',
      body: JSON.stringify({ ids }),
    }),
};

export type SlaSkippedHoliday = { date: string; name: string };

/** SLA 截止日预览：让「跳过周末与假期」这件事在后台看得见。 */
export type SlaPreview = {
  timezone: string;
  from: string;
  workdays: number;
  due_date: string;
  due_at: string;
  skipped_weekends: number;
  skipped_holidays: SlaSkippedHoliday[];
  skipped: Array<{ date: string; reason: 'weekend' | 'holiday' }>;
  holiday_count: number;
};

export type SlaResyncResult = { scanned: number; updated: number; restored: number };

export type HolidayBulkResult = {
  total: number;
  created: number;
  duplicates: number;
  invalid: string[];
  sla: SlaResyncResult;
};

export const holidaysApi = {
  list: async (year?: number) =>
    asPage<Holiday>(await apiFetch(`/holidays${qs({ year, page: 1, limit: 100 })}`)),
  create: (body: { date: string; name: string }) =>
    apiFetch<Holiday & { sla?: SlaResyncResult }>('/holidays', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  patch: (id: string, body: { date: string; name: string }) =>
    apiFetch<Holiday & { sla?: SlaResyncResult }>(`/holidays/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(body),
    }),
  remove: (id: string) =>
    apiFetch<{ ok: boolean; sla?: SlaResyncResult }>(`/holidays/${id}`, { method: 'DELETE' }),
  bulk: (lines: string[]) =>
    apiFetch<HolidayBulkResult>('/holidays/bulk', {
      method: 'POST',
      body: JSON.stringify({ lines }),
    }),
  slaPreview: (from?: string) =>
    apiFetch<SlaPreview>(`/holidays/sla-preview${qs({ from })}`),
  resyncSla: () =>
    apiFetch<SlaResyncResult>('/holidays/resync-sla', { method: 'POST' }),
};

export const reservationsApi = {
  list: async (q: PageQuery & Record<string, string | number | undefined> = {}): Promise<ReservationPage> => {
    const data = await apiFetch<ReservationPage>(`/reservations${qs(q)}`);
    return { ...asPage<Reservation>(data), counts: data.counts ?? {} };
  },
  detail: (id: string) => apiFetch<ReservationDetail>(`/reservations/${id}/detail`),
  create: (body: CreateReservationRequest) =>
    apiFetch<Reservation>('/reservations', { method: 'POST', body: JSON.stringify(body) }),
  approve: (id: string) =>
    apiFetch<Reservation>(`/reservations/${id}/approve`, { method: 'POST' }),
  /** reason_code 用六档 code（safety / time_conflict / ...），与后端归一化口径一致 */
  reject: (id: string, body: { reason_code: RejectReasonType; reason_detail?: string }) =>
    apiFetch<Reservation>(`/reservations/${id}/reject`, {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  cancel: (id: string, reason: string) =>
    apiFetch<Reservation>(`/reservations/${id}/cancel`, {
      method: 'POST',
      body: JSON.stringify({ reason }),
    }),
  complete: (id: string) =>
    apiFetch<Reservation>(`/reservations/${id}/complete`, { method: 'POST' }),
  reopen: (id: string) =>
    apiFetch<Reservation>(`/reservations/${id}/reopen`, { method: 'POST' }),
  /** 真删除预约记录（软删，写审计），与 cancel 取消是两件事 */
  purge: (id: string) =>
    apiFetch<{ ok: boolean }>(`/reservations/${id}/record`, { method: 'DELETE' }),
  updateRemark: (id: string, body: { remark?: string; admin_note?: string }) =>
    apiFetch<Reservation>(`/reservations/${id}/remark`, {
      method: 'PATCH',
      body: JSON.stringify(body),
    }),
  batchReview: (body: {
    ids: string[];
    action: 'approve' | 'reject' | 'cancel' | 'complete' | 'delete';
    reason?: RejectReasonType;
    reason_detail?: string;
    cancel_reason?: string;
  }) =>
    apiFetch<BatchReviewResult>('/reservations/batch-review', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  exportCsv: async (q: Record<string, string | number | undefined> = {}) => {
    const res = await apiFetch<Response>(`/reservations/export${qs(q)}`, { raw: true });
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `预约台账_${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    // 立刻 revoke 会让 Chromium 在下载真正开始前回收 blob，偶发下载 0 字节。
    // 延迟释放，既不泄漏内存也不断流。
    window.setTimeout(() => URL.revokeObjectURL(url), 30_000);
  },
  // ---- 候补/排队（V2.9.5）----
  waitlist: {
    list: (q: Record<string, string | number | undefined> = {}) =>
      apiFetch<{ items: WaitlistRow[]; total: number }>(`/reservations/waitlist${qs(q)}`),
    join: (body: {
      lab_id: string; date: string; period_ids: string[];
      client_token: string; remark?: string;
    }) =>
      apiFetch<WaitlistRow>('/reservations/waitlist', { method: 'POST', body: JSON.stringify(body) }),
    cancel: (id: string) =>
      apiFetch<WaitlistRow>(`/reservations/waitlist/${id}/cancel`, { method: 'POST' }),
  },
};

export interface WaitlistRow {
  id: string;
  lab_id: string;
  user_id: string;
  date: string;
  period_ids: string[];
  status: 'waiting' | 'promoted' | 'cancelled';
  remark: string | null;
  created_at: string;
  promoted_reservation_id: string | null;
}

export const requestsApi = {
  list: async (q: PageQuery & Record<string, string | number | boolean | undefined> = {}) =>
    asPage<ExperimentRequest>(await apiFetch(`/experiment-requests${qs(q)}`)),
  create: (body: CreateExperimentRequestBody) =>
    apiFetch<ExperimentRequest>('/experiment-requests', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  approve: (id: string) =>
    apiFetch<ExperimentRequest>(`/experiment-requests/${id}/approve`, { method: 'POST' }),
  reject: (id: string, reason_code: RejectReasonType, reason_detail?: string) =>
    apiFetch<ExperimentRequest>(`/experiment-requests/${id}/reject`, {
      method: 'POST',
      body: JSON.stringify({ reason_code, reason_detail: reason_detail || undefined }),
    }),
  withdraw: (id: string) =>
    apiFetch<ExperimentRequest>(`/experiment-requests/${id}/withdraw`, { method: 'POST' }),
};

export const coursesApi = {
  list: async (q: PageQuery & Record<string, string | number | undefined> = {}) =>
    asPage<Course>(await apiFetch(`/courses${qs(q)}`)),
  create: (body: CreateCourseRequest) =>
    apiFetch<Course>('/courses', { method: 'POST', body: JSON.stringify(body) }),
  publish: (id: string, client_token: string) =>
    apiFetch<Course>(`/courses/${id}/publish`, {
      method: 'POST',
      body: JSON.stringify({ client_token }),
    }),
  enroll: (id: string, client_token: string) =>
    apiFetch<Enrollment>(`/courses/${id}/enrollments`, {
      method: 'POST',
      body: JSON.stringify({ client_token }),
    }),
  enrollments: async (id: string) =>
    asPage<Enrollment>(await apiFetch(`/courses/${id}/enrollments${qs({ page: 1, limit: 100 })}`)),
  cancelEnrollment: (courseId: string, enrollmentId: string) =>
    apiFetch(`/courses/${courseId}/enrollments/${enrollmentId}`, { method: 'DELETE' }),
  batchDelete: (ids: string[]) =>
    apiFetch<BatchResult>('/courses/batch', {
      method: 'POST',
      body: JSON.stringify({ ids, action: 'delete' }),
    }),
  remove: (id: string) => apiFetch(`/courses/${id}`, { method: 'DELETE' }),
};

export const showcasesApi = {
  list: async (q: PageQuery & Record<string, string | number | undefined> = {}) =>
    asPage<Showcase>(await apiFetch(`/showcases${qs(q)}`)),
  /** 后台管理列表：含草稿/待审/下架，仅管理员可用 */
  listAll: async (q: PageQuery & Record<string, string | number | undefined> = {}) =>
    asPage<Showcase>(await apiFetch(`/showcases/admin${qs(q)}`)),
  /** V2.6.4 · 待公开审核列表：教师只返回本班学生的，管理员返回全部 */
  reviewList: async (q: PageQuery & Record<string, string | number | undefined> = {}) =>
    asPage<Showcase>(await apiFetch(`/showcases/review${qs(q)}`)),
  /** V2.6.4 · 学生成果列表：教师看本班学生全部成果，管理员看全部 */
  studentList: async (q: PageQuery & Record<string, string | number | undefined> = {}) =>
    asPage<Showcase>(await apiFetch(`/showcases/students${qs(q)}`)),
  /** V2.6.4 · 审核公开申请：通过（可指定可见性档位）或驳回（必须写原因） */
  reviewPublic: (
    id: string,
    body: { action: 'approve' | 'reject'; note?: string; visibility?: string },
  ) =>
    apiFetch<Showcase>(`/showcases/${id}/review-public`, {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  create: (body: CreateShowcaseRequest) =>
    apiFetch<Showcase>('/showcases', { method: 'POST', body: JSON.stringify(body) }),
  get: (id: string) => apiFetch<Showcase>(`/showcases/${id}`),
  /**
   * 按登录角色可见范围读取成果详情：学生本人 / 教师本班学生 / 管理员全部。
   * 越权一律 404（不泄露存在性），前端按「不存在或无权查看」展示。
   */
  forMe: (id: string) => apiFetch<Showcase>(`/showcases/${id}/for-me`),
  update: (
    id: string,
    body: Partial<{
      title: string;
      summary: string;
      content: string;
      body_html: string;
      blocks: ShowcaseBlock[];
      cover_storage_key: string;
      visibility: string;
      contains_minors: boolean;
      consent_status: string;
    }>,
  ) => apiFetch<Showcase>(`/showcases/${id}`, { method: 'PATCH', body: JSON.stringify(body) }),
  publish: (id: string) => apiFetch(`/showcases/${id}/publish`, { method: 'POST' }),
  unpublish: (id: string) => apiFetch(`/showcases/${id}/unpublish`, { method: 'POST' }),
  batch: (ids: string[], action: 'publish' | 'unpublish' | 'delete') =>
    apiFetch<BatchResult>('/showcases/batch', {
      method: 'POST',
      body: JSON.stringify({ ids, action }),
    }),
  remove: (id: string) => apiFetch(`/showcases/${id}`, { method: 'DELETE' }),
};

/**
 * 学生自助发布成果 + 申请公开（V2.6.4）。
 * 走独立前缀 /student-showcases，与管理员后台资源分开，避免权限口径混淆。
 */
export const studentShowcasesApi = {
  /** 我发布的成果（含未生效数据与公开申请的审核状态） */
  mine: async (q: PageQuery & Record<string, string | number | undefined> = {}) =>
    asPage<Showcase>(await apiFetch(`/student-showcases${qs(q)}`)),
  /** @deprecated V2.6.8 起学生不再自助发布成果，成果由教师 / 管理员在后台创建。 */
  publish: (body: CreateShowcaseRequest) =>
    apiFetch<Showcase>('/student-showcases', { method: 'POST', body: JSON.stringify(body) }),
  /** 申请公开：进入待审核，等本班教师或管理员处理 */
  requestPublic: (id: string, note?: string) =>
    apiFetch<Showcase>(`/student-showcases/${id}/request-public`, {
      method: 'POST',
      body: JSON.stringify({ note }),
    }),
  /** 撤回申请：仅「待审核」状态可撤 */
  cancelPublicRequest: (id: string) =>
    apiFetch<Showcase>(`/student-showcases/${id}/request-public`, { method: 'DELETE' }),
  detail: (id: string) => apiFetch<Showcase>(`/student-showcases/${id}`),
};

export const notificationsApi = {
  list: async (params?: { unread_only?: boolean; include_resolved?: boolean }) => {
    const q = new URLSearchParams({ page: '1', limit: '20' });
    if (params?.unread_only) q.set('unread_only', '1');
    if (params?.include_resolved) q.set('include_resolved', '1');
    return asPage<NotificationItem>(await apiFetch(`/notifications?${q.toString()}`));
  },
  unread: () => apiFetch<UnreadCount>('/notifications/unread-count'),
  read: (id: string) => apiFetch(`/notifications/${id}/read`, { method: 'POST' }),
  readAll: () => apiFetch('/notifications/read-all', { method: 'POST' }),
};

/** 意见反馈：教师 / 学生提交并查看自己的，管理员接收全部并回复、流转状态。 */
export const feedbackApi = {
  categories: () =>
    apiFetch<{ items: FeedbackCategoryPreset[]; statuses: FeedbackStatusPreset[] }>(
      '/feedback/categories',
    ),
  create: (body: CreateFeedbackBody) =>
    apiFetch<FeedbackItem>('/feedback', { method: 'POST', body: JSON.stringify(body) }),
  mine: async (q: PageQuery & Record<string, string | number | undefined> = {}) =>
    asPage<FeedbackItem>(await apiFetch(`/feedback/mine${qs(q)}`)),
  list: async (q: PageQuery & Record<string, string | number | undefined> = {}) =>
    asPage<FeedbackItem>(await apiFetch(`/feedback${qs(q)}`)),
  stats: () => apiFetch<FeedbackStats>('/feedback/stats'),
  get: (id: string) => apiFetch<FeedbackItem>(`/feedback/${id}`),
  reply: (id: string, body: { reply: string; status?: string }) =>
    apiFetch<FeedbackItem>(`/feedback/${id}/reply`, {
      method: 'PATCH',
      body: JSON.stringify(body),
    }),
  setStatus: (id: string, status: string) =>
    apiFetch<FeedbackItem>(`/feedback/${id}/status`, {
      method: 'PATCH',
      body: JSON.stringify({ status }),
    }),
};

export const jobsApi = {
  list: async () => {
    const data = await apiFetch<JobSummary[] | { items: JobSummary[] }>('/jobs');
    return Array.isArray(data) ? data : (data.items ?? []);
  },
};

export const statsApi = {
  counts: () => apiFetch<ActivityCounts>('/stats/activity-counts'),
  correct: (body: { from_value: number; to_value: number; reason: string }) =>
    apiFetch('/stats/activity-counts/corrections', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
};

export const migrationsApi = {
  list: async () => {
    const data = await apiFetch<MigrationBatch[] | { items: MigrationBatch[] }>(
      '/migrations/batches',
    );
    return Array.isArray(data) ? data : (data.items ?? []);
  },
  get: (id: string) => apiFetch<MigrationBatch>(`/migrations/batches/${id}`),
  create: (body: { kind: string; rows: object[] }) =>
    apiFetch<MigrationBatch>('/migrations/batches', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  review: (id: string) => apiFetch(`/migrations/batches/${id}/review`, { method: 'POST' }),
  commit: (id: string) => apiFetch(`/migrations/batches/${id}/commit`, { method: 'POST' }),
  cutover: (id: string) => apiFetch(`/migrations/batches/${id}/cutover`, { method: 'POST' }),
};

export const usersApi = {
  list: async (q: PageQuery & Record<string, string | number | undefined> = {}) =>
    asPage<UserAccount>(await apiFetch(`/users${qs(q)}`)),
  patch: (
    id: string,
    body: Partial<{
      name: string;
      role: Role;
      status: 'active' | 'disabled';
      reset_password: string;
      force_revoke: boolean;
      phone: string;
      /** V2.6.4 · 学生所在班级；空串表示解除归属 */
      class_id: string;
    }>,
  ) => apiFetch<UserAccount>(`/users/${id}`, { method: 'PATCH', body: JSON.stringify(body) }),
  remove: (id: string) => apiFetch(`/users/${id}`, { method: 'DELETE' }),
  batchPermissions: (ids: string[], action: UserPermissionAction, role?: Role) =>
    apiFetch<BatchResult>('/users/batch', {
      method: 'POST',
      body: JSON.stringify({ ids, action, ...(role ? { role } : {}) }),
    }),
  import: (rows: { principal: string; name: string; role: string }[]) =>
    apiFetch('/users/import', { method: 'POST', body: JSON.stringify({ rows }) }),
  /** 教师/管理员按学号或姓名搜学生；关键词为空时返回一份默认名单 */
  searchStudents: (q: string) =>
    apiFetch<{ id: string; principal: string; name: string; class_name: string | null }[]>(
      `/users/students/search${qs({ q })}`,
    ),
  registrations: async (q: { status?: string; role?: string; page?: number; limit?: number } = {}) =>
    asPage<RegistrationItem>(await apiFetch(`/users/registrations${qs(q)}`)),
  approveRegistration: (id: string) =>
    apiFetch<RegistrationItem>(`/users/registrations/${id}/approve`, { method: 'POST' }),
  rejectRegistration: (id: string, reason: string) =>
    apiFetch<RegistrationItem>(`/users/registrations/${id}/reject`, {
      method: 'POST',
      body: JSON.stringify({ reason }),
    }),
  batchReview: (ids: string[], action: 'approve' | 'reject' | 'delete', reason?: string) =>
    apiFetch<BatchResult>('/users/registrations/batch', {
      method: 'POST',
      body: JSON.stringify({ ids, action, reason }),
    }),
  /** V2.6.9 · 昵称审核 */
  nicknameRequests: (status = 'pending') =>
    apiFetch<{ items: import('../types/api').NicknameRequest[] }>(`/users/nickname-requests?status=${status}`),
  approveNickname: (id: string) =>
    apiFetch<{ ok: boolean; message: string }>(`/users/nickname-requests/${id}/approve`, {
      method: 'POST',
    }),
  rejectNickname: (id: string, reason: string) =>
    apiFetch<{ ok: boolean; message: string }>(`/users/nickname-requests/${id}/reject`, {
      method: 'POST',
      body: JSON.stringify({ reason }),
    }),
};

/** 学生免审核白名单：命中名单的学生注册后直接开通。 */
export const rosterApi = {
  list: async (q: PageQuery & Record<string, string | number | undefined> = {}) =>
    asPage<RosterItem>(await apiFetch(`/rosters${qs(q)}`)),
  import: (
    rows: Array<{ class_name: string; name: string; grade?: string }>,
    mode: 'merge' | 'replace' = 'merge',
  ) =>
    apiFetch<BatchResult>('/rosters/import', {
      method: 'POST',
      body: JSON.stringify({ rows, mode }),
    }),
  batchDelete: (ids: string[]) =>
    apiFetch<BatchResult>('/rosters/batch', {
      method: 'POST',
      body: JSON.stringify({ ids, action: 'delete' }),
    }),
  remove: (id: string) => apiFetch(`/rosters/${id}`, { method: 'DELETE' }),
};

export const publicApi = {
  overview: () => apiFetch<PublicOverview>('/public/overview'),
};

/** AI 助手：公开对话走服务端代理，密钥只在后台配置、永不下发到浏览器。 */
export const aiApi = {
  providers: () => apiFetch<AiProvider[]>('/ai/providers'),
  status: () => apiFetch<AiStatus>('/ai/status'),
  chat: (messages: AiChatMessage[]) =>
    apiFetch<{ content: string; model: string; provider: string }>('/ai/chat', {
      method: 'POST',
      body: JSON.stringify({ messages }),
    }),
  config: () => apiFetch<AiConfig>('/ai/config'),
  saveConfig: (body: {
    provider?: string;
    model?: string;
    base_url?: string;
    api_key?: string;
    clear_api_key?: boolean;
    enabled?: boolean;
    system_prompt?: string;
    welcome?: string;
    quick_asks?: string[];
  }) =>
    apiFetch<AiConfig>('/ai/config', { method: 'PUT', body: JSON.stringify(body) }),
  /** 用已保存或临时填入的 KEY，从模型厂商拉取可用模型列表 */
  models: (payload: { base_url?: string; api_key?: string; provider?: string } = {}) =>
    apiFetch<{ models: string[]; url: string }>('/ai/models', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
};

/**
 * V2.6.4 · 管理员系统设置（维护模式 / 服务重启 / 运行状态）。
 *
 * 重启接口只登记请求，真正执行在宿主守护脚本上 ——
 * 容器里没有 docker 客户端，也不该挂宿主 socket 进来。
 */
export const systemSettingsApi = {
  overview: () => apiFetch<SystemSettingsOverview>('/system-settings'),
  setMaintenance: (body: { enabled: boolean; message?: string }) =>
    apiFetch<SystemSettingsOverview['maintenance']>('/system-settings/maintenance', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  requestRestart: (body: { confirm: string }) =>
    apiFetch<{ nonce: string; requested_at: string; requested_by_name?: string }>(
      '/system-settings/restart',
      { method: 'POST', body: JSON.stringify(body) },
    ),
};

/** 实验室实拍图上传；FormData 由 apiFetch 自动处理，不强设 Content-Type。 */export const uploadsApi = {
  upload: (file: File) => {
    const fd = new FormData();
    fd.append('file', file);
    return apiFetch<{
      storage_key: string;
      url: string;
      detected_type: string;
      size_bytes: number;
    }>('/uploads', { method: 'POST', body: fd });
  },
};

export async function exportExcel(resource: string) {
  const res = await apiFetch<Response>(`/exports/${resource}`, { raw: true });
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${resource}.xlsx`;
  a.click();
  URL.revokeObjectURL(url);
}

/** 成长档案 Excel：按学生导出多工作表档案（与 JSON 版同源）。 */
export async function exportGrowthExcel(studentId: string, schoolYear?: string) {
  const query = schoolYear ? qs({ school_year: schoolYear }) : '';
  const res = await apiFetch<Response>(`/exports/growth/${encodeURIComponent(studentId)}${query}`, { raw: true });
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `成长档案_${studentId}.xlsx`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}
