import { apiFetch } from '../lib/http';
import { qs } from '../lib/paginate';

/**
 * V2.9 · 冲突日历前端 API
 *
 * 三角色共用的「实验室 × 节次」占用与冲突视图。
 * 所有接口都走全局登录守卫——公开首页匿名点击会先引导登录。
 */

export interface CellStateMeta {
  key: 'conflict' | 'booked' | 'pending' | 'free' | 'maintenance' | 'closed';
  label: string;
  tone: string;
  note: string;
}

export interface CalendarPeriod {
  id: string;
  name: string;
  sort_no: number;
  starts_local: string;
  ends_local: string;
}

export interface CalendarLab {
  id: string;
  name: string;
  room_code: string;
  building: string;
  open_status: string;
  capacity: number | null;
}

export interface CalendarBooking {
  id: string;
  status: string;
  source: string;
  user_name: string | null;
  class_name: string | null;
  remark: string | null;
}

export interface CalendarCell {
  lab_id: string;
  date: string;
  period_id: string;
  state: CellStateMeta['key'];
  conflict: boolean;
  conflict_reason?: string;
  manual_note?: string | null;
  bookings: CalendarBooking[];
}

export interface ConflictMeta {
  buildings: string[];
  periods: CalendarPeriod[];
  states: CellStateMeta[];
  show_names: boolean;
}

export interface ConflictMatrixQuery {
  date?: string;
  days?: number;
  building?: string;
  lab_id?: string;
  period_id?: string;
}

export interface ConflictMatrix {
  date: string;
  dates: string[];
  periods: CalendarPeriod[];
  labs: CalendarLab[];
  cells: CalendarCell[];
  summary: {
    total_labs: number;
    total_cells: number;
    conflict_cells: number;
    booked_cells: number;
    conflict_labs: number;
    show_names: boolean;
  };
}

const base = '/v2-ext/conflict-calendar';

export const conflictCalendarApi = {
  meta: () => apiFetch<ConflictMeta>(`${base}/meta`),
  matrix: (query: ConflictMatrixQuery = {}) =>
    apiFetch<ConflictMatrix>(`${base}/matrix${qs(query as Record<string, string | number | undefined>)}`),
};

export const STATUS_LABEL: Record<string, string> = {
  approved: '已通过',
  pending: '待审核',
  completed: '已完成',
  rejected: '已驳回',
  cancelled: '已取消',
};

export const SOURCE_LABEL: Record<string, string> = {
  teacher: '教师预约',
  experiment_request: '自主实验',
  open_course: '开放课',
  legacy_migration: '历史迁移',
  reservation: '实验室预约',
};
