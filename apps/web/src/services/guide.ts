import { apiFetch } from '../lib/http';

/** V2.2 · 工作台教程文案（后台可编辑，发布后生效） */
export interface GuideContentItem {
  id: string;
  scope: 'panel' | 'role';
  key: string;
  role: string;
  content: Record<string, unknown>;
  status: 'draft' | 'published';
  updated_at: string;
  published_at: string | null;
}

export interface PublishedGuideContents {
  panels: { key: string; content: Record<string, unknown> }[];
  roles: { key: string; content: Record<string, unknown> }[];
  generated_at: string;
}

export const guideApi = {
  published: () => apiFetch<PublishedGuideContents>('/guide-contents'),
  adminList: () =>
    apiFetch<{ items: GuideContentItem[]; total: number }>('/guide-contents/admin'),
  save: (body: { scope: 'panel' | 'role'; key: string; role?: string; content: Record<string, unknown> }) =>
    apiFetch<GuideContentItem>('/guide-contents', { method: 'PUT', body: JSON.stringify(body) }),
  publish: (id: string) =>
    apiFetch<GuideContentItem>(`/guide-contents/${id}/publish`, { method: 'POST' }),
  unpublish: (id: string) =>
    apiFetch<GuideContentItem>(`/guide-contents/${id}/unpublish`, { method: 'POST' }),
};
