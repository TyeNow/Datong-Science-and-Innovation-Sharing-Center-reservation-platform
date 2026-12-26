import { apiFetch } from '../lib/http';

/**
 * V2.2 · 实验器材前端 API
 *
 * 与旧的 suiteApi.equipment（/v2-ext/suite/equipment，数字孪生台账）分开：
 * 新接口挂在 /equipment，器材可挂多间实验室、支持 Excel 批量与使用率溯源。
 */

export interface EquipmentLink {
  link_id: string;
  lab_id: string;
  lab_name: string;
  quantity: number;
  status: string;
}

export interface EquipmentItem {
  id: string;
  code: string | null;
  name: string;
  model: string | null;
  category: string;
  hazard_tags: string[];
  note: string | null;
  labs: EquipmentLink[];
}

export interface EquipmentOption {
  id: string;
  link_id: string;
  name: string;
  code: string | null;
  quantity: number;
  status: string;
  hazard_tags: string[];
  hazard_labels: string[];
}

export interface CategoryOption {
  key: string;
  label: string;
}

export interface HazardOption {
  key: string;
  label: string;
}

export interface UsageRow {
  key: string;
  name: string;
  use_count: number;
  lab_count: number;
}

export interface UsageDetailRow {
  id: string;
  name: string;
  lab_name: string | null;
  student_name: string | null;
  session_date: string | null;
  period_label: string | null;
  quantity: number;
  created_at: string;
}

export interface ImportResult {
  total: number;
  created: number;
  updated: number;
  deleted: number;
  skipped: Array<{ row: number; reason: string }>;
}

const qs = (q: Record<string, string | number | undefined>) => {
  const s = Object.entries(q)
    .filter(([, v]) => v !== undefined && v !== '')
    .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(String(v))}`)
    .join('&');
  return s ? `?${s}` : '';
};

async function download(path: string, filename: string) {
  const res = await apiFetch<Response>(path, { raw: true });
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 30_000);
}

export const equipmentApi = {
  list: (lab_id?: string) =>
    apiFetch<{ items: EquipmentItem[] }>(`/equipment${qs({ lab_id })}`),
  /** 学生申请页：选完实验室后加载该室可多选的器材 */
  options: (lab_id: string) =>
    apiFetch<{ items: EquipmentOption[] }>(`/equipment/options${qs({ lab_id })}`),
  hazardOptions: () => apiFetch<{ items: HazardOption[] }>('/equipment/hazard-options'),
  categoryOptions: () => apiFetch<{ items: CategoryOption[] }>('/equipment/category-options'),
  usage: (q: { days?: number; top?: number; from?: string; to?: string } = {}) =>
    apiFetch<{ items: UsageRow[]; days: number; top: number }>(`/equipment/usage${qs(q)}`),
  usageDetail: (q: { name: string; days?: number; from?: string; to?: string }) =>
    apiFetch<{ items: UsageDetailRow[] }>(`/equipment/usage/detail${qs(q)}`),
  save: (body: Record<string, unknown>) =>
    apiFetch<{ ok: boolean; id: string }>('/equipment', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  remove: (id: string) => apiFetch<{ ok: boolean }>(`/equipment/${id}`, { method: 'DELETE' }),
  unlink: (linkId: string) =>
    apiFetch<{ ok: boolean }>(`/equipment/link/${linkId}`, { method: 'DELETE' }),
  template: () => download('/equipment/template', '实验器材导入模板.xlsx'),
  exportAll: () => download('/equipment/export', '实验器材清单.xlsx'),
  importFile: (file: File) => {
    const fd = new FormData();
    fd.append('file', file);
    return apiFetch<ImportResult>('/equipment/import', { method: 'POST', body: fd });
  },
};

/* ========================================================================
 * V2.4 · 器材领用 — 归还 — 损耗闭环
 * ======================================================================== */

export interface LoanItem {
  id: string;
  equipment_id: string;
  equipment_lab_id: string | null;
  lab_id: string;
  session_id: string | null;
  borrower_id: string;
  borrower_name: string | null;
  class_name: string | null;
  lab_name: string | null;
  quantity: number;
  unit: string;
  name_snapshot: string;
  status: 'borrowed' | 'returned' | 'lost';
  condition: 'intact' | 'damaged' | 'missing' | null;
  condition_label: string | null;
  returned_qty: number | null;
  returned_at: string | null;
  returned_by_name: string | null;
  note: string | null;
  created_at: string;
  is_overdue: boolean;
}

export interface StockRow {
  link_id: string;
  lab_id: string;
  lab_name: string;
  room_code: string;
  equipment_id: string;
  name: string;
  code: string | null;
  category: string;
  quantity: number;
  status: string;
  stock_threshold: number;
  damaged_count: number;
  missing_count: number;
  borrowed_out: number;
  available: number;
  low_stock: boolean;
}

export const equipmentLoanApi = {
  /** 领用单列表（学生自动只看自己的） */
  list: (q: { lab_id?: string; status?: string; borrower_id?: string } = {}) =>
    apiFetch<{ items: LoanItem[] }>(`/equipment-loans${qs(q)}`),
  /** 库存台账：数量、可用数、损耗、低库存标记 */
  stock: (q: { lab_id?: string } = {}) =>
    apiFetch<{ items: StockRow[]; alerts: StockRow[] }>(`/equipment-loans/stock${qs(q)}`),
  /** 器材待办：低库存 + 超期未归还 */
  pending: () =>
    apiFetch<{
      low_stock: Array<{
        link_id: string;
        lab_name: string;
        equipment_name: string;
        quantity: number;
        available: number;
        stock_threshold: number;
      }>;
      overdue: Array<{
        id: string;
        name_snapshot: string;
        quantity: number;
        unit: string;
        borrower_name: string;
        class_name: string | null;
        lab_name: string;
        created_at: string;
      }>;
    }>('/equipment-loans/pending'),
  /** 领用 */
  borrow: (body: {
    equipment_lab_id: string;
    lab_id?: string;
    session_id?: string;
    borrower_id?: string;
    quantity?: number;
    unit?: string;
    note?: string;
  }) =>
    apiFetch<{ ok: boolean; id: string; available: number }>('/equipment-loans', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  /** 归还：登记完好 / 损坏 / 缺失 */
  returnLoan: (
    id: string,
    body: { condition?: 'intact' | 'damaged' | 'missing'; returned_qty?: number; note?: string },
  ) =>
    apiFetch<{ ok: boolean; condition: string; condition_label: string }>(
      `/equipment-loans/${id}/return`,
      { method: 'POST', body: JSON.stringify(body) },
    ),
  /** 设置库存告警阈值（0 = 不提醒） */
  setThreshold: (linkId: string, threshold: number) =>
    apiFetch<{ ok: boolean; stock_threshold: number }>(
      `/equipment-loans/links/${linkId}/threshold`,
      { method: 'POST', body: JSON.stringify({ threshold }) },
    ),
};
