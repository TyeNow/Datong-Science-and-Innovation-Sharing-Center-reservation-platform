/**
 * V2.6 · 走查回归：成长套件的写操作越权守卫
 *
 * 背景（走查实际复现的越权）：
 * GrowthSuiteService 里一批写方法一个角色判断都没有，直接拿 id 落库：
 *   - deleteComment / deleteCustomRubric / deleteEquipment
 *     → 学生能删掉教师沉淀的评语 / 量规 / 实验室设备台账（平台共享资源）；
 *   - saveComment / saveCustomRubric / saveEquipment
 *     → 学生能新建，带 id 还能改写别人的记录；
 *   - deleteDigest
 *     → 学生拿别人的订阅 id 就能删掉别人的家长链接
 *       （同一张表，ParentFeedbackService.updateSubscription 有归属校验，
 *         这里漏了）；
 *   - detachShowcaseEvidence / attachShowcaseEvidence
 *     → 学生能摘别人成果上的证据链、能往别人成果上挂证据。
 *
 * 这里直接实例化 service 并注入假的 Prisma，验证：
 *   1. 学生调用平台共享资源的写方法 → 403，且**不发出任何 SQL**；
 *   2. 教师 / 管理员调用同样方法 → 正常执行；
 *   3. 学生删除他人订阅 → 403；删除自己的 → 放行；
 *   4. 证据的增删按成果归属（showcases.author_id）判定。
 */
import { GrowthSuiteService } from '../../src/modules/v2/growth-suite.service';
import { AuthUser } from '../../src/common/guards/auth.types';

type ExecCall = { sql: unknown };

/** 记录所有被执行过的 SQL，方便断言「被拒时没有落库」。 */
function makePrismaStub(opts: { rows?: unknown[][] } = {}) {
  const execs: ExecCall[] = [];
  const queries: unknown[][] = opts.rows ?? [];
  let q = 0;
  const prisma = {
    $executeRaw: async (sql: unknown) => {
      execs.push({ sql });
      return 1;
    },
    $queryRaw: async () => {
      const r = queries[q] ?? [];
      q += 1;
      return r;
    },
    notification: { updateMany: async () => ({ count: 0 }) },
  };
  return { prisma, execs };
}

function makeService(prisma: unknown): GrowthSuiteService {
  // service 的构造函数还依赖 pipeline / uploads / safety，
  // 但被测方法都不碰它们，传占位对象即可。
  return new GrowthSuiteService(
    prisma as never,
    {} as never,
    {} as never,
    {} as never,
  );
}

const STUDENT: AuthUser = {
  id: '11111111-1111-1111-1111-111111111111',
  role: 'student',
  name: '学生甲',
  tokenVer: 1,
  mustChangePassword: false,
} as AuthUser;

const OTHER_STUDENT: AuthUser = {
  id: '22222222-2222-2222-2222-222222222222',
  role: 'student',
  name: '学生乙',
  tokenVer: 1,
  mustChangePassword: false,
} as AuthUser;

const TEACHER: AuthUser = {
  id: '33333333-3333-3333-3333-333333333333',
  role: 'teacher',
  name: '老师甲',
  tokenVer: 1,
  mustChangePassword: false,
} as AuthUser;

const ADMIN: AuthUser = {
  id: '44444444-4444-4444-4444-444444444444',
  role: 'admin',
  name: '管理员',
  tokenVer: 1,
  mustChangePassword: false,
} as AuthUser;

describe('成长套件 · 平台共享资源的写权限', () => {
  it('学生不能删除教师沉淀的评语 / 量规 / 设备台账', async () => {
    const { prisma, execs } = makePrismaStub();
    const svc = makeService(prisma);

    await expect(
      svc.deleteComment(STUDENT, 'aaaaaaaa-0000-0000-0000-000000000000'),
    ).rejects.toMatchObject({ httpStatus: 403 });
    await expect(
      svc.deleteCustomRubric(STUDENT, 'aaaaaaaa-0000-0000-0000-000000000000'),
    ).rejects.toMatchObject({ httpStatus: 403 });
    await expect(
      svc.deleteEquipment(STUDENT, 'aaaaaaaa-0000-0000-0000-000000000000'),
    ).rejects.toMatchObject({ httpStatus: 403 });

    // 关键断言：被拒时一条 SQL 都没发出去（没有落库）
    expect(execs).toHaveLength(0);
  });

  it('学生不能新建或改写平台共享资源', async () => {
    const { prisma, execs } = makePrismaStub();
    const svc = makeService(prisma);

    await expect(
      svc.saveComment(STUDENT, { content: '学生偷偷写的评语' }),
    ).rejects.toMatchObject({ httpStatus: 403 });
    await expect(
      svc.saveCustomRubric(STUDENT, { name: 'x', version_label: 'v1', dimensions: [] }),
    ).rejects.toMatchObject({ httpStatus: 403 });
    await expect(
      svc.saveEquipment(STUDENT, {
        lab_id: 'aaaaaaaa-0000-0000-0000-000000000000',
        name: '学生偷偷加的设备',
      }),
    ).rejects.toMatchObject({ httpStatus: 403 });

    expect(execs).toHaveLength(0);
  });

  it('教师与管理员仍然可以正常维护这些共享资源', async () => {
    const { prisma, execs } = makePrismaStub();
    const svc = makeService(prisma);

    await expect(
      svc.deleteComment(TEACHER, 'aaaaaaaa-0000-0000-0000-000000000000'),
    ).resolves.toEqual({ ok: true });
    await expect(
      svc.deleteCustomRubric(ADMIN, 'aaaaaaaa-0000-0000-0000-000000000000'),
    ).resolves.toEqual({ ok: true });
    await expect(
      svc.deleteEquipment(TEACHER, 'aaaaaaaa-0000-0000-0000-000000000000'),
    ).resolves.toEqual({ ok: true });

    expect(execs).toHaveLength(3);
  });
});

describe('成长套件 · 家长简报订阅的归属校验', () => {
  it('学生不能删除别人的家长链接', async () => {
    // 查到的是另一个学生的订阅
    const { prisma, execs } = makePrismaStub({
      rows: [[{ student_id: OTHER_STUDENT.id }]],
    });
    const svc = makeService(prisma);

    await expect(
      svc.deleteDigest(STUDENT, 'aaaaaaaa-0000-0000-0000-000000000000'),
    ).rejects.toMatchObject({ httpStatus: 403 });

    expect(execs).toHaveLength(0);
  });

  it('学生可以删除自己的家长链接', async () => {
    const { prisma, execs } = makePrismaStub({
      rows: [[{ student_id: STUDENT.id }]],
    });
    const svc = makeService(prisma);

    await expect(
      svc.deleteDigest(STUDENT, 'aaaaaaaa-0000-0000-0000-000000000000'),
    ).resolves.toEqual({ ok: true });

    expect(execs).toHaveLength(1);
  });

  it('订阅不存在时返回 404 而不是静默成功', async () => {
    const { prisma } = makePrismaStub({ rows: [[]] });
    const svc = makeService(prisma);

    await expect(
      svc.deleteDigest(STUDENT, 'aaaaaaaa-0000-0000-0000-000000000000'),
    ).rejects.toMatchObject({ httpStatus: 404 });
  });
});

describe('成长套件 · 成果证据链的归属校验', () => {
  it('学生不能往别人的成果上挂证据', async () => {
    // 查到该成果的作者是另一个学生
    const { prisma, execs } = makePrismaStub({
      rows: [[{ author_id: OTHER_STUDENT.id }]],
    });
    const svc = makeService(prisma);

    await expect(
      svc.attachShowcaseEvidence(STUDENT, 'aaaaaaaa-0000-0000-0000-000000000000', {
        evidence_type: 'project',
        title: 'V26QA',
      }),
    ).rejects.toMatchObject({ httpStatus: 403 });

    expect(execs).toHaveLength(0);
  });

  it('学生可以给自己的成果挂证据', async () => {
    const { prisma, execs } = makePrismaStub({
      rows: [[{ author_id: STUDENT.id }]],
    });
    const svc = makeService(prisma);

    await expect(
      svc.attachShowcaseEvidence(STUDENT, 'aaaaaaaa-0000-0000-0000-000000000000', {
        evidence_type: 'project',
        title: 'V26QA',
      }),
    ).resolves.toEqual({ ok: true });

    expect(execs).toHaveLength(1);
  });

  it('学生不能摘别人成果上的证据', async () => {
    // 第一查：证据对应的 showcase_id；第二查：该成果的作者
    const { prisma, execs } = makePrismaStub({
      rows: [[{ showcase_id: 'bbbbbbbb-0000-0000-0000-000000000000' }], [{ author_id: OTHER_STUDENT.id }]],
    });
    const svc = makeService(prisma);

    await expect(
      svc.detachShowcaseEvidence(STUDENT, 'cccccccc-0000-0000-0000-000000000000'),
    ).rejects.toMatchObject({ httpStatus: 403 });

    expect(execs).toHaveLength(0);
  });

  it('教师可以摘任意成果上的证据', async () => {
    const { prisma, execs } = makePrismaStub({
      rows: [[{ showcase_id: 'bbbbbbbb-0000-0000-0000-000000000000' }]],
    });
    const svc = makeService(prisma);

    await expect(
      svc.detachShowcaseEvidence(TEACHER, 'cccccccc-0000-0000-0000-000000000000'),
    ).resolves.toEqual({ ok: true });

    expect(execs).toHaveLength(1);
  });
});
