/**
 * V2.6.4 · 班级主表 + 教师班级归属
 *
 * 这组用例锁四件事：
 *   1) 班级主表的写操作只有管理员能做 —— service 层也兜一道底，
 *      不只靠控制器上的 @Roles（service 会被别处直接调用，装饰器管不到）；
 *   2) 教师之间互相看不到对方的任教班级；
 *   3) 归属随时可改、保存即生效：老师能改自己，管理员能改任何人（V2.6.8 去掉确认锁）；
 *   4) 软删班级要把关联收拾干净：老师不再带这个班、学生也不再挂着它。
 */
import { RequestMethod } from '@nestjs/common';
import { METHOD_METADATA, PATH_METADATA } from '@nestjs/common/constants';
import { readFileSync } from 'fs';
import { join } from 'path';
import { ClassesController } from '../../src/modules/classes/classes.controller';
import {
  MyTeacherClassesController,
  TeacherClassesController,
} from '../../src/modules/classes/teacher-class.controller';
import { ROLES_KEY } from '../../src/common/decorators/roles.decorator';
import { ClassRegistryService } from '../../src/modules/classes/classes.service';
import { AuthUser } from '../../src/common/guards/auth.types';

const CLASS_A = 'aaaaaaaa-1111-4111-8111-aaaaaaaaaaaa';
const CLASS_B = 'bbbbbbbb-2222-4222-8222-bbbbbbbbbbbb';
const CLASS_C = 'cccccccc-3333-4333-8333-cccccccccccc';
const TEACHER_A = '11111111-1111-4111-8111-111111111111';
const TEACHER_B = '22222222-2222-4222-8222-222222222222';
const ADMIN = '33333333-3333-4333-8333-333333333333';
const STUDENT = '44444444-4444-4444-8444-444444444444';

const TEACHER: AuthUser = {
  id: TEACHER_A,
  role: 'teacher',
  name: '老师甲',
  tokenVer: 1,
  mustChangePassword: false,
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
type Call = { model: string; op: string; args: unknown[] };

/**
 * 假 Prisma。
 *
 * 重点是能记录「调用了什么」：断言被拒时一条 SQL 都没发出去，
 * 比只断言抛了 403 更有说服力 —— 否则「先查了再拒绝」这种半吊子实现也能过。
 */
function makePrismaStub(opts: {
  classes?: Bag;
  teacherClasses?: Bag;
  users?: Bag;
  queryRows?: unknown[][];
} = {}) {
  const calls: Call[] = [];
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
            calls.push({ model: name, op, args: [args] });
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
  return { prisma, calls, rawQueries };
}

function makeService(prisma: unknown): ClassRegistryService {
  return new ClassRegistryService(prisma as never, {
    write: async () => ({}),
  } as never);
}

/** 断言错误：状态码 + 业务话术。 */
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

const teacherRow = (classId: string, name: string, confirmedAt: Date | null = null) => ({
  classId,
  confirmedAt,
  class: { name, id: classId, grade: '高一', schoolYear: '2026-2027', sortNo: 1 },
});

describe('班级主表 · 写操作只对管理员开放', () => {
  it('教师不能建班', async () => {
    const { prisma, calls } = makePrismaStub();
    const svc = makeService(prisma);

    await expectRejection(
      svc.create(TEACHER, { name: '高一五班', grade: '高一', school_year: '2026-2027' }),
      403,
      '仅管理员',
    );
    // 被拒时一条 SQL 都没发出去
    expect(calls).toHaveLength(0);
  });

  it('教师不能改班、不能删班', async () => {
    const { prisma, calls } = makePrismaStub();
    const svc = makeService(prisma);

    await expectRejection(svc.update(TEACHER, CLASS_A, { name: '高一六班' }), 403);
    await expectRejection(svc.remove(TEACHER, CLASS_A), 403);
    expect(calls).toHaveLength(0);
  });

  it('学生同样不能建班', async () => {
    const { prisma, calls } = makePrismaStub();
    const svc = makeService(prisma);

    await expectRejection(
      svc.create(STUDENT_USER, { name: '高一五班', grade: '高一', school_year: '2026-2027' }),
      403,
    );
    expect(calls).toHaveLength(0);
  });

  it('管理员可以建班，并记录创建人', async () => {
    const created: unknown[] = [];
    const { prisma } = makePrismaStub({
      classes: {
        create: async (args: unknown) => {
          created.push(args);
          return {
            id: CLASS_A,
            name: '高一五班',
            grade: '高一',
            schoolYear: '2026-2027',
            headTeacherId: null,
            sortNo: 0,
            createdAt: new Date(),
            updatedAt: new Date(),
            _count: { students: 0, teachers: 0 },
          };
        },
      },
    });
    const svc = makeService(prisma);

    const row = await svc.create(ADMIN_USER, {
      name: '高一五班',
      grade: '高一',
      school_year: '2026-2027',
    });
    expect(row.id).toBe(CLASS_A);
    expect(row.school_year).toBe('2026-2027');
    expect((created[0] as { data: { createdById: string } }).data.createdById).toBe(ADMIN);
  });

  it('同一年内同名班级被拒绝并给出业务提示', async () => {
    const { prisma } = makePrismaStub({
      classes: { findFirst: async () => ({ id: CLASS_A, deletedAt: null }) },
    });
    const svc = makeService(prisma);

    await expectRejection(
      svc.create(ADMIN_USER, { name: '高一五班', grade: '高一', school_year: '2026-2027' }),
      409,
      '同一年内已存在同名班级',
    );
  });
});

describe('班级列表 · 按角色收窄可见范围', () => {
  it('管理员看到全部班级', async () => {
    const seen: unknown[] = [];
    const { prisma } = makePrismaStub({
      classes: {
        findMany: async (args: unknown) => {
          seen.push(args);
          return [];
        },
      },
    });
    const svc = makeService(prisma);

    await svc.list(ADMIN_USER, {});
    const where = (seen[0] as { where: { id?: unknown } }).where;
    expect(where.id).toBeUndefined();
  });

  it('教师只看到自己带的班', async () => {
    const seen: unknown[] = [];
    const { prisma } = makePrismaStub({
      classes: {
        findMany: async (args: unknown) => {
          seen.push(args);
          return [];
        },
      },
      teacherClasses: {
        findMany: async () => [teacherRow(CLASS_A, '高一五班')],
      },
    });
    const svc = makeService(prisma);

    await svc.list(TEACHER, {});
    const where = (seen[0] as { where: { id: { in: string[] } } }).where;
    expect(where.id.in).toEqual([CLASS_A]);
  });

  it('学生只看到自己所在班', async () => {
    const seen: unknown[] = [];
    const { prisma } = makePrismaStub({
      classes: {
        findMany: async (args: unknown) => {
          seen.push(args);
          return [];
        },
      },
      users: {
        findFirst: async () => ({ classId: CLASS_B, className: '高二三班' }),
      },
    });
    const svc = makeService(prisma);

    await svc.list(STUDENT_USER, {});
    const where = (seen[0] as { where: { OR: Array<Record<string, unknown>> } }).where;
    expect(where.OR).toEqual([{ id: CLASS_B }, { name: '高二三班' }]);
  });
});

describe('教师班级归属 · 越权与随时可改', () => {
  it('教师用 me 查自己的任教班级不被 403（教师页直接传 me）', async () => {
    const { prisma } = makePrismaStub({
      users: { findFirst: async () => ({ id: TEACHER_A, name: '老师甲', role: 'teacher' }) },
      teacherClasses: { findMany: async () => [teacherRow(CLASS_A, '高一五班')] },
    });
    const svc = makeService(prisma);

    const res = await svc.listTeacherClasses(TEACHER, 'me');
    expect(res.items).toHaveLength(1);
    expect(res.items[0]).toMatchObject({ class_id: CLASS_A, class_name: '高一五班' });
  });

  it('管理员用 me 查自己的任教班级（管理员无任教班则返回空）', async () => {
    const { prisma } = makePrismaStub({
      users: { findFirst: async () => ({ id: ADMIN, name: '管理员', role: 'admin' }) },
      teacherClasses: { findMany: async () => [] },
    });
    const svc = makeService(prisma);

    const res = await svc.listTeacherClasses(ADMIN_USER, 'me');
    expect(res.teacher_id).toBe(ADMIN);
  });

  it('教师不能查别人的任教班级', async () => {
    const { prisma, calls } = makePrismaStub();
    const svc = makeService(prisma);

    await expectRejection(
      svc.listTeacherClasses(TEACHER, OTHER_TEACHER.id),
      403,
      '只能查看自己的任教班级',
    );
    expect(calls).toHaveLength(0);
  });

  it('学生不能查看任教班级', async () => {
    const { prisma, calls } = makePrismaStub();
    const svc = makeService(prisma);

    await expectRejection(svc.listTeacherClasses(STUDENT_USER, TEACHER_A), 403);
    expect(calls).toHaveLength(0);
  });

  it('管理员可以看任意人的任教班级', async () => {
    const { prisma } = makePrismaStub({
      users: { findFirst: async () => ({ id: TEACHER_A, name: '老师甲', role: 'teacher' }) },
      teacherClasses: { findMany: async () => [teacherRow(CLASS_A, '高一五班')] },
    });
    const svc = makeService(prisma);

    const res = await svc.listTeacherClasses(ADMIN_USER, TEACHER_A);
    expect(res.items).toHaveLength(1);
    expect(res.items[0]).toMatchObject({
      class_id: CLASS_A,
      class_name: '高一五班',
      confirmed: false,
    });
  });

  it('老师已确认过的归属也能随时自己改（V2.6.8 去掉确认锁）', async () => {
    const upserted: unknown[] = [];
    const { prisma } = makePrismaStub({
      classes: { findMany: async () => [{ id: CLASS_B }] },
      users: { findFirst: async () => ({ id: TEACHER_A, name: '老师甲', role: 'teacher' }) },
      teacherClasses: {
        findMany: async () => [teacherRow(CLASS_A, '高一五班', new Date())],
        upsert: async (args: unknown) => {
          upserted.push(args);
          return {};
        },
      },
    });
    const svc = makeService(prisma);

    await svc.setOwn(TEACHER, { class_ids: [CLASS_B] });
    expect(upserted).toHaveLength(1);
  });

  it('老师可以自己改（整体替换）', async () => {
    const deleted: unknown[] = [];
    const upserted: unknown[] = [];
    const { prisma } = makePrismaStub({
      classes: { findMany: async () => [{ id: CLASS_B }] },
      users: { findFirst: async () => ({ id: TEACHER_A, name: '老师甲', role: 'teacher' }) },
      teacherClasses: {
        findMany: async () => [teacherRow(CLASS_A, '高一五班')],
        delete: async (args: unknown) => {
          deleted.push(args);
          return {};
        },
        upsert: async (args: unknown) => {
          upserted.push(args);
          return {};
        },
      },
    });
    const svc = makeService(prisma);

    await svc.setOwn(TEACHER, { class_ids: [CLASS_B] });
    // 旧班被删掉
    expect(deleted).toHaveLength(1);
    // 新班写进去，保存即生效
    const upsert = upserted[0] as { create: { classId: string } };
    expect(upsert.create.classId).toBe(CLASS_B);
  });

  it('管理员改已确认的归属时直接覆盖，不再重置确认态', async () => {
    const upserted: unknown[] = [];
    const { prisma } = makePrismaStub({
      classes: { findMany: async () => [{ id: CLASS_A }] },
      users: { findFirst: async () => ({ id: TEACHER_A, name: '老师甲', role: 'teacher' }) },
      teacherClasses: {
        findMany: async () => [teacherRow(CLASS_A, '高一五班', new Date())],
        upsert: async (args: unknown) => {
          upserted.push(args);
          return {};
        },
      },
    });
    const svc = makeService(prisma);

    await svc.assign(ADMIN_USER, TEACHER_A, { class_ids: [CLASS_A] });
    const upsert = upserted[0] as { update: Record<string, unknown> };
    expect(upsert.update.confirmedAt).toBeUndefined();
  });

  it('老师自己不能替别人设置归属', async () => {
    const { prisma, calls } = makePrismaStub();
    const svc = makeService(prisma);

    await expectRejection(
      svc.assign(TEACHER, OTHER_TEACHER.id, { class_ids: [CLASS_A] }),
      403,
      '仅管理员',
    );
    expect(calls).toHaveLength(0);
  });

  it('班级名单里有无效班级时整单拒绝', async () => {
    const { prisma } = makePrismaStub({
      classes: { findMany: async () => [{ id: CLASS_A }] },
      users: { findFirst: async () => ({ id: TEACHER_A, name: '老师甲', role: 'teacher' }) },
    });
    const svc = makeService(prisma);

    await expectRejection(
      svc.assign(ADMIN_USER, TEACHER_A, { class_ids: [CLASS_A, CLASS_C] }),
      400,
      '无效或已删除的班级',
    );
  });

  it('兼容旧确认调用：幂等返回，不再写锁定时间', async () => {
    const { prisma, calls } = makePrismaStub({
      teacherClasses: {
        findMany: async () => [teacherRow(CLASS_A, '高一五班')],
      },
    });
    const svc = makeService(prisma);

    const res = await svc.confirmOwn(TEACHER);
    expect(res.ok).toBe(true);
    expect(calls.some((c) => c.op === 'updateMany')).toBe(false);
  });

  it('一条归属都没有时调用旧确认 → 400', async () => {
    const { prisma } = makePrismaStub({ teacherClasses: { findMany: async () => [] } });
    const svc = makeService(prisma);

    await expectRejection(svc.confirmOwn(TEACHER), 400, '请先选择任教班级');
  });
});

describe('软删班级 · 关联数据要收拾干净', () => {
  it('删班时同时清掉老师归属与学生的 class_id', async () => {
    const deletedTc: unknown[] = [];
    const updatedUsers: unknown[] = [];
    const updatedClass: unknown[] = [];
    const { prisma } = makePrismaStub({
      classes: {
        findFirst: async () => ({
          id: CLASS_A,
          name: '高一五班',
          grade: '高一',
          schoolYear: '2026-2027',
          headTeacherId: null,
          sortNo: 0,
          createdAt: new Date(),
          updatedAt: new Date(),
          deletedAt: null,
        }),
        update: async (args: unknown) => {
          updatedClass.push(args);
          return {};
        },
      },
      teacherClasses: {
        deleteMany: async (args: unknown) => {
          deletedTc.push(args);
          return { count: 3 };
        },
      },
      users: {
        updateMany: async (args: unknown) => {
          updatedUsers.push(args);
          return { count: 40 };
        },
      },
    });
    const svc = makeService(prisma);

    const res = await svc.remove(ADMIN_USER, CLASS_A);
    expect(res.ok).toBe(true);
    expect(deletedTc).toHaveLength(1);
    expect(updatedUsers).toHaveLength(1);
    expect((updatedUsers[0] as { data: { classId: null } }).data.classId).toBeNull();
    expect((updatedClass[0] as { data: { deletedAt: Date } }).data.deletedAt).toBeInstanceOf(Date);
  });
});

/**
 * 路由与角色契约。
 *
 * 这组断言读的是控制器上真实的 Nest 元数据，不是源码文本 ——
 * 源码文本能骗人（元数据不会），路由写错了或者漏了 @Roles，测试要立刻红。
 */
type Route = { path: string; method: string | undefined; roles: string[] | undefined };

/** 控制器前缀 + 方法路径，拼成最终路由。 */
function routesOf(controller: new (...args: never[]) => unknown): Route[] {
  const base = (Reflect.getMetadata(PATH_METADATA, controller) as string) ?? '';
  const proto = controller.prototype as Record<string, unknown>;
  return Object.getOwnPropertyNames(proto)
    .filter((name) => name !== 'constructor')
    .map((name) => {
      const handler = proto[name] as object;
      const sub = Reflect.getMetadata(PATH_METADATA, handler) as string | undefined;
      const raw = Reflect.getMetadata(METHOD_METADATA, handler) as RequestMethod | undefined;
      const clean = (v: string) => v.replace(/^\/+|\/+$/g, '');
      return {
        path: `/${[clean(base), clean(sub ?? '')].filter(Boolean).join('/')}`,
        // RequestMethod 是数字枚举，反查一下拿回 'GET' / 'PUT' 这种可读写法
        method: raw === undefined ? undefined : RequestMethod[raw],
        roles: Reflect.getMetadata(ROLES_KEY, handler) as string[] | undefined,
      };
    })
    .filter((r) => r.method !== undefined);
}

describe('班级相关路由契约', () => {
  it('班级主表：读接口对所有角色开放，写接口只给管理员', () => {
    const routes = routesOf(ClassesController);
    const find = (path: string, method: string) =>
      routes.find((r) => r.path === path && r.method === method);

    expect(find('/classes', 'GET')).toBeTruthy();
    expect(find('/classes/options', 'GET')).toBeTruthy();
    expect(find('/classes', 'POST')?.roles).toEqual(['admin']);
    expect(find('/classes/:id', 'PATCH')?.roles).toEqual(['admin']);
    expect(find('/classes/:id', 'DELETE')?.roles).toEqual(['admin']);
    // 读接口不写死角色：由 service 按角色收窄可见范围
    expect(find('/classes', 'GET')?.roles).toBeUndefined();
  });

  it('教师归属：管理员替别人设只能 admin，老师自己设只能 teacher', () => {
    const adminRoutes = routesOf(TeacherClassesController);
    const own = adminRoutes.find((r) => r.method === 'GET');
    const assign = adminRoutes.find((r) => r.method === 'PUT');
    expect(own?.path).toBe('/users/:id/teacher-classes');
    expect(own?.roles).toBeUndefined();
    expect(assign?.path).toBe('/users/:id/teacher-classes');
    expect(assign?.roles).toEqual(['admin']);

    const myRoutes = routesOf(MyTeacherClassesController);
    expect(myRoutes.find((r) => r.method === 'PUT')?.path).toBe('/me/teacher-classes');
    expect(myRoutes.find((r) => r.method === 'PUT')?.roles).toEqual(['teacher']);
    expect(myRoutes.find((r) => r.method === 'POST')?.path).toBe('/me/teacher-classes/confirm');
    expect(myRoutes.find((r) => r.method === 'POST')?.roles).toEqual(['teacher']);
  });

  it('新模块在 app.module 里注册了', () => {
    const root = join(__dirname, '..', '..');
    const appModule = readFileSync(join(root, 'src', 'app.module.ts'), 'utf8');
    expect(appModule).toContain('ClassesModule');
  });
});
