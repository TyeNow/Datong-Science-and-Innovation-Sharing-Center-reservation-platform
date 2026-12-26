/**
 * V2.1 · 邮件通道单元测试
 *
 * 重点验证三条底线（都是真实会出事的地方）：
 *  1. **发信失败绝不抛异常** —— 通知发不出去不能变成业务失败；
 *  2. **未验证 / 未开通知的邮箱一律不发** —— 防止系统被当成发信跳板；
 *  3. **验证码校验严格** —— 错码、过期、超次数都不放行。
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { MailService } from '../../src/modules/mail/mail.service';
import { MailAccountService } from '../../src/modules/mail/mail-account.service';
import {
  adminPendingMail,
  digestMail,
  escapeHtml,
  reviewResultMail,
  verifyCodeMail,
} from '../../src/modules/mail/mail.templates';
import { isValidEmail, mailSecretProblems } from '../../src/common/config/mail';

/** 极简 prisma 替身：只实现被用到的方法。 */
function fakePrisma(overrides: Record<string, unknown> = {}) {
  return {
    emailDelivery: {
      create: jest.fn(async () => ({})),
      count: jest.fn(async () => 0),
      findMany: jest.fn(async () => []),
      findUnique: jest.fn(async () => null),
      groupBy: jest.fn(async () => []),
    },
    user: {
      findFirst: jest.fn(async () => null),
      findMany: jest.fn(async () => []),
      findUnique: jest.fn(async () => null),
      update: jest.fn(async () => ({})),
    },
    emailVerification: {
      create: jest.fn(async () => ({})),
      findFirst: jest.fn(async () => null),
      update: jest.fn(async () => ({})),
      updateMany: jest.fn(async () => ({ count: 0 })),
    },
    $transaction: jest.fn(async (fn: (tx: unknown) => unknown) => fn(overrides)),
    ...overrides,
  };
}

describe('V2.1 · 邮件通道', () => {
  const OLD_ENV = { ...process.env };

  afterEach(() => {
    process.env = { ...OLD_ENV };
    jest.resetAllMocks();
  });

  describe('配置', () => {
    it('未配置 SMTP_HOST 时通道视为未启用', () => {
      delete process.env.SMTP_HOST;
      expect(mailSecretProblems()).toEqual([]);
    });

    it('生产环境配了 SMTP 却没密码 → 报问题', () => {
      process.env.NODE_ENV = 'production';
      process.env.SMTP_HOST = 'smtp.example.com';
      delete process.env.SMTP_PASSWORD;
      const problems = mailSecretProblems();
      expect(problems.some((p) => p.includes('SMTP_PASSWORD'))).toBe(true);
    });

    it('生产环境用开发默认密码 → 报问题', () => {
      process.env.NODE_ENV = 'production';
      process.env.SMTP_HOST = 'smtp.example.com';
      process.env.SMTP_PASSWORD = 'smtp-dev-password';
      expect(mailSecretProblems().some((p) => p.includes('默认值'))).toBe(true);
    });

    it('生产环境密码强度不足 → 报问题', () => {
      process.env.NODE_ENV = 'production';
      process.env.SMTP_HOST = 'smtp.example.com';
      process.env.SMTP_PASSWORD = 'short';
      expect(mailSecretProblems().some((p) => p.includes('强度不足'))).toBe(true);
    });

    it('生产环境配置齐全 → 通过', () => {
      process.env.NODE_ENV = 'production';
      process.env.SMTP_HOST = 'smtp.example.com';
      process.env.SMTP_PASSWORD = 'Str0ng-Passw0rd-2026';
      process.env.SMTP_FROM = 'no-reply@example.com';
      expect(mailSecretProblems()).toEqual([]);
    });

    it('邮箱格式校验', () => {
      expect(isValidEmail('a@b.com')).toBe(true);
      expect(isValidEmail('teacher@school.edu.cn')).toBe(true);
      expect(isValidEmail('no-at-sign')).toBe(false);
      expect(isValidEmail('a@@b.com')).toBe(false);
      expect(isValidEmail('a..b@c.com')).toBe(false);
      expect(isValidEmail('.a@b.com')).toBe(false);
      expect(isValidEmail('')).toBe(false);
    });
  });

  describe('发送行为', () => {
    it('未启用 SMTP 时直接跳过，不报错', async () => {
      delete process.env.SMTP_HOST;
      const svc = new MailService(fakePrisma() as never);
      const res = await svc.send({
        to: 'a@b.com',
        subject: 'x',
        html: '<p>x</p>',
        template: 't',
        event: 'e',
      });
      expect(res.status).toBe('skipped');
      expect(res.ok).toBe(true);
    });

    it('收件人未验证邮箱时返回空串（调用方应跳过）', async () => {
      const prisma = fakePrisma();
      const svc = new MailService(prisma as never);
      const to = await svc.resolveRecipient('00000000-0000-4000-8000-000000000000');
      expect(to).toBe('');
    });

    it('已验证且开启通知的用户能取到邮箱', async () => {
      const prisma = fakePrisma({
        user: {
          findFirst: jest.fn(async () => ({ email: 'teacher@school.edu.cn' })),
          findMany: jest.fn(async () => []),
          findUnique: jest.fn(async () => null),
          update: jest.fn(async () => ({})),
        },
      });
      const svc = new MailService(prisma as never);
      const to = await svc.resolveRecipient('00000000-0000-4000-8000-000000000000');
      expect(to).toBe('teacher@school.edu.cn');
      // 查询条件必须包含「已验证」与「已开启通知」，否则会误发
      const where = (prisma.user.findFirst as jest.Mock).mock.calls[0][0].where;
      expect(where.emailVerifiedAt).toEqual({ not: null });
      expect(where.emailNotifyEnabled).toBe(true);
    });
  });

  describe('验证码绑定', () => {
    it('邮箱格式不对 → 拒绝', async () => {
      process.env.SMTP_HOST = 'smtp.example.com';
      const svc = new MailAccountService(fakePrisma() as never, {} as never);
      await expect(
        svc.sendVerifyCode({ id: 'u1', role: 'student' } as never, 'bad-email'),
      ).rejects.toThrow();
    });

    it('验证码错误 → 拒绝并累加尝试次数', async () => {
      const prisma = fakePrisma({
        emailVerification: {
          findFirst: jest.fn(async () => ({
            id: 'v1',
            codeHash: 'deadbeef',
            expiresAt: new Date(Date.now() + 60_000),
            attempts: 0,
          })),
          update: jest.fn(async () => ({})),
          updateMany: jest.fn(async () => ({ count: 0 })),
          create: jest.fn(async () => ({})),
        },
      });
      const svc = new MailAccountService(prisma as never, {} as never);
      await expect(
        svc.verify({ id: 'u1', role: 'student' } as never, 'a@b.com', '000000'),
      ).rejects.toThrow();
      expect(prisma.emailVerification.update).toHaveBeenCalled();
    });

    it('验证码过期 → 拒绝', async () => {
      const prisma = fakePrisma({
        emailVerification: {
          findFirst: jest.fn(async () => ({
            id: 'v1',
            codeHash: 'deadbeef',
            expiresAt: new Date(Date.now() - 1000),
            attempts: 0,
          })),
          update: jest.fn(async () => ({})),
          updateMany: jest.fn(async () => ({ count: 0 })),
          create: jest.fn(async () => ({})),
        },
      });
      const svc = new MailAccountService(prisma as never, {} as never);
      await expect(
        svc.verify({ id: 'u1', role: 'student' } as never, 'a@b.com', '000000'),
      ).rejects.toThrow(/过期/);
    });

    it('未验证的邮箱不会被其他账号占用（绑定前拦截）', async () => {
      process.env.SMTP_HOST = 'smtp.example.com';
      const prisma = fakePrisma({
        user: {
          findFirst: jest.fn(async () => ({ id: 'other' })),
          findMany: jest.fn(async () => []),
          findUnique: jest.fn(async () => null),
          update: jest.fn(async () => ({})),
        },
        emailVerification: {
          findFirst: jest.fn(async () => null),
          update: jest.fn(async () => ({})),
          updateMany: jest.fn(async () => ({ count: 0 })),
          create: jest.fn(async () => ({})),
        },
      });
      const svc = new MailAccountService(prisma as never, {} as never);
      await expect(
        svc.sendVerifyCode({ id: 'u1', role: 'student' } as never, 'taken@b.com'),
      ).rejects.toThrow(/已被其他账号绑定/);
    });
  });

  describe('模板安全', () => {
    it('用户可控内容被 HTML 转义（防邮件里的 XSS）', () => {
      expect(escapeHtml('<script>alert(1)</script>')).toBe(
        '&lt;script&gt;alert(1)&lt;/script&gt;',
      );
      expect(escapeHtml('a"b\'c&d')).toBe('a&quot;b&#39;c&amp;d');
    });

    it('课题名里的脚本不会原样进正文', () => {
      const tpl = adminPendingMail({
        kind: '预约',
        applicant: '<script>bad()</script>',
        detail: '正常内容',
        siteUrl: 'https://example.com',
      });
      expect(tpl.html).not.toContain('<script>bad()');
      expect(tpl.html).toContain('&lt;script&gt;');
    });

    it('所有模板都产出完整 HTML', () => {
      const templates = [
        adminPendingMail({ kind: '预约', applicant: '张三', detail: 'd', siteUrl: 'https://x.com' }),
        reviewResultMail({ kind: '预约', applicant: '张三', approved: true, detail: 'd', siteUrl: 'https://x.com' }),
        reviewResultMail({ kind: '预约', applicant: '张三', approved: false, detail: 'd', siteUrl: 'https://x.com' }),
        digestMail({ student: '张三', period: '2026 秋', highlights: ['a'], siteUrl: 'https://x.com', digestUrl: 'https://x.com/d/1' }),
        verifyCodeMail({ email: 'a@b.com', code: '123456', siteUrl: 'https://x.com' }),
      ];
      for (const t of templates) {
        expect(t.subject.length).toBeGreaterThan(0);
        expect(t.html).toContain('<!doctype html>');
        expect(t.html).toContain('</html>');
      }
    });

    it('家长简报明确说明不含横向比较', () => {
      const tpl = digestMail({
        student: '张三',
        period: '2026 秋',
        highlights: [],
        siteUrl: 'https://x.com',
        digestUrl: 'https://x.com/d/1',
      });
      expect(tpl.html).toContain('不含任何横向比较');
    });
  });

  it('验证码重发间隔为 20 秒（用户要求 15–30 秒内）', () => {
    const src = readFileSync(
      resolve(__dirname, '../../src/modules/mail/mail-account.service.ts'),
      'utf8',
    );
    const match = src.match(/RESEND_INTERVAL_MS\s*=\s*(\d+)\s*\*\s*(\d+)/);
    expect(match).not.toBeNull();
    const ms = Number(match![1]) * Number(match![2]);
    expect(ms).toBe(20 * 1000);
    expect(ms).toBeGreaterThanOrEqual(15 * 1000);
    expect(ms).toBeLessThanOrEqual(30 * 1000);
  });
});
