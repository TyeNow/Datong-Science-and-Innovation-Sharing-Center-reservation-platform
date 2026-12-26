import { apiFetch } from '../lib/http';
import { asPage, qs } from '../lib/paginate';
import type { Paginated } from '../types/api';

export type ActivityVisibility = 'teacher' | 'student' | 'both';
export type ActivityStatus = 'draft' | 'published' | 'off_shelf';

export interface ActivityNotice {
  id: string;
  title: string;
  content: string;
  visibility: ActivityVisibility;
  status: ActivityStatus;
  deadline_at: string | null;
  attachments: string[];
  created_by: string;
  published_at: string | null;
  created_at: string;
  updated_at: string;
  submitted_count: number;
  can_submit: boolean;
  mine?: ActivitySubmission | null;
}

export interface ActivitySubmission {
  id: string;
  work_title: string;
  direction: string;
  description: string;
  contact: string | null;
  attachments: string[];
  created_at: string;
  updated_at: string;
}

export interface SubmissionRecord {
  id: string;
  notice_id: string;
  notice_title: string;
  student_id: string;
  student_name: string;
  student_principal: string;
  class_name: string | null;
  work_title: string;
  direction: string;
  description: string;
  contact: string | null;
  attachments: string[];
  created_at: string;
  updated_at: string;
}

export interface SaveNoticeBody {
  title: string;
  content: string;
  visibility: ActivityVisibility;
  deadline_at?: string | null;
  attachments?: string[];
}

export interface SubmitBody {
  work_title: string;
  direction: string;
  description: string;
  contact?: string;
  attachments?: string[];
}

export const activitiesApi = {
  list: async (q: Record<string, string | number | undefined> = {}): Promise<Paginated<ActivityNotice>> =>
    asPage<ActivityNotice>(await apiFetch(`/activities${qs(q)}`)),
  detail: (id: string) => apiFetch<ActivityNotice>(`/activities/${id}`),

  create: (body: SaveNoticeBody) =>
    apiFetch<ActivityNotice>('/activities', { method: 'POST', body: JSON.stringify(body) }),
  update: (id: string, body: SaveNoticeBody) =>
    apiFetch<ActivityNotice>(`/activities/${id}`, { method: 'PATCH', body: JSON.stringify(body) }),
  changeStatus: (id: string, status: ActivityStatus) =>
    apiFetch<ActivityNotice>(`/activities/${id}/status`, {
      method: 'PATCH',
      body: JSON.stringify({ status }),
    }),
  remove: (id: string) => apiFetch<{ ok: boolean }>(`/activities/${id}`, { method: 'DELETE' }),

  submit: (id: string, body: SubmitBody) =>
    apiFetch<{ id: string; status: string; message: string }>(`/activities/${id}/submissions`, {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  updateSubmission: (id: string, body: SubmitBody) =>
    apiFetch<{ id: string; status: string; message: string }>(`/activities/${id}/submissions`, {
      method: 'PATCH',
      body: JSON.stringify(body),
    }),
  removeSubmission: (id: string) =>
    apiFetch<{ ok: boolean }>(`/activities/${id}/submissions`, { method: 'DELETE' }),

  listSubmissions: async (q: Record<string, string | number | undefined> = {}): Promise<Paginated<SubmissionRecord>> =>
    asPage<SubmissionRecord>(await apiFetch(`/activities/submissions${qs(q)}`)),
  removeSubmissionByAdmin: (id: string) =>
    apiFetch<{ ok: boolean }>(`/activities/submissions/${id}`, { method: 'DELETE' }),
};

/** 管理员下载参赛附件：走带权限校验的后端接口，而非公开的 /api/v1/uploads。 */
export function adminAttachmentUrl(noticeId: string, key: string): string {
  return `/api/v1/activities/submissions/${encodeURIComponent(noticeId)}/file/${encodeURIComponent(key)}`;
}

/** 通知附件（实验员挂的参赛表格）：按通知可见性放行的下载接口，学生可下载填写。 */
export function noticeAttachmentUrl(noticeId: string, key: string): string {
  return `/api/v1/activities/${encodeURIComponent(noticeId)}/file/${encodeURIComponent(key)}`;
}
