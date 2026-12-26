import { apiFetch } from '../lib/http';
import type { BatchResult } from '../types/api';

/** V2.2 · 统一回收站 / 通用批量删除 */
export interface RecycleItem {
  id: string;
  module: string;
  resource_id: string;
  title: string;
  actor_name: string | null;
  deleted_at: string;
  restored_at: string | null;
  /** 快照保留到期时间：超过后被定时清理，届时不再可恢复 */
  expires_at?: string | null;
}

export interface RecycleModule {
  key: string;
  label: string;
}

/** 所有 V1 记录共用的批量删除入口（软删 + 快照 + 审计）。 */
export function batchDeleteRecords(module: string, ids: string[]) {
  return apiFetch<BatchResult>('/recycle-bin/batch-delete', {
    method: 'POST',
    body: JSON.stringify({ module, ids }),
  });
}

export const recycleBinApi = {
  list: (module?: string) =>
    apiFetch<{
      items: RecycleItem[];
      modules: RecycleModule[];
      student_scope?: boolean;
      teacher_scope?: boolean;
      /** self = 只看自己删除的；all = 看全量 */
      actor_scope?: 'self' | 'all';
      student_restore_days?: number;
      /** 回收站保留期（天），超期后快照被清理 */
      retention_days?: number;
    }>(`/recycle-bin${module ? `?module=${encodeURIComponent(module)}` : ''}`),
  restore: (id: string) => apiFetch<{ ok: boolean }>(`/recycle-bin/${id}/restore`, { method: 'POST' }),
};
