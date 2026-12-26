/**
 * 全站端到端业务不变量（点对点排查方法论固化）
 *
 * 背景：多轮线上点对点排查发现的核心缺陷，往往不是单个模块内部逻辑错误，
 * 而是「跨模块的整体约束」被破坏——例如某个新写入口忘记接归档守卫、
 * 某个列表接口漏加软删过滤、后台日历链接改回了实验室路径。
 * 这类问题单模块测试看不到，只有站在全站视角做交叉断言才能锁住。
 *
 * 本套件读取多个源文件做交叉断言，离线可跑、零数据风险、可入 CI，
 * 作为点对点排查成果的长期回归门禁。
 */
import { readFileSync } from 'fs';
import { join } from 'path';

const ROOT = join(__dirname, '..', '..');
const API = join(ROOT, 'src');
const WEB = join(ROOT, '..', 'web', 'src');

function read(...parts: string[]): string {
  return readFileSync(join(API, ...parts), 'utf-8');
}
function readWeb(...parts: string[]): string {
  return readFileSync(join(WEB, ...parts), 'utf-8');
}

describe('E2E 业务不变量 · 学年归档只读全入口覆盖', () => {
  const v2Services = [
    'v2/v2.service.ts',
    'v2/v2-ext.service.ts',
    'v2/growth-suite.service.ts',
    'v2/minor-consent.service.ts',
    'v2/project-lifecycle.service.ts',
    'v2/growth-pipeline.service.ts',
  ];

  it('所有持有归档守卫的 service 都以可选方式注入（不破坏单测手动实例化）', () => {
    for (const f of v2Services) {
      const src = read('modules', f);
      expect(src).toMatch(/@Optional\(\)\s+private readonly yearGuard\?: YearArchiveGuard/);
    }
  });

  it('核心写入型 service 均实际调用了守卫调用器（而非仅声明注入）', () => {
    const mustCall = [
      'v2/v2.service.ts',
      'v2/v2-ext.service.ts',
      'v2/growth-suite.service.ts',
      'v2/minor-consent.service.ts',
      'v2/growth-pipeline.service.ts',
    ];
    for (const f of mustCall) {
      const src = read('modules', f);
      const hasGuardCall =
        /assertYearWritable\(|assertProjectYearWritable\(|assertEntityYearWritable\(/.test(src);
      expect(hasGuardCall).toBe(true);
    }
  });

  it('YearArchiveGuard 注册进 V2Module 的 providers 与 exports', () => {
    const mod = read('modules', 'v2', 'v2.module.ts');
    const providers = mod.match(/providers:\s*\[([\s\S]*?)\]/)?.[1] ?? '';
    const exportsBlock = mod.match(/exports:\s*\[([\s\S]*?)\]/)?.[1] ?? '';
    expect(providers).toContain('YearArchiveGuard');
    expect(exportsBlock).toContain('YearArchiveGuard');
  });

  it('只读导出/公开查看入口不得误加写入守卫', () => {
    const suite = read('modules', 'v2', 'growth-suite.service.ts');
    const consent = read('modules', 'v2', 'minor-consent.service.ts');
    const exportBlock = suite.match(/async exportGrowth\([\s\S]{0,400}/)?.[0] ?? '';
    const publicBlock = consent.match(/async publicView\([\s\S]{0,400}/)?.[0] ?? '';
    expect(exportBlock).not.toMatch(/assertYearWritable|assertEntityYearWritable/);
    expect(publicBlock).not.toMatch(/assertYearWritable|assertEntityYearWritable/);
  });
});

describe('E2E 业务不变量 · 软删除过滤跨模块一致', () => {
  it('历史修复的软删模块源码中均保留 deleted_at/deletedAt 过滤', () => {
    const cases: Array<[string, RegExp]> = [
      ['modules/feedback/feedback.service.ts', /deletedAt:\s*null/],
      ['modules/enrollments/enrollments.service.ts', /deletedAt:\s*null/],
      ['modules/reconcile/reconcile.service.ts', /deleted_at IS NULL|deletedAt:\s*null/],
      ['modules/exports/exports.service.ts', /deleted_at IS NULL|deletedAt:\s*null/],
      ['modules/mail/mail-reminder.service.ts', /deleted_at IS NULL|deletedAt:\s*null/],
    ];
    for (const [rel, re] of cases) {
      expect(re.test(read(rel))).toBe(true);
    }
  });

  it('V2 用户映射对已删除用户视为不存在', () => {
    const src = read('modules', 'v2', 'v2.service.ts');
    const m = src.match(/private async userMap[\s\S]*?\n {2}}\n\n {2}private async activeRubric/);
    expect(m).not.toBeNull();
    expect(m![0]).toMatch(/deletedAt:\s*null/);
  });
});

describe('E2E 业务不变量 · 权限与状态机边界', () => {
  it('成果证据读接口执行归属校验', () => {
    const src = read('modules', 'v2', 'growth-suite.service.ts');
    expect(src).toContain('assertShowcaseOwner');
  });

  it('学年归档/解冻仅对教师与管理员开放（学生被 assertStaff 拦截）', () => {
    const src = read('modules', 'v2', 'growth-suite.service.ts');
    for (const method of ['archiveYear', 'restoreYear']) {
      const block = src.match(new RegExp(`async ${method}\\([\\s\\S]{0,200}?assertStaff\\(actor,`));
      expect(block).not.toBeNull();
    }
  });

  it('授权状态机只允许从 signed/pending 驳回，禁止非法回退', () => {
    const src = read('modules', 'v2', 'minor-consent.service.ts');
    expect(src).toMatch(/row\.status !== ["']signed["'] && row\.status !== ["']pending["']/);
  });

  it('器材部分归还走事务并锁行，防止超额归还', () => {
    const src = read('modules', 'equipment', 'equipment-loan.service.ts');
    expect(src).toContain('$transaction');
    expect(src).toMatch(/FOR UPDATE/);
  });
});

describe('E2E 业务不变量 · 冲突日历三角色可达与入口正确', () => {
  it('冲突日历控制器不误加 @Roles（学生/教师/实验员共用）', () => {
    const src = read('modules', 'v2', 'conflict-calendar.controller.ts');
    expect(src).not.toContain('@Roles');
  });

  it('日历矩阵接口与元数据接口均已注册', () => {
    const src = read('modules', 'v2', 'conflict-calendar.controller.ts');
    expect(src).toMatch(/conflict-calendar\/meta|['"]meta['"]/);
    expect(src).toMatch(/conflict-calendar\/matrix|['"]matrix['"]/);
  });

  it('后台「查看日历/打开冲突日历」入口改为打开弹窗，不再跳实验室', () => {
    const src = readWeb('pages', 'admin', 'AdminHomePage.tsx');
    expect(src).toContain('ConflictCalendarModal');
    expect(src).toContain('setCalendarOpen');
    expect(src).not.toContain('to="/admin/labs"');
  });

  it('三角色共享的日历启动器与前端服务文件齐备', () => {
    // 文件存在即视为入口产物未被误删（读取成功即通过）
    expect(readWeb('components', 'ConflictCalendarLauncher.tsx')).toContain('ConflictCalendarModal');
    expect(readWeb('services', 'conflict-calendar.ts')).toContain('matrix');
  });
});
