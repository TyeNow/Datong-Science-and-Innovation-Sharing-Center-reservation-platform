import { FunnelService } from '../../src/modules/v2/funnel.service';

/**
 * V2.1 · 转化漏斗口径契约测试
 *
 * 背景：漏斗的第一版把「审核通过」写成 `status = 'approved'`。
 * 但预约通过后如果实验时段结束，生命周期函数会把它刷成 'expired'；
 * 被取消也会转 'cancelled'。那些预约**确实通过过审核**，
 * 却因为当前状态变了就从漏斗里消失 —— 于是漏斗显示
 * 「审核通过的人比提交的人少一大截」，一个纯属假象的流失。
 *
 * 漏斗要回答的是"多少人走过了这一环"，所以必须按曾通过的痕迹统计。
 * 这里锁住这个口径，防止以后又被改回按当前状态统计。
 */
describe('转化漏斗 · 环节口径', () => {
  function svcWithSql() {
    const sqls: string[] = [];
    const values: unknown[] = [];
    const prisma = {
      $queryRaw: async (sql: { strings: string[]; values: unknown[] }) => {
        sqls.push(sql.strings.join(' '));
        values.push(...(sql.values ?? []));
        return [];
      },
    } as never;
    return { svc: new FunnelService(prisma), sqls, values };
  }

  const actor = { id: '00000000-0000-4000-8000-000000000000', role: 'admin', name: '管理员' } as never;

  it('「审核通过」按曾通过的痕迹统计，而不是当前 status', async () => {
    const { svc, sqls } = svcWithSql();
    await svc.funnel(actor, {});
    const all = sqls.join('\n');
    // 通过环要用事件表痕迹 + 已通过后的状态集合
    expect(all).toContain("to_status = 'approved'");
    expect(all).toContain("'approved','completed','expired'");
    // 不能再出现裸的 status = 'approved' 统计
    expect(all).not.toMatch(/WHERE status = 'approved'\)\s+AS approved/);
  });

  it('漏斗六环顺序与标签固定（前端面板按 key 取值）', async () => {
    const { svc, sqls } = svcWithSql();
    await svc.funnel(actor, {});
    const all = sqls.join('\n');
    for (const key of ['submitted', 'approved', 'session_opened', 'checked_in', 'archived', 'reported']) {
      expect(all).toContain(key);
    }
  });

  it('漏斗不做跨学生比较：学生强制只看自己', async () => {
    const { svc, values } = svcWithSql();
    const student = { id: '11111111-1111-4111-8111-111111111111', role: 'student', name: '张三' } as never;
    await svc.funnel(student, { student_id: '22222222-2222-4222-8222-222222222222' });
    // 学生 id 是绑定参数（不进 SQL 文本），所以查 values
    expect(values).toContain('11111111-1111-4111-8111-111111111111');
    expect(values).not.toContain('22222222-2222-4222-8222-222222222222');
  });

  it('管理员可按学生过滤，且 UUID 格式非法时直接拒绝', async () => {
    const { svc } = svcWithSql();
    await expect(svc.funnel(actor, { student_id: 'not-a-uuid' })).rejects.toThrow();
  });

  it('耗时用中位数而不是平均值（避免个别极端值带偏）', async () => {
    const { svc, sqls } = svcWithSql();
    await svc.funnel(actor, {});
    const all = sqls.join('\n');
    expect(all).toContain('percentile_cont(0.5)');
    expect(all).not.toContain('avg(');
  });

  it('月度趋势不引用外层未分组的列（Postgres 42803）', async () => {
    const { svc, sqls } = svcWithSql();
    await svc.funnel(actor, {});
    const all = sqls.join('\n');
    // 归档数用派生表 JOIN，不用「相关子查询里引用外层 r.created_at」，
    // 那种写法在 GROUP BY 场景下会被 Postgres 判成 42803。
    expect(all).toContain('monthly_sessions');
    expect(all).not.toMatch(/date_trunc\('month',\s*s\.created_at\)\s*=\s*date_trunc\('month',\s*r\.created_at\)/);
    // 派生表的月份键要出现在 JOIN 条件里
    expect(all).toMatch(/ON ms\.month\s*=\s*date_trunc\('month',\s*r\.created_at\)/);
  });
});
