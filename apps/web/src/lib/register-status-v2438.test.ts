/**
 * V2.4.38 · 「查询审核状态」姓名丢失 BUG 的前端契约
 *
 * 线上复现：切到「审核状态」后填全班级 / 姓名 / 密码，实际请求体是
 *   {"role":"student","name":"","password":""}
 * 后端只能回「请填写姓名后再查询」，用户填了姓名却一直被说没填。
 * 根因是两个 <Form> 在同一位置条件渲染，React 复用同一实例，Field 仍绑在旧 store。
 *
 * 这组断言锁住三层修复，任何一层被删掉都会红：
 *  1. 治本：两个 Form 各带 key，切换时强制卸载重建；
 *  2. 兜底：合并 getFieldsValue(true)，字段注册异常时仍能读回值；
 *  3. 显式校验：发请求前逐项检查，缺什么提示什么，不发空 name。
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const read = (rel: string) => readFileSync(fileURLToPath(new URL(rel, import.meta.url)), 'utf8');

const registerPage = read('../pages/RegisterPage.tsx');
const loginPage = read('../pages/LoginPage.tsx');

describe('V2.4.38 · 两个 Form 强制重建，杜绝字段串到旧 store', () => {
  it('注册 Form 带 key="register-form"', () => {
    expect(registerPage).toContain('key="register-form"');
    expect(registerPage).toMatch(/<Form key="register-form" form=\{form\}/);
  });

  it('审核状态 Form 带 key="status-form"，与注册 Form 不同', () => {
    expect(registerPage).toContain('key="status-form"');
    expect(registerPage).toMatch(/<Form\s+key="status-form"\s+form=\{statusForm\}/s);
    expect(registerPage.indexOf('key="register-form"')).toBeLessThan(
      registerPage.indexOf('key="status-form"'),
    );
  });

  it('两个 key 不能相同，否则等于没加', () => {
    const keys = [...registerPage.matchAll(/key="([^"]*-form)"/g)].map((m) => m[1]);
    expect(keys).toHaveLength(2);
    expect(new Set(keys).size).toBe(2);
  });
});

describe('V2.4.38 · 字段读取兜底与发请求前的显式校验', () => {
  it('状态查询与重新提交都走 readStatusCredentials，不再直接展开 validateFields', () => {
    expect(registerPage).toContain('const creds = readStatusCredentials(v)');
    expect(registerPage.match(/const creds = readStatusCredentials\(v\)/g)).toHaveLength(2);
    expect(registerPage).toContain('registrationStatus(creds)');
    expect(registerPage).toContain('resubmitRegistration(creds)');
    expect(registerPage).not.toContain('registrationStatus(statusCredentials(v)');
    expect(registerPage).not.toContain('resubmitRegistration(statusCredentials(v)');
  });

  it('合并 getFieldsValue(true)，且只让非空值覆盖，避免 undefined 把 DOM 值冲掉', () => {
    expect(registerPage).toContain('statusForm.getFieldsValue(true)');
    expect(registerPage).toContain("value !== undefined && value !== null && value !== ''");
    expect(registerPage).toContain('const merged: Record<string, unknown> = { ...raw }');
  });

  it('缺字段时本地就拦下，不发空 name 请求', () => {
    expect(registerPage).toContain('const missing = missingStatusField(creds)');
    expect(registerPage).toContain("if (missing) {");
    expect(registerPage.match(/const missing = missingStatusField\(creds\)/g)).toHaveLength(2);
  });

  it('四类缺失都有能看懂的中文提示', () => {
    expect(registerPage).toContain("if (!c.name) return '请填写姓名后再查询'");
    expect(registerPage).toContain("if (!c.password) return '请填写注册时设置的密码后再查询'");
    expect(registerPage).toContain("if (c.role === 'teacher' && !c.principal)");
    expect(registerPage).toContain("if (c.role === 'student' && !c.class_name)");
  });

  it('保留 V2.2 的身份字段裁剪，教师不带空 class_name、学生不带空 principal', () => {
    expect(registerPage).toContain('function statusCredentials(');
    expect(registerPage).toContain("const principal = String(v.principal ?? '').trim()");
    expect(registerPage).toContain('...(principal ? { principal } : {})');
    expect(registerPage).toContain('...(className ? { class_name: className } : {})');
  });
});

describe('V2.4.38 · 查询入口可直达', () => {
  it('支持 /register?mode=status 直接落在审核状态页', () => {
    expect(registerPage).toContain("searchParams.get('mode') === 'status' ? 'status' : 'register'");
    expect(registerPage).toContain('useState<Mode>(initialMode)');
  });

  it('登录页「查询审核状态」带 mode=status 与当前身份', () => {
    expect(loginPage).toContain('/register?mode=status&role=');
    expect(loginPage).toContain("role === 'legacy' ? 'student' : role");
  });
});
