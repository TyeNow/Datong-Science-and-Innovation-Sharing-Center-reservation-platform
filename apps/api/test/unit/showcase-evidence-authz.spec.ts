/**
 * 成果证据读接口 · 归属校验回归
 *
 * 背景：growth-suite 的成果证据写接口（attach/detach）已用 assertShowcaseOwner
 * 校验归属，但读接口 showcaseEvidence 只接 showcaseId、无任何校验 ——
 * 任何登录学生传他人 showcaseId 即可读取该成果挂载的证据。
 *
 * 本测试锁住修复：controller 必须把当前用户传给 service，service 读接口
 * 必须调用 assertShowcaseOwner。
 */
import { readFileSync } from 'fs';
import { join } from 'path';

const CTRL = join(__dirname, '..', '..', 'src', 'modules', 'v2', 'growth-suite.controller.ts');
const SVC = join(__dirname, '..', '..', 'src', 'modules', 'v2', 'growth-suite.service.ts');
const ctrl = readFileSync(CTRL, 'utf8');
const svc = readFileSync(SVC, 'utf8');

describe('成果证据读接口 · 归属校验', () => {
  it('controller 把当前用户传给 showcaseEvidence', () => {
    const m = ctrl.match(/showcaseEvidence\(@CurrentUser\(\) user: AuthUser, @Param\('showcaseId'\) showcaseId: string\) \{\s*return this\.service\.showcaseEvidence\(user, showcaseId\)/);
    expect(m).not.toBeNull();
  });

  it('service showcaseEvidence 调用 assertShowcaseOwner', () => {
    const m = svc.match(/async showcaseEvidence\(actor: AuthUser, showcaseId: string\) \{[\s\S]*?assertShowcaseOwner\(actor, showcaseId\)/);
    expect(m).not.toBeNull();
  });
});
