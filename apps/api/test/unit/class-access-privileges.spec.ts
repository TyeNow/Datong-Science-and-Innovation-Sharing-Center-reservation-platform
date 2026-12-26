/**
 * V2.6.4 · 班级权限收敛（回归）
 *
 * 这组用例对着三个真实的越权口子：
 *   1) 班级画像 listClasses 以前直接 GROUP BY class_name 返回全校所有班，
 *      任何教师都能拿到全校班级清单；
 *   2) 班级画像 classPortrait 以前不校验目标班级归属，
 *      任何教师改一下 class_name 参数就能看别班的学生明细；
 *   3) 班级共建 cobuildList 以前不按角色区分，全校共建对任何教师全量可见。
 *
 * 另外把「教师首次改密必须选班级」这条业务链路也锁住：
 * 老师第一次登录会被 PasswordChangeGuard 拦到改密页，
 * 这条路径是老师第一次选班级的主入口，选不选必须在这里定下来。
 */
import * as bcrypt from 'bcryptjs';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { AuthService } from '../../src/modules/auth/auth.service';
import { ChangePasswordDto } from '../../src/modules/auth/dto/login.dto';
import { PasswordChangeGuard } from '../../src/common/guards/password-change.guard';
import { ClassRegistryService } from '../../src/modules/classes/classes.service';
import { ClassPortraitService } from '../../src/modules/v2/class-portrait.service';
import { V2ExtService } from '../../src/modules/v2/v2-ext.service';
import { AuthUser } from '../../src/common/guards/auth.types';

const CLASS_A = 'aaaaaaaa-1111-4111-8111-aaaaaaaaaaaa';
const CLASS_B = 'bbbbbbbb-2222-4222-8222-bbbbbbbbbbbb';
const TEACHER_A = '11111111-1111-4111-8111-111111111111';
const TEACHER_B = '22222222-2222-4222-8222-222222222222';
const ADMIN = '33333333-3333-4333-8333-333333333333';
const STUDENT = '44444444-4444-4444-8444-444444444444';

const TEACHER: AuthUser = {
  id: TEACHER_A,
  role: 'teacher',
  name: '老师甲',
  tokenVer: 1,
  mustChangePassword: true,
} as AuthUser;

const OTHER_TEACHER: AuthUser = {
  id: TEACHER_B,
  role: 'teacher',
  name: '老师乙',
  tokenVer: 1,
  mustChangePassword: false,
} as AuthUser;

const ADMIN_USER: AuthUser = {
  id: ADMIN,
  role: 'admin',
  name: '管理员',
  tokenVer: 1,
  mustChangePassword: false,
} as AuthUser;

const STUDENT_USER: AuthUser = {
  id: STUDENT,
  role: 'student',
  name: '学生甲',
  tokenVer: 1,
  mustChangePassword: false,
} as AuthUser;

type Bag = Record<string, unknown>;

/** 假 Prisma：能记录调用与裸 SQL，便于断言「被拒时一条查询都没发」。 */
function makePrismaStub(opts: {
  classes?: Bag;
  teacherClasses?: Bag;
  users?: Bag;
  queryRows?: unknown[][];
} = {}) {
  const rawQueries: unknown[] = [];
  let q = 0;
  const prisma: Record<string, unknown> = {};
  prisma.$transaction = async (fn: (tx: unknown) => Promise<unknown>) => fn(prisma);
  prisma.$queryRaw = async (sql: unknown) => {
    rawQueries.push(sql);
    const rows = opts.queryRows?.[q] ?? [];
    q += 1;
    return rows;
  };
  prisma.$executeRaw = async () => 1;
  const model = (name: string, bag?: Bag) =>
    new Proxy(
      {},
      {
        get(_target, op: string) {
          return async (args: unknown) => {
            const impl = bag?.[op];
            if (typeof impl === 'function') return (impl as (a: unknown) => unknown)(args);
            if (impl !== undefined) return impl;
            if (op === 'findFirst') return null;
            if (op === 'findMany') return [];
            if (op === 'count') return 0;
            return { count: 0 };
          };
        },
      },
    );
  prisma.class = model('class', opts.classes);
  prisma.teacherClass = model('teacherClass', opts.teacherClasses);
  prisma.user = model('user', opts.users);
  prisma.auditLog = model('auditLog');
  return { prisma, rawQueries };
}

function makeRegistry(prisma: unknown): ClassRegistryService {
  return new ClassRegistryService(prisma as never, { write: async () => ({}) } as never);
}

/** 把 Prisma.Sql 还原成可读文本 + 参数。 */
function sqlOf(sql: unknown): { text: string; values: unknown[] } {
  const s = sql as { strings: string[]; values: unknown[] };
  return { text: s.strings.join(" "), values: s.values };
}

async function expectRejection(
  p: Promise<unknown>,
  httpStatus: number,
  message?: string,
): Promise<void> {
  let err: unknown = null;
  try {
    await p;
  } catch (e) {
    err = e;
  }
  expect(err).toBeTruthy();
  expect(err).toMatchObject({ httpStatus });
  if (message) expect((err as Error).message).toContain(message);
}

const teacherRow = (classId: string, name: string) => ({
  classId,
  confirmedAt: null,
  class: { name, id: classId, grade: '高一', schoolYear: '2026-2027', sortNo: 1 },
});

/**
 * 按 teacher_id 过滤的归属桩。
 *
 * 不按 id 过滤的话，两个老师会共用同一批归属，「老师 A 看不到老师 B 的班」
 * 这条断言就形同虚设 —— 桩太宽松，测试就骗自己。
 */
function teacherClassesOf(map: Record<string, Array<{ classId: string; name: string }>>) {
  return {
    findMany: async (args: unknown) => {
      const where = (args as { where?: { teacherId?: string } }).where ?? {};
      const rows = map[where.teacherId ?? ""] ?? [];
      return rows.map((r) => teacherRow(r.classId, r.name));
    },
  };
}

describe('班级成长画像 · 教师只能看自己带的班', () => {
  it('教师看不到别班的画像', async () => {
    const { prisma, rawQueries } = makePrismaStub({
      teacherClasses: teacherClassesOf({ [TEACHER_A]: [{ classId: CLASS_A, name: '高一五班' }] }),
    });
    const portrait = new ClassPortraitService(prisma as never, makeRegistry(prisma));

    await expectRejection(
      portrait.classPortrait(TEACHER, { class_name: '高二三班' }),
      403,
      '只能查看自己所带班级的成长画像',
    );
    // 关键断言：被拒时一条画像查询都没发出去（没顺手把别班数据读出来再拒绝）
    expect(rawQueries).toHaveLength(0);
  });

  it('教师能看自己带的班的画像', async () => {
    const { prisma, rawQueries } = makePrismaStub({
      teacherClasses: teacherClassesOf({ [TEACHER_A]: [{ classId: CLASS_A, name: '高一五班' }] }),
    });
    const portrait = new ClassPortraitService(prisma as never, makeRegistry(prisma));

    const res = await portrait.classPortrait(TEACHER, { class_name: '高一五班' });
    expect(res.class_name).toBe('高一五班');
    expect(res.scope).toBe('class');
    expect(rawQueries.length).toBeGreaterThan(0);
  });

  it('班级列表对教师只返回自己带的班', async () => {
    const { prisma, rawQueries } = makePrismaStub({
      teacherClasses: teacherClassesOf({ [TEACHER_A]: [{ classId: CLASS_A, name: '高一五班' }] }),
    });
    const portrait = new ClassPortraitService(prisma as never, makeRegistry(prisma));

    await portrait.listClasses(TEACHER, {});
    const { text, values } = sqlOf(rawQueries[0]);
    expect(text).toContain('class_name IN');
    expect(values).toContain('高一五班');
  });

  it('教师一个班都不带时，班级列表直接为空', async () => {
    const { prisma, rawQueries } = makePrismaStub({
      teacherClasses: teacherClassesOf({}),
    });
    const portrait = new ClassPortraitService(prisma as never, makeRegistry(prisma));

    const res = await portrait.listClasses(TEACHER, {});
    expect(res.items).toEqual([]);
    expect(rawQueries).toHaveLength(0);
  });

  it('管理员的班级列表不做班级过滤', async () => {
    const { prisma, rawQueries } = makePrismaStub();
    const portrait = new ClassPortraitService(prisma as never, makeRegistry(prisma));

    await portrait.listClasses(ADMIN_USER, {});
    const { text } = sqlOf(rawQueries[0]);
    expect(text).not.toContain('class_name IN');
  });

  it('教师查学生位置时也越不了权', async () => {
    const { prisma } = makePrismaStub({
      teacherClasses: teacherClassesOf({ [TEACHER_A]: [{ classId: CLASS_A, name: '高一五班' }] }),
      // 学生所在的班：高二三班 —— 老师甲没带这个班
      queryRows: [[{ class_name: '高二三班' }]],
    });
    const portrait = new ClassPortraitService(prisma as never, makeRegistry(prisma));

    await expectRejection(
      portrait.studentPosition(TEACHER, { student_id: STUDENT }),
      403,
      '只能查看自己所带班级学生的位置',
    );
  });
});

describe('班级共建 · 按教师班级过滤', () => {
  it('教师只看得到自己带的班 + 自己发的', async () => {
    const { prisma, rawQueries } = makePrismaStub({
      teacherClasses: teacherClassesOf({ [TEACHER_A]: [{ classId: CLASS_A, name: '高一五班' }] }),
    });
    const ext = new V2ExtService(prisma as never, makeRegistry(prisma));

    await ext.cobuildList(TEACHER, {});
    const { text, values } = sqlOf(rawQueries[0]);
    expect(text).toContain('c.class_name IN');
    expect(text).toContain('c.author_id=');
    expect(values).toContain('高一五班');
  });

  it('教师一个班都不带时只能看自己发的', async () => {
    const { prisma, rawQueries } = makePrismaStub({
      teacherClasses: teacherClassesOf({}),
    });
    const ext = new V2ExtService(prisma as never, makeRegistry(prisma));

    await ext.cobuildList(TEACHER, {});
    const { text } = sqlOf(rawQueries[0]);
    expect(text).not.toContain('c.class_name IN');
    expect(text).toContain('c.author_id=');
  });

  it('管理员看全校共建，不加班级过滤', async () => {
    const { prisma, rawQueries } = makePrismaStub();
    const ext = new V2ExtService(prisma as never, makeRegistry(prisma));

    await ext.cobuildList(ADMIN_USER, {});
    const { text } = sqlOf(rawQueries[0]);
    expect(text).not.toContain('c.class_name IN');
  });
});

describe('教师首次改密 · 必须把任教班级定下来', () => {
  const OLD_PASSWORD = 'oldpass123';
  const PASSWORD_HASH = bcrypt.hashSync(OLD_PASSWORD, 10);

  function makeAuth(opts: {
    teacherClassRows?: Array<{ classId: string; confirmedAt: Date | null }>;
    role?: string;
  }) {
    const bumped: unknown[] = [];
    const upserted: unknown[] = [];
    const userUpdates: unknown[] = [];
    const { prisma } = makePrismaStub({
      classes: { findMany: async () => [{ id: CLASS_A }] },
      users: {
        findFirst: async () => ({
          id: TEACHER_A,
          name: '老师甲',
          role: opts.role ?? 'teacher',
        }),
        update: async (args: unknown) => {
          userUpdates.push(args);
          return {};
        },
      },
      teacherClasses: {
        findMany: async () => opts.teacherClassRows ?? [],
        upsert: async (args: unknown) => {
          upserted.push(args);
          return {};
        },
      },
    });
    const repo = {
      findById: async () => ({
        id: TEACHER_A,
        principal: 'teacher-a',
        name: '老师甲',
        role: opts.role ?? 'teacher',
        passwordHash: PASSWORD_HASH,
        mustChangePassword: true,
        tokenVer: 1,
        status: 'active',
        approvalStatus: 'approved',
      }),
      bumpTokenAndPassword: async (...args: unknown[]) => {
        bumped.push(args);
        return {};
      },
    };
    const registry = makeRegistry(prisma);
    const service = new AuthService(
      repo as never,
      {} as never,
      {} as never,
      prisma as never,
      registry,
    );
    return { service, bumped, upserted, userUpdates };
  }

  it('教师没有归属记录且没选班级 → 400', async () => {
    const { service, bumped } = makeAuth({ teacherClassRows: [] });

    await expectRejection(
      service.changePassword(TEACHER, {
        old_password: OLD_PASSWORD,
        new_password: 'newpass123',
      }),
      400,
      '请先选择您任教的班级',
    );
    // 密码也不能改：没选班就不放行
    expect(bumped).toHaveLength(0);
  });

  it('教师选了班级 → 改密成功且归属写入待确认状态', async () => {
    const { service, bumped, upserted } = makeAuth({ teacherClassRows: [] });

    const res = await service.changePassword(TEACHER, {
      old_password: OLD_PASSWORD,
      new_password: 'newpass123',
      class_ids: [CLASS_A],
    });
    expect(res.ok).toBe(true);
    expect(bumped).toHaveLength(1);
    const upsert = upserted[0] as { create: { classId: string } };
    expect(upsert.create.classId).toBe(CLASS_A);
  });

  it('管理员已指派归属时，老师的提交被忽略并给提示', async () => {
    const { service, upserted } = makeAuth({
      teacherClassRows: [{ classId: CLASS_A, confirmedAt: null }],
    });

    const res = await service.changePassword(TEACHER, {
      old_password: OLD_PASSWORD,
      new_password: 'newpass123',
      class_ids: [CLASS_B],
    });
    expect(res.ok).toBe(true);
    expect((res as { message?: string }).message).toContain('未生效');
    // 老师的提交没有写进库
    expect(upserted).toHaveLength(0);
  });

  it('教师改密不碰 class_name（教研组那格不能动）', async () => {
    const { service, userUpdates } = makeAuth({ teacherClassRows: [] });

    await service.changePassword(TEACHER, {
      old_password: OLD_PASSWORD,
      new_password: 'newpass123',
      class_ids: [CLASS_A],
    });
    // 选班级只写 teacher_classes，users.class_name（教师那格是教研组）不动
    expect(userUpdates).toHaveLength(0);
  });

  it('学生改密不受「选班级」影响', async () => {
    const { service, bumped } = makeAuth({ teacherClassRows: [], role: 'student' });
    const student = { ...STUDENT_USER, id: TEACHER_A } as AuthUser;

    const res = await service.changePassword(student, {
      old_password: OLD_PASSWORD,
      new_password: 'newpass123',
    });
    expect(res.ok).toBe(true);
    expect(bumped).toHaveLength(1);
  });
});

describe('越权用例的反向确认', () => {
  it('另一个老师的归属不会被当前老师看到', async () => {
    const { prisma } = makePrismaStub({
      teacherClasses: teacherClassesOf({
        [TEACHER_A]: [{ classId: CLASS_A, name: '高一五班' }],
        [TEACHER_B]: [{ classId: CLASS_B, name: '高二三班' }],
      }),
    });
    const registry = makeRegistry(prisma);

    // 老师甲只有 A 班
    await expect(
      registry.assertClassAccess(TEACHER, CLASS_B, '只能查看自己所带班级的成长画像'),
    ).rejects.toMatchObject({ httpStatus: 403 });
    // 老师乙的班级与自己无关，同样看不到
    await expect(
      registry.assertClassAccess(OTHER_TEACHER, CLASS_A, '只能查看自己所带班级的成长画像'),
    ).rejects.toMatchObject({ httpStatus: 403 });
    // 自己的班放行
    await expect(registry.assertClassAccess(TEACHER, CLASS_A)).resolves.toBeUndefined();
  });

  it('管理员不受班级归属限制', async () => {
    const { prisma } = makePrismaStub();
    const registry = makeRegistry(prisma);
    await expect(registry.assertClassAccess(ADMIN_USER, CLASS_B)).resolves.toBeUndefined();
  });

  it('学生只能访问自己所在班', async () => {
    const { prisma } = makePrismaStub({
      users: { findFirst: async () => ({ classId: CLASS_A, className: '高一五班' }) },
    });
    const registry = makeRegistry(prisma);

    await expect(registry.assertClassAccess(STUDENT_USER, CLASS_B)).rejects.toMatchObject({
      httpStatus: 403,
    });
    await expect(registry.assertClassAccess(STUDENT_USER, CLASS_A)).resolves.toBeUndefined();
  });
});

describe('首次改密期间的可访问范围', () => {
  function ctx(originalUrl: string, mustChangePassword: boolean) {
    return {
      switchToHttp: () => ({
        getRequest: () => ({ user: { mustChangePassword }, originalUrl }),
      }),
    } as never;
  }

  it('改密页要能取到班级清单，否则老师无从选班', () => {
    const guard = new PasswordChangeGuard();
    expect(guard.canActivate(ctx('/api/v1/classes/options', true))).toBe(true);
    expect(guard.canActivate(ctx('/api/v1/auth/change-password', true))).toBe(true);
    expect(guard.canActivate(ctx('/api/v1/auth/me', true))).toBe(true);
  });

  it('改密没完成时，其它接口照旧拦住', () => {
    const guard = new PasswordChangeGuard();
    expect(() => guard.canActivate(ctx('/api/v1/classes', true))).toThrow(/必须修改密码/);
    expect(() => guard.canActivate(ctx('/api/v1/v2-ext/class-portrait/classes', true))).toThrow();
  });

  it('改完密之后就不拦了', () => {
    const guard = new PasswordChangeGuard();
    expect(guard.canActivate(ctx('/api/v1/classes', false))).toBe(true);
  });
});

describe('改密请求体 · class_ids 的入参校验', () => {
  it('合法的班级 id 列表能通过校验', async () => {
    const dto = plainToInstance(ChangePasswordDto, {
      old_password: 'oldpass123',
      new_password: 'newpass123',
      class_ids: [CLASS_A],
    });
    expect(await validate(dto)).toHaveLength(0);
  });

  it('班级 id 不是 uuid 时校验不过', async () => {
    const dto = plainToInstance(ChangePasswordDto, {
      old_password: 'oldpass123',
      new_password: 'newpass123',
      class_ids: ['高一五班'],
    });
    expect((await validate(dto)).length).toBeGreaterThan(0);
  });

  it('不传 class_ids 也能过校验（必填判断在 service 层按角色做）', async () => {
    const dto = plainToInstance(ChangePasswordDto, {
      old_password: 'oldpass123',
      new_password: 'newpass123',
    });
    expect(await validate(dto)).toHaveLength(0);
  });
});
