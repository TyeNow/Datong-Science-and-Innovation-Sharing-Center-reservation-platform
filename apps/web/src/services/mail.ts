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

export const mailApi = {
  /** 通道状态（未启用时前端据此隐藏绑定入口）。 */
  status: () =>
    apiFetch<{ data: MailStatus }>('/mail/status').then((r) => (r as { data: MailStatus }).data),

  /** 我当前的邮箱与开关。 */
  account: () =>
    apiFetch<{ data: MailAccount }>('/mail/account').then((r) => (r as { data: MailAccount }).data),

  /** 发送绑定验证码。 */
  sendCode: (email: string) =>
    apiFetch<{ data: { ok: boolean; sent: boolean; expiresInSec: number } }>(
      '/mail/account/verify-code',
      { method: 'POST', body: JSON.stringify({ email }) },
    ).then((r) => (r as { data: { ok: boolean; sent: boolean; expiresInSec: number } }).data),

  /** 校验验证码并完成绑定。 */
  verify: (email: string, code: string) =>
    apiFetch<{ data: { ok: boolean; email: string; notifyEnabled: boolean } }>(
      '/mail/account/verify',
      { method: 'POST', body: JSON.stringify({ email, code }) },
    ).then((r) => (r as { data: { ok: boolean; email: string; notifyEnabled: boolean } }).data),

  /** 关闭邮件通知。 */
  disable: () =>
    apiFetch<{ data: { ok: boolean; notifyEnabled: boolean } }>('/mail/account/disable', {
      method: 'POST',
    }).then((r) => (r as { data: { ok: boolean; notifyEnabled: boolean } }).data),

  /** 管理员：投递记录。 */
  deliveries: () =>
    apiFetch<{ data: { items: EmailDeliveryRow[]; summary: { status: string; count: number }[] } }>(
      '/mail/deliveries',
    ).then((r) => (r as { data: { items: EmailDeliveryRow[]; summary: { status: string; count: number }[] } }).data),

  /** 管理员：重发失败邮件。 */
  retry: (id: string) =>
    apiFetch<{ data: { ok: boolean; message: string } }>('/mail/deliveries/retry', {
      method: 'POST',
      body: JSON.stringify({ id }),
    }).then((r) => (r as { data: { ok: boolean; message: string } }).data),
};
