import { readFileSync } from 'fs';
import { YearArchiveGuard, assertYearWritable, assertProjectYearWritable } from '../../src/modules/v2/year-archive.guard';

/**
 * V2.9.2 · 学年归档只读守卫单测
 * 锁住四件事：
 *  1) 归档学年写入被拒（40912）；
 *  2) 已解冻 / 无记录 / 空学年放行；
 *  3) 按 project_id 反查学年后校验；
 *  4) 可空调用器在单测（守卫未注入）场景放行，不破坏既有单测。
 */

function makePrisma(rowsByCall: unknown[][]) {
  let i = 0;
  return {
    $queryRaw: jest.fn(async () => rowsByCall[i++] ?? []),
  } as never;
}

describe('V2.9.2 YearArchiveGuard', () => {
  it('assertWritable: 归档学年抛 40912 冲突', async () => {
    const guard = new YearArchiveGuard(makePrisma([[{ school_year: '2024-2025' }]]));
    await expect(guard.assertWritable('2024-2025')).rejects.toMatchObject({ code: 40912 });
  });

  it('assertWritable: 已解冻 / 无归档记录放行', async () => {
    const guard = new YearArchiveGuard(makePrisma([[]]));
    await expect(guard.assertWritable('2025-2026')).resolves.toBeUndefined();
  });

  it('assertWritable: 空学年（未限定）直接放行且不查库', async () => {
    const prisma = makePrisma([[]]) as { $queryRaw: jest.Mock };
    const guard = new YearArchiveGuard(prisma as never);
    await expect(guard.assertWritable(undefined, null, '')).resolves.toBeUndefined();
    expect(prisma.$queryRaw).not.toHaveBeenCalled();
  });

  it('assertWritable: 多学年任一归档即拒绝', async () => {
    const guard = new YearArchiveGuard(makePrisma([[{ school_year: '2023-2024' }]]));
    await expect(guard.assertWritable('2025-2026', '2023-2024')).rejects.toMatchObject({ code: 40912 });
  });

  it('assertProjectWritable: 反查项目学年后校验', async () => {
    const guard = new YearArchiveGuard(
      makePrisma([[{ school_year: '2024-2025' }], [{ school_year: '2024-2025' }]]),
    );
    await expect(guard.assertProjectWritable('proj-1')).rejects.toMatchObject({ code: 40912 });
  });

  it('可空调用器: 守卫未注入时放行（兼容既有 new Service 单测）', async () => {
    await expect(assertYearWritable(undefined, '2024-2025')).resolves.toBeUndefined();
    await expect(assertProjectYearWritable(undefined, 'proj-1')).resolves.toBeUndefined();
  });
});

describe('V2.9.2 归档守卫接线契约', () => {
  const files = [
    'src/modules/v2/v2.service.ts',
    'src/modules/v2/v2-ext.service.ts',
    'src/modules/v2/growth-suite.service.ts',
    'src/modules/v2/minor-consent.service.ts',
    'src/modules/v2/project-lifecycle.service.ts',
  ];
  const module = readFileSync('src/modules/v2/v2.module.ts', 'utf8');

  it('YearArchiveGuard 已注册到 v2.module', () => {
    expect(module).toContain('YearArchiveGuard');
  });

  it('核心写入 service 均已导入并持有可选守卫', () => {
    for (const f of files) {
      const src = readFileSync(f, 'utf8');
      expect(src).toContain('YearArchiveGuard');
      expect(src).toMatch(/yearGuard\??\s*:/);
    }
  });
});
