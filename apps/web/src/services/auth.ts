import { apiFetch } from '../lib/http';
import type {
  AuthUser,
  LoginData,
  LoginRequest,
  RegisterRequest,
  RegisterResult,
  RegistrationCredentials,
  RegistrationStatus,
} from '../types/api';

export function login(body: LoginRequest) {
  return apiFetch<LoginData>('/auth/login', {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

/**
 * 首次登录改密。
 *
 * 教师第一次登录时必须同时定下任教班级 —— class_ids 必填，
 * 漏传后端会回「请先选择您任教的班级」。
 * 若管理员已经指派过归属，后端以管理员的为准，提交的 class_ids 会被忽略。
 */
export function changePassword(
  old_password: string,
  new_password: string,
  class_ids?: string[],
) {
  return apiFetch<{ ok?: boolean; message?: string }>('/auth/change-password', {
    method: 'POST',
    body: JSON.stringify({
      old_password,
      new_password,
      ...(class_ids && class_ids.length ? { class_ids } : {}),
    }),
  });
}

export function me() {
  return apiFetch<AuthUser>('/auth/me');
}

/** V2.6.9 · 学生提交昵称修改（需管理员审核后生效）。 */
export function submitNickname(nickname: string) {
  return apiFetch<{ nickname: string; status: string; message: string }>('/auth/nickname', {
    method: 'POST',
    body: JSON.stringify({ nickname }),
  });
}

export function register(body: RegisterRequest) {
  return apiFetch<RegisterResult>('/auth/register', {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

export function registrationStatus(body: RegistrationCredentials) {
  return apiFetch<RegistrationStatus>('/auth/registration/status', {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

export function resubmitRegistration(body: RegistrationCredentials & { grade?: string }) {
  return apiFetch<{ accepted: boolean; message: string }>('/auth/registration/resubmit', {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

export function kioskHeartbeat() {
  return apiFetch<Record<string, never>>('/auth/kiosk/heartbeat', { method: 'POST' });
}

export function kioskLogout() {
  return apiFetch<Record<string, never>>('/auth/kiosk/logout', { method: 'POST' });
}
