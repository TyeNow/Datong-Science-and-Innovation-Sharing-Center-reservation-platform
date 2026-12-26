import { apiFetch } from '../lib/http';

/**
 * V2.1 · 邮件通知前端接口封装
 *
 * 与其他 services 的风格保持一致：统一走 apiFetch，由 http 层自动补 CSRF 头。
 */

export interface MailStatus {
  enabled: boolean;
  hint: string;
}

export interface MailAccount {
  email: string | null;
  verified: boolean;
  notifyEnabled: boolean;
  channelEnabled: boolean;
}

export interface EmailDeliveryRow {
  id: string;
  recipient: string;
  subject: string;
  template: string;
  event: string;
  status: 'sent' | 'failed' | 'skipped';
  error: string | null;
  attempts: number;
  sent_at: string;
  user?: { name: string; role: string; principal: string } | null;
}

/**
 * apiFetch 已经把响应体的 data 解包后返回，这里直接透传即可。
 * 之前每个方法又做了一次 `.then(r => r.data)`，拿到的是 undefined，
 * 调用方读 `r.sent` 就抛出 "Cannot read properties of undefined (reading 'sent')"。
 */
export const mailApi = {
  /** 通道状态（未启用时前端据此隐藏绑定入口）。 */
  status: () => apiFetch<MailStatus>('/mail/status'),

  /** 我当前的邮箱与开关。 */
  account: () => apiFetch<MailAccount>('/mail/account'),

  /** 发送绑定验证码。 */
  sendCode: (email: string) =>
    apiFetch<{ ok: boolean; sent: boolean; expiresInSec: number }>('/mail/account/verify-code', {
      method: 'POST',
      body: JSON.stringify({ email }),
    }),

  /** 校验验证码并完成绑定。 */
  verify: (email: string, code: string) =>
    apiFetch<{ ok: boolean; email: string; notifyEnabled: boolean }>('/mail/account/verify', {
      method: 'POST',
      body: JSON.stringify({ email, code }),
    }),

  /** 关闭邮件通知。 */
  disable: () =>
    apiFetch<{ ok: boolean; notifyEnabled: boolean }>('/mail/account/disable', {
      method: 'POST',
    }),

  /** 管理员：投递记录。 */
  deliveries: () =>
    apiFetch<{ items: EmailDeliveryRow[]; summary: { status: string; count: number }[] }>(
      '/mail/deliveries',
    ),

  /** 管理员：重发失败邮件。 */
  retry: (id: string) =>
    apiFetch<{ ok: boolean; message: string }>('/mail/deliveries/retry', {
      method: 'POST',
      body: JSON.stringify({ id }),
    }),
};
