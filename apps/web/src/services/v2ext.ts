import { apiFetch } from '../lib/http';
import { qs } from '../lib/paginate';

export type V2Query = Record<string, string | number | boolean | undefined>;
export type V2Row = Record<string, unknown>;
export type V2List<T = V2Row> = { items: T[] };

const q = (p: string, query?: V2Query) => `/v2-ext${p}${qs(query ?? {})}`;
export const v2get = <T>(p: string, query?: V2Query) => apiFetch<T>(q(p, query));
export const v2post = <T>(p: string, body: V2Row = {}) =>
  apiFetch<T>(q(p), { method: 'POST', body: JSON.stringify(body) });
export const v2put = <T>(p: string, body: V2Row = {}) =>
  apiFetch<T>(q(p), { method: 'PUT', body: JSON.stringify(body) });
export const v2patch = <T>(p: string, body: V2Row = {}) =>
  apiFetch<T>(q(p), { method: 'PATCH', body: JSON.stringify(body) });
export const v2delete = <T>(p: string) => apiFetch<T>(q(p), { method: 'DELETE' });

async function download(path: string, query: V2Query, filename: string) {
  const res = await apiFetch<Response>(q(path, query), { raw: true });
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

export const v2extApi = {
  overview: () => v2get<{
    school_year: string;
    cards: Record<string, number>;
    modules: { key: string; label: string; href: string; hint: string }[];
    feed: V2Row[];
    notices: V2Row[];
    scale_samples: number;
  }>('/overview'),
  search: (keyword: string) => v2get<{ items: V2Row[] }>('/search', { q: keyword }),
  feed: (limit = 20) => v2get<{ items: V2Row[] }>('/feed', { limit }),
  markRead: (ids?: string[]) => v2post('/notifications/read', ids ? { ids } : {}),
  ping: () => v2get<{ ok: boolean }>('/ping'),

  projects: (query: V2Query = {}) =>
    v2get<{ items: V2Row[]; board: Record<string, V2Row[]>; tags: { tag: string; count: number }[]; total: number }>('/projects', query),
  patchProject: (id: string, body: V2Row) => v2patch(`/projects/${id}`, body),
  deleteProject: (id: string) => v2delete(`/projects/${id}`),
  setTags: (id: string, tags: string[]) => v2put(`/projects/${id}/tags`, { tags }),
  milestones: (id: string) => v2get<{ items: V2Row[] }>(`/projects/${id}/milestones`),
  addMilestone: (id: string, body: V2Row) => v2post(`/projects/${id}/milestones`, body),
  patchMilestone: (id: string, mid: string, body: V2Row) => v2patch(`/projects/${id}/milestones/${mid}`, body),
  deleteMilestone: (id: string, mid: string) => v2delete(`/projects/${id}/milestones/${mid}`),
  duplicateProject: (id: string) => v2post(`/projects/${id}/duplicate`),
  exportProject: (id: string) => v2get<{ title: string; markdown: string }>(`/projects/${id}/export`),

  comments: (target_type: string, target_id: string) =>
    v2get<{ items: V2Row[]; mine_id: string }>('/comments', { target_type, target_id }),
  addComment: (body: V2Row) => v2post('/comments', body),
  deleteComment: (id: string) => v2delete(`/comments/${id}`),
  toggleLike: (target_type: string, target_id: string) =>
    v2post<{ liked: boolean }>('/reactions/toggle', { target_type, target_id }),

  quick: (query: V2Query = {}) => v2get<{ items: V2Row[]; groups: Record<string, V2Row[]> }>('/quick', query),
  quickStats: () => v2get<{ total: number; this_month: number; tagged: number; streak: number }>('/quick/stats'),
  patchQuick: (id: string, body: V2Row) => v2patch(`/quick/${id}`, body),
  promoteQuick: (id: string, title?: string) => v2post(`/quick/${id}/promote`, { title }),
  deleteQuick: (id: string) => v2delete(`/quick/${id}`),

  cobuild: (query: V2Query = {}) => v2get<{ items: V2Row[] }>('/cobuild', query),
  cobuildFlag: (id: string, body: V2Row) => v2patch(`/cobuild/${id}/flag`, body),
  cobuildBatch: (body: V2Row) => v2post('/cobuild/batch-review', body),
  updateCobuild: (id: string, body: V2Row) => v2patch(`/cobuild/${id}`, body),
  deleteCobuild: (id: string) => v2delete(`/cobuild/${id}`),

  scaleTemplates: () => v2get<{ items: V2Row[] }>('/scale-templates'),
  deleteTemplate: (id: string) => v2delete(`/scale-templates/${id}`),
  scaleRecords: (query: V2Query = {}) => v2get<{ items: V2Row[] }>('/scales/records', query),
  deleteScaleResult: (id: string) => v2delete(`/scales/records/${id}`),
  createTemplate: (body: V2Row) => v2post('/scale-templates', body),
  scaleBatch: (body: V2Row) => v2post<{ inserted: number; skipped: number }>('/scales/batch', body),
  analytics: (query: V2Query = {}) => v2get<{
    school_year: string; sample_count: number;
    dimensions: { key: string; pre: number; post: number; gain: number; pre_n: number; post_n: number }[];
    classes: { name: string; pre: number; post: number; gain: number; n: number }[];
    distribution: { bucket: string; count: number }[];
  }>('/scales/analytics', query),
  exportScale: (query: V2Query = {}) =>
    download('/scales/export', query, `量表数据_${new Date().toISOString().slice(0, 10)}.csv`),
  patchStat: (id: string, body: V2Row) => v2patch(`/stats/${id}`, body),
  deleteStat: (id: string) => v2delete(`/stats/${id}`),

  reportSections: (query: V2Query = {}) =>
    v2get<{ school_year: string; student_id: string; items: V2Row[] }>('/report/sections', query),
  saveSection: (body: V2Row) => v2put('/report/sections', body),
  deleteSection: (id: string) => v2delete(`/report/sections/${id}`),
  fullReport: (query: V2Query = {}) => v2get<{
    school_year: string;
    student: { name: string; class_name: string | null };
    cards: Record<string, number>;
    radar: { key: string; label: string; teacher: string | null; self: string | null; peer: string | null }[];
    projects: V2Row[]; timeline: V2Row[]; scales: V2Row[]; sections: V2Row[];
  }>('/report/full', query),
  shares: (query: V2Query = {}) => v2get<{ items: V2Row[] }>('/shares', query),
  shareAction: (id: string, body: V2Row) => v2post(`/shares/${id}/action`, body),
  deleteShare: (id: string) => v2delete(`/shares/${id}`),
};
