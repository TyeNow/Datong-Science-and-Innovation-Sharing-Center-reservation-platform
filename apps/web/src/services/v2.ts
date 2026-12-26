import { apiFetch } from '../lib/http';
import { asPage, qs } from '../lib/paginate';
import type {
  V2Assessment,
  V2Attachment,
  V2Cobuild,
  V2Meta,
  V2Project,
  V2ProjectDetail,
  V2Record,
  V2RecordBody,
  V2RecordDetail,
  V2Report,
  V2Rubric,
  V2Scale,
  V2Share,
  V2Stat,
} from '../types/v2';

type Query = Record<string, string | number | undefined>;

const post = (body: unknown) => ({ method: 'POST', body: JSON.stringify(body) });
const patch = (body: unknown) => ({ method: 'PATCH', body: JSON.stringify(body) });

export const v2Api = {
  meta: () => apiFetch<V2Meta>('/v2/meta'),

  // 课题
  projects: async (q: Query = {}) => asPage<V2Project>(await apiFetch(`/v2/projects${qs(q)}`)),
  createProject: (body: {
    title: string;
    summary?: string;
    class_name?: string;
    school_year?: string;
    advisor_user_id?: string;
    member_ids?: string[];
  }) => apiFetch<{ id: string; title: string; school_year: string }>('/v2/projects', post(body)),
  project: (id: string) => apiFetch<V2ProjectDetail>(`/v2/projects/${id}`),
  updateProject: (id: string, body: { title?: string; summary?: string; status?: string }) =>
    apiFetch(`/v2/projects/${id}`, patch(body)),
  relayProject: (id: string, body: { title?: string; summary?: string } = {}) =>
    apiFetch<{ id: string; title: string }>(`/v2/projects/${id}/relay`, post(body)),

  // 实验档案
  createRecord: (projectId: string, body: V2RecordBody) =>
    apiFetch<V2Record>(`/v2/projects/${projectId}/records`, post(body)),
  record: (id: string) => apiFetch<V2RecordDetail>(`/v2/records/${id}`),
  updateRecord: (id: string, body: V2RecordBody) => apiFetch<V2Record>(`/v2/records/${id}`, patch(body)),
  // V2.6.2：原名 assessments(recordId) 与下面的 createAssessment（POST /v2/assessments）
  // 只差一个词，极易误用。改成 recordAssessments，读写一眼可分。
  recordAssessments: (recordId: string) => apiFetch<V2Assessment[]>(`/v2/records/${recordId}/assessments`),

  // 附件
  upload: (recordId: string, file: File) => {
    const fd = new FormData();
    fd.append('file', file);
    return apiFetch<V2Attachment>(`/v2/records/${recordId}/attachments`, {
      method: 'POST',
      body: fd,
    });
  },
  download: async (attachment: V2Attachment) => {
    const res = await apiFetch<Response>(`/v2/attachments/${attachment.id}/file`, { raw: true });
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = attachment.file_name;
    a.click();
    URL.revokeObjectURL(url);
  },
  deleteAttachment: (id: string) => apiFetch(`/v2/attachments/${id}`, { method: 'DELETE' }),

  // 量规与评分
  rubrics: () => apiFetch<{ items: V2Rubric[]; levels: Record<string, string> }>('/v2/rubrics'),
  publishRubric: (id: string) => apiFetch(`/v2/rubrics/${id}/publish`, { method: 'POST' }),
  createAssessment: (body: {
    record_id: string;
    assessor_role: 'teacher' | 'self' | 'peer';
    round?: 'pre' | 'post' | 'process';
    dimension_scores: Record<string, string>;
    comment?: string;
    school_year?: string;
    rubric_id?: string;
  }) => apiFetch('/v2/assessments', post(body)),

  // 前后测与汇总统计
  scales: (q: Query = {}) => apiFetch<V2Scale[]>(`/v2/scales${qs(q)}`),
  createScale: (body: {
    student_id: string;
    round: 'pre' | 'post';
    instrument: string;
    dimension_scores: Record<string, number>;
    raw_total?: number;
    administered_at?: string;
    note?: string;
    school_year?: string;
  }) => apiFetch('/v2/scales', post(body)),
  stats: (q: Query = {}) => apiFetch<V2Stat[]>(`/v2/stats${qs(q)}`),
  createStat: (body: {
    school_year?: string;
    term: string;
    class_name?: string;
    experiment_count?: number;
    student_participation_count?: number;
    exhibition_count?: number;
  }) => apiFetch('/v2/stats', post(body)),

  // 班级共建
  cobuild: async (q: Query = {}) => asPage<V2Cobuild>(await apiFetch(`/v2/cobuild${qs(q)}`)),
  createCobuild: (body: {
    post_type: string;
    title: string;
    body?: string;
    display_name?: string;
    project_id?: string;
    attachments?: unknown[];
  }) => apiFetch(`/v2/cobuild`, post(body)),
  reviewCobuild: (id: string, action: 'approve' | 'reject') =>
    apiFetch(`/v2/cobuild/${id}/review`, post({ action })),

  // 成长报告与家长分享
  report: (q: Query = {}) => apiFetch<V2Report>(`/v2/report${qs(q)}`),
  createShare: (body: { student_id?: string; school_year?: string; expires_in_days?: number }) =>
    apiFetch<V2Share>('/v2/report/share', post(body)),
  publicReport: (token: string) => apiFetch<V2Report>(`/v2/report/${token}`),

  // 小程序同款随手记（Web 也可用）
  quickRecords: () => apiFetch<V2Record[]>('/v2/quick-records'),
  createQuickRecord: (body: V2RecordBody & { project_id?: string }) =>
    apiFetch<V2Record>('/v2/quick-records', post(body)),
};
