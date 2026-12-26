/**
 * V2.6.8 · 教师回收站权限契约
 *
 * 口径：教师有独立回收站，但只能看到 / 恢复自己删除的记录；
 * 管理员仍看全量，学生仍是「自己删除 + 7 天内」。
 *
 * 这里直接拿真 RecycleBinService 跑假 Prisma，验证 SQL 过滤条件与恢复守卫，
 * 避免只靠源码字符串断言漏掉条件拼接错误。
 */
import { RecycleBinService } from '../../src/modules/recycle-bin/recycle-bin.service';
import { AuthUser } from '../../src/common/guards/auth.types';

const TEACHER: AuthUser = {
  id: '11111111-1111-1111-1111-111111111111',
  role: 'teacher',
  name: '老师甲',
  tokenVer: 1,
  mustChangePassword: false,
} as AuthUser;

const OTHER_TEACHER_ID = '22222222-2222-2222-2222-222222222222';
const ADMIN: AuthUser = {
  id: '33333333-3333-3333-3333-333333333333',
  role: 'admin',
  name: '管理员',
  tokenVer: 1,
  mustChangePassword: false,
} as AuthUser;
const STUDENT: AuthUser = {
  id: '44444444-4444-4444-4444-444444444444',
  role: 'student',
  name: '学生甲',
  tokenVer: 1,
  mustChangePassword: false,
} as AuthUser;

type Row = Record<string, unknown>;

function makePrisma(rows: Row[] = []) {
  const calls: Array<{ op: string; sql: unknown }> = [];
  const executeRaw = async (sql: unknown) => {
    calls.push({ op: 'executeRaw', sql });
    return 1;
  };
  return {
    calls,
    prisma: {
      $queryRaw: async (sql: unknown) => {
        calls.push({ op: 'queryRaw', sql });
        return rows;
      },
      $executeRaw: executeRaw,
      $transaction: async (arg: unknown) => {
        if (Array.isArray(arg)) {
          for (const p of arg) await p;
          return [];
        }
        await (arg as (tx: { $executeRaw: typeof executeRaw }) => Promise<unknown>)({
          $executeRaw: executeRaw,
        });
        return [];
      },
    },
  };
}

function sqlSnapshot(sql: unknown): { strings: string[]; values: unknown[] } {
  const s = sql as { strings?: readonly string[]; values?: unknown[] };
  return { strings: [...(s.strings ?? [])], values: [...(s.values ?? [])] };
}

/** SELECT 里本来就会投影 actor_id / expires_at，权限条件只看 WHERE 段。 */
function whereClause(sql: unknown): string {
  const text = sqlSnapshot(sql).strings.join(' ');
  const at = text.indexOf('WHERE restored_at IS NULL');
  return at >= 0 ? text.slice(at) : text;
}

describe('教师回收站 · 列表范围', () => {
  it('教师只能列出自己删除的记录，且不套用学生的 7 天窗口', async () => {
    const { prisma, calls } = makePrisma();
    const svc = new RecycleBinService(prisma as never);

    const res = await svc.list(TEACHER, {});

    const query = calls.find((c) => c.op === 'queryRaw');
    const sql = sqlSnapshot(query?.sql);
    const where = whereClause(query?.sql);
    expect(where).toContain('AND actor_id');
    expect(sql.values).toContain(TEACHER.id);
    expect(where).not.toContain('deleted_at > now()');
    expect(where).not.toContain('STUDENT_RESTORE_DAYS');
    expect(res.actor_scope).toBe('self');
    expect(res.teacher_scope).toBe(true);
  });

  it('管理员仍看全量回收站，不被 actor_id 限制', async () => {
    const { prisma, calls } = makePrisma();
    const svc = new RecycleBinService(prisma as never);

    const res = await svc.list(ADMIN, {});

    const query = calls.find((c) => c.op === 'queryRaw');
    const sql = sqlSnapshot(query?.sql);
    const where = whereClause(query?.sql);
    expect(where).not.toContain('AND actor_id');
    expect(sql.values).not.toContain(ADMIN.id);
    expect(res.actor_scope).toBe('all');
    expect(res.teacher_scope).toBe(false);
  });

  it('学生仍只看自己删除且 7 天内的记录', async () => {
    const { prisma, calls } = makePrisma();
    const svc = new RecycleBinService(prisma as never);

    const res = await svc.list(STUDENT, {});

    const query = calls.find((c) => c.op === 'queryRaw');
    const sql = sqlSnapshot(query?.sql);
    expect(sql.values).toContain(STUDENT.id);
    expect(sql.values).toContain(7);
    expect(res.actor_scope).toBe('self');
    expect(res.student_scope).toBe(true);
  });
});

describe('教师回收站 · 恢复守卫', () => {
  const deletedLongAgo = new Date(Date.now() - 100 * 86400000);

  it('教师不能恢复别人删除的记录', async () => {
    const { prisma } = makePrisma([{
      id: 'rec-1',
      module: 'showcases',
      resource_id: 'res-1',
      actor_id: OTHER_TEACHER_ID,
      deleted_at: deletedLongAgo,
    }]);
    const svc = new RecycleBinService(prisma as never);

    await expect(svc.restore(TEACHER, 'rec-1')).rejects.toMatchObject({ httpStatus: 403 });
  });

  it('教师可以恢复自己删除的记录，不受 7 天窗口限制', async () => {
    const { prisma, calls } = makePrisma([{
      id: 'rec-2',
      module: 'showcases',
      resource_id: 'res-2',
      actor_id: TEACHER.id,
      deleted_at: deletedLongAgo,
    }]);
    const svc = new RecycleBinService(prisma as never);

    await expect(svc.restore(TEACHER, 'rec-2')).resolves.toEqual({ ok: true });
    expect(calls.some((c) => c.op === 'executeRaw')).toBe(true);
  });

  it('管理员可恢复任意人删除的记录', async () => {
    const { prisma, calls } = makePrisma([{
      id: 'rec-3',
      module: 'showcases',
      resource_id: 'res-3',
      actor_id: OTHER_TEACHER_ID,
      deleted_at: deletedLongAgo,
    }]);
    const svc = new RecycleBinService(prisma as never);

    await expect(svc.restore(ADMIN, 'rec-3')).resolves.toEqual({ ok: true });
    expect(calls.some((c) => c.op === 'executeRaw')).toBe(true);
  });
});
