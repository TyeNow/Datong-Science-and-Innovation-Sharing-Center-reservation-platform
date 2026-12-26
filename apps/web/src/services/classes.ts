import { apiFetch } from '../lib/http';
import type {
  ClassItem,
  ClassOption,
  TeacherClassList,
} from '../types/api';

/**
 * V2.6.4 · 班级主表与教师任教班级
 *
 * 两条语义要分清：
 *  - class_id 是权威归属（学生所在班、教师带哪个班）；
 *  - class_name 只是历史表里的名字快照，展示会话名、提交用 id。
 *
 * 归属是「整体替换」语义：提交的 class_ids 就是最终名单，
 * 不在名单里的旧归属会被删掉。前端因此不需要维护差分逻辑。
 */
export const classApi = {
  /** 班级列表：admin 看全部、teacher 只看自己带的、student 只看自己所在班 */
  list: async () => {
    const data = await apiFetch<{ items: ClassItem[] }>('/classes');
    return data.items ?? [];
  },
  /** 班级下拉选项：teacher + admin 可用，student 会 403 */
  options: async () => {
    const data = await apiFetch<{ items: ClassOption[] }>('/classes/options');
    return data.items ?? [];
  },
  create: (body: { name: string; grade: string; school_year: string; sort_no?: number }) =>
    apiFetch<ClassItem>('/classes', { method: 'POST', body: JSON.stringify(body) }),
  update: (
    id: string,
    body: Partial<{ name: string; grade: string; school_year: string; sort_no: number }>,
  ) =>
    apiFetch<ClassItem>(`/classes/${id}`, { method: 'PATCH', body: JSON.stringify(body) }),
  remove: (id: string) => apiFetch<{ ok: boolean }>(`/classes/${id}`, { method: 'DELETE' }),
};

export const teacherClassApi = {
  /**
   * 查某个教师的任教班级。
   * admin 看任意人；teacher 只能看自己 —— 别人的任教班级是人事信息。
   */
  list: (userId: string) =>
    apiFetch<TeacherClassList>(`/users/${userId}/teacher-classes`),
  /**
   * 管理员整体替换某教师的任教班级。
   * 保存即生效，无需老师再确认；老师本人也能随时改自己的归属。
   */
  assign: (
    userId: string,
    classIds: string[],
    isHeadMap?: Record<string, boolean>,
  ) =>
    apiFetch<TeacherClassList>(`/users/${userId}/teacher-classes`, {
      method: 'PUT',
      body: JSON.stringify({
        class_ids: classIds,
        ...(isHeadMap ? { is_head_map: isHeadMap } : {}),
      }),
    }),
  /** 老师自己选任教班级：随时可改，保存即生效。 */
  setOwn: (classIds: string[]) =>
    apiFetch<TeacherClassList>('/me/teacher-classes', {
      method: 'PUT',
      body: JSON.stringify({ class_ids: classIds }),
    }),
  /** @deprecated V2.6.8 起归属无需确认，保留仅为兼容旧客户端。 */
  confirmOwn: () =>
    apiFetch<{ ok: boolean; confirmed_at: string }>('/me/teacher-classes/confirm', {
      method: 'POST',
    }),
};
