/**
 * 未成年人授权 · reject 状态机约束回归
 *
 * 背景：verify() / batchVerify() 都严格限定只有 signed/pending 可核验，
 * 并在核验通过后 refreshShowcaseConsent 同步成果侧 consent_status。
 * 但 reject() 无任何状态校验 —— 可对已 verified 的授权回退为 rejected，
 * 且不 refreshShowcaseConsent / hidePublicContent，导致
 * 「授权被驳回，成果 consent_status 仍为 verified 仍可外网公开」的不一致。
 *
 * 修复：reject() 加与 verify 对称的状态前置校验，仅 signed/pending 可驳回。
 */
import { readFileSync } from 'fs';
import { join } from 'path';

const SVC = join(__dirname, '..', '..', 'src', 'modules', 'v2', 'minor-consent.service.ts');
const svc = readFileSync(SVC, 'utf8');

describe('未成年人授权 · reject 状态机约束', () => {
  it('reject 仅允许 signed/pending（与 verify 对称），拒绝已 verified 回退', () => {
    // 截取 reject 方法体（到下一个 async 方法前），在其中断言状态判断存在。
    const start = svc.indexOf('async reject(actor: AuthUser, id: string, body: Row) {');
    const end = svc.indexOf('async queue(', start);
    const body = svc.slice(start, end > start ? end : start + 1200);
    expect(body).toMatch(/row\.status !== "signed" && row\.status !== "pending"/);
    expect(body).toMatch(/Errors\.conflict\("只有已签署或待签署的授权可以驳回"\)/);
  });
});
