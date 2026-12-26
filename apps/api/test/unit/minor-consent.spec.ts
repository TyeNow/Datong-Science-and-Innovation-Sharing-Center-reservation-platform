/**
 * V2.4 · 未成年人授权完整闭环契约测试
 *
 * 背景：此前「授权」只是成果表上的一个手填字段（consent_status），
 * 家长撤回无处可提、授权到期无人提醒、批量核验只能一条条改。
 *
 * 本测试锁住七件事：
 *  1. 授权是一等公民 —— 有独立的表、独立的模型、独立的流水表；
 *  2. 家长免账号可签署、可撤回（凭一次性 token）；
 *  3. 批量核验：单条失败不影响其它条；
 *  4. 撤回后自动收回该学生名下已对外公开的成果（核心闭环）；
 *  5. 到期自动失效并收回公开内容，且提醒一天只发一次；
 *  6. 授权范围受控：public 必须显式出现才允许对外公开；
 *  7. 不收集家长身份证号等敏感信息。
 */
import { readFileSync } from 'fs';
import { join } from 'path';

const API_ROOT = join(__dirname, '..', '..');
const SERVICE = join(API_ROOT, 'src', 'modules', 'v2', 'minor-consent.service.ts');
const CONTROLLER = join(API_ROOT, 'src', 'modules', 'v2', 'minor-consent.controller.ts');
const SCHEMA = join(API_ROOT, 'prisma', 'schema.prisma');
const MIGRATION = join(API_ROOT, 'prisma', 'migrations', '0034_minor_consent', 'migration.sql');
const SHOWCASES = join(API_ROOT, 'src', 'modules', 'showcases', 'showcases.service.ts');

const service = readFileSync(SERVICE, 'utf8');
const controller = readFileSync(CONTROLLER, 'utf8');
const schema = readFileSync(SCHEMA, 'utf8');
const migration = readFileSync(MIGRATION, 'utf8');
const showcases = readFileSync(SHOWCASES, 'utf8');

describe('未成年人授权完整闭环', () => {
  it('授权是一等公民：独立的表、模型与流水', () => {
    expect(migration).toMatch(/CREATE TABLE IF NOT EXISTS v2_consent_records/);
    expect(migration).toMatch(/CREATE TABLE IF NOT EXISTS v2_consent_events/);
    expect(schema).toMatch(/model V2ConsentRecord/);
    expect(schema).toMatch(/model V2ConsentEvent/);
    expect(schema).toMatch(/@@map\("v2_consent_records"\)/);
    expect(schema).toMatch(/@@map\("v2_consent_events"\)/);
    // 授权挂在学生上，不是挂在某条成果上
    expect(schema).toMatch(/studentId\s+String\s+@map\("student_id"\)/);
  });

  it('家长可凭一次性链接免账号签署与撤回', () => {
    expect(migration).toMatch(/access_token\s+varchar\(48\) UNIQUE/);
    expect(schema).toMatch(/accessToken\s+String\?\s+@unique/);
    // 家长端接口标了 @Public
    expect(controller).toMatch(/@Public\(\)/);
    expect(controller).toMatch(/@Get\("public\/:token"\)/);
    expect(controller).toMatch(/@Post\("public\/:token\/sign"\)/);
    expect(controller).toMatch(/@Post\("public\/:token\/revoke"\)/);
    // 签署留痕：签名文本 + 时间 + 签署人
    expect(service).toMatch(/signature_text/);
    expect(service).toMatch(/signed_at = now\(\)/);
    expect(service).toMatch(/signed_by/);
  });

  it('批量核验：单条失败不影响其它条', () => {
    expect(service).toMatch(/async batchVerify/);
    expect(service).toMatch(/skipped\.push/);
    expect(service).toMatch(/succeeded \+= 1/);
    // 单条用 try/catch 或逐条判断，不整体回滚
    expect(service).toMatch(/for \(const id of ids\)/);
  });

  it('撤回后自动收回该学生名下已对外公开的成果（核心闭环）', () => {
    expect(service).toMatch(/async hidePublicContent/);
    // 收回：可见性改回校内 + 状态改为待审，不删数据
    expect(service).toMatch(/visibility = 'school_only'/);
    expect(service).toMatch(/status = 'pending_review'/);
    // 不删成果
    expect(service).not.toMatch(/DELETE FROM showcases/);
    // 同步成果侧的授权状态
    expect(service).toMatch(/refreshShowcaseConsent/);
    // 必须实算：范围里没有 public 的授权不能让成果对外公开
    expect(service).toMatch(/'public' = ANY\(string_to_array\(scope, ','\)\)/);
    // 撤回与到期都走同一条收回路径
    expect(service).toMatch(/hidePublicContent\(studentId, "家长撤回授权", str\(row\.id\)\)/);
    expect(service).toMatch(/hidePublicContent\(studentId, "授权到期自动失效", id\)/);
    // 「内容被收回」必须记在触发它的那条授权上，
    // 不能用 ORDER BY created_at DESC LIMIT 1 去猜（会挂到别的授权上）
    expect(service).toMatch(/hidePublicContent\(studentId: string, reason: string, consentId\?: string\)/);
    expect(service).not.toMatch(/FROM v2_consent_records[\s\S]{0,200}ORDER BY created_at DESC LIMIT 1/);
  });

  it('到期自动失效并提醒，且提醒一天只发一次', () => {
    expect(service).toMatch(/@Cron\("10 8 \* \* \*"/);
    expect(service).toMatch(/async scanExpiry/);
    expect(service).toMatch(/interval '30 days'/);
    expect(service).toMatch(/status = 'expired'/);
    // 去重：同一条授权一天只提醒一次
    expect(service).toMatch(/event = 'reminder_sent'/);
    expect(service).toMatch(/created_at > now\(\) - interval '1 day'/);
  });

  it('授权范围受控，public 必须显式出现', () => {
    expect(service).toMatch(/CONSENT_SCOPES = \["school", "public", "photo"\]/);
    // school 是底线，自动补上
    expect(service).toMatch(/out\.add\("school"\)/);
    // 数据库层也有约束
    expect(migration).toMatch(/v2_consent_records_scope_check/);
    expect(migration).toMatch(/school\|public\|photo/);
    // 状态受控
    expect(migration).toMatch(/v2_consent_records_status_check/);
  });

  it('不收集家长身份证号等敏感信息', () => {
    const consentCols = migration.slice(
      migration.indexOf('CREATE TABLE IF NOT EXISTS v2_consent_records'),
      migration.indexOf('CREATE TABLE IF NOT EXISTS v2_consent_events'),
    );
    expect(consentCols).not.toMatch(/id_card|id_number|identity/);
    expect(consentCols).toMatch(/guardian_name/);
    expect(consentCols).toMatch(/guardian_relation/);
    expect(consentCols).toMatch(/guardian_contact/);
  });

  it('成果侧仍按授权状态把关（未核验不外网公开）', () => {
    // 公开详情页与公开列表都按 consent_status 过滤，这套口径不能被破坏
    expect(showcases).toMatch(/row\.containsMinors && row\.consentStatus !== "verified"/);
    expect(showcases).toMatch(/含未成年人且授权未核验，不得公开/);
  });

  it('家长端接口不泄露他人数据', () => {
    // 公开视图只返回这一个孩子的信息
    expect(service).toMatch(/WHERE c\.access_token = \$\{token\} AND c\.deleted_at IS NULL/);
    // 学生端看不到监护人联系方式与内部备注
    expect(service).toMatch(/guardian_contact: studentView \? null/);
    expect(service).toMatch(/verify_note: studentView \? null/);
  });
});
