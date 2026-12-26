import { apiFetch } from '../lib/http';

/** V2.2 · 成果删除申请（学生提交，老师/实验员/管理员审核） */
export interface ShowcaseDeletionRequest {
  id: string;
  showcase_id: string;
  showcase_title: string;
  showcase_status: string;
  reason: string | null;
  status: 'pending' | 'approved' | 'rejected';
  review_note: string | null;
  requester_name: string;
  requester_class: string;
  reviewer_name: string;
  created_at: string;
  reviewed_at: string | null;
}

export const showcaseDeletionApi = {
  submit: (showcase_id: string, reason: string) =>
    apiFetch<{ id: string; status: string; message: string }>('/showcase-deletion-requests', {
      method: 'POST',
      body: JSON.stringify({ showcase_id, reason }),
    }),
  list: (query: { status?: string; mine?: string } = {}) => {
    const usp = new URLSearchParams();
    if (query.status) usp.set('status', query.status);
    if (query.mine) usp.set('mine', query.mine);
    const suffix = usp.toString() ? `?${usp.toString()}` : '';
    return apiFetch<{ items: ShowcaseDeletionRequest[]; total: number }>(
      `/showcase-deletion-requests${suffix}`,
    );
  },
  pendingFor: (showcaseId: string) =>
    apiFetch<{ pending: boolean; request: Record<string, unknown> | null }>(
      `/showcase-deletion-requests/by-showcase/${showcaseId}`,
    ),
  review: (id: string, action: 'approve' | 'reject', note?: string) =>
    apiFetch<{ ok: boolean; status: string; message: string }>(
      `/showcase-deletion-requests/${id}/review`,
      { method: 'POST', body: JSON.stringify({ action, note: note || '' }) },
    ),
};
