/**
 * V2.6.8 · 学生成果「申请公开 → 审核 → 公开」的越权与状态流转测试
 *
 * 业务规则：
 *  - 学生不再自助发布成果，成果由教师 / 管理员创建并指定学生；
 *  - 学生可以对自己名下的成果申请公开、撤回申请、查看驳回原因；
 *  - 管理员和老师审核后可以公开学生成果；
 *  - 老师可以查看本班学生成果，管理员支持查看所有成果并支持筛选。
 *
 * 这里用假的 Prisma 跑真 service，验证三件事：
 *  1. 越权一律 403：学生不能审别人的成果、老师不能审非本班学生、学生不能申请别人的成果；
 *  2. 状态流转正确：pending → approved / rejected，驳回必须带原因；
 *  3. 首页成果墙只出已审核公开的成果（学生成果没走过审核就不进公开列表）。
 */
import { ShowcasesService } from '../../src/modules/showcases/showcases.service';
import { AuthUser } from '../../src/common/guards/auth.types';

/**
 * sanitize-html 依赖 htmlparser2（ESM），jest 的 CJS 环境直接 require 会炸。
 * 本测试只关心审核流转，不校验富文本清洗，用恒等函数替身即可。
 */
jest.mock('sanitize-html', () => ({
  __esModule: true,
  default: (html: string) => html,
}));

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
  name: '本班老师',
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

const CLASS_A = 'aaaaaaaa-0000-0000-0000-000000000000';
const CLASS_B = 'bbbbbbbb-0000-0000-0000-000000000000';
const SHOWCASE_ID = 'cccccccc-0000-0000-0000-000000000000';

type Row = Record<string, unknown>;

/** 一条学生成果：作者属于指定班级，公开申请处于指定状态。 */
function showcaseRow(overrides: Row = {}): Row {
  return {
    id: SHOWCASE_ID,
    title: '自制简易光谱仪',
    summary: '做了一个光谱仪',
    content: null,
    bodyHtml: null,
    blocks: [],
    coverStorageKey: null,
    authorId: STUDENT.id,
    status: 'pending_review',
    visibility: 'school_only',
    publicRequest: 'pending',
    publicRequestNote: null,
    publicRequestAt: new Date('2026-11-20T08:00:00.000Z'),
    publicReviewedBy: null,
    publicReviewedAt: null,
    containsMinors: true,
    consentStatus: 'unverified',
    createdAt: new Date('2026-11-19T08:00:00.000Z'),
    deletedAt: null,
    author: { id: STUDENT.id, name: '学生甲', classId: CLASS_A, className: '高一五班' },
    ...overrides,
  };
}

/**
 * 假 Prisma：
 *  - showcase.findFirst / findMany / update 都记录调用，便于断言「被拒时一条 SQL 都没发出去」；
 *  - teacherClass.findMany 决定这个老师带哪几个班。
 */
function makePrisma(opts: {
  row?: Row | null;
  teacherClasses?: string[];
} = {}) {
  const calls: Array<{ op: string; args: unknown }> = [];
  const row = opts.row === undefined ? showcaseRow() : opts.row;
  const teacherClasses = opts.teacherClasses ?? [CLASS_A];

  const prisma = {
    showcase: {
      findFirst: async (args: unknown) => {
        calls.push({ op: 'showcase.findFirst', args });
        return row;
      },
      findMany: async (args: unknown) => {
        calls.push({ op: 'showcase.findMany', args });
        return row ? [row] : [];
      },
      count: async (args: unknown) => {
        calls.push({ op: 'showcase.count', args });
        return row ? 1 : 0;
      },
      update: async (args: unknown) => {
        calls.push({ op: 'showcase.update', args });
        return row;
      },
      create: async (args: unknown) => {
        calls.push({ op: 'showcase.create', args });
        return showcaseRow();
      },
    },
    teacherClass: {
      findMany: async (args: unknown) => {
        calls.push({ op: 'teacherClass.findMany', args });
        return teacherClasses.map((classId) => ({ classId }));
      },
    },
    user: {
      findFirst: async (args: unknown) => {
        calls.push({ op: 'user.findFirst', args });
        return { id: STUDENT.id, role: 'student', classId: CLASS_A };
      },
    },
  };
  return { prisma, calls };
}

function makeService(prisma: unknown): ShowcasesService {
  // service 只依赖 prisma 与 audit；audit 的写操作不影响本测试的断言。
  return new ShowcasesService(
    prisma as never,
    { write: async () => undefined } as never,
  );
}

/** 从 findFirst 的 where 里取出 author.classId 过滤条件。 */
function authorClassFilter(calls: Array<{ op: string; args: unknown }>): unknown {
  const call = calls.find((c) => c.op === 'showcase.findMany');
  const where = (call?.args as { where?: Row } | undefined)?.where ?? {};
  return (where.author as Row | undefined)?.AND;
}

describe('学生成果 · 公开申请的越权守卫', () => {
  it('学生不能审核任何成果（连自己的也不行）', async () => {
    const { prisma, calls } = makePrisma();
    const svc = makeService(prisma);

    await expect(
      svc.reviewPublic(STUDENT, SHOWCASE_ID, { action: 'approve' }),
    ).rejects.toMatchObject({ httpStatus: 403 });
    await expect(
      svc.reviewPublic(OTHER_STUDENT, SHOWCASE_ID, { action: 'approve' }),
    ).rejects.toMatchObject({ httpStatus: 403 });

    // 关键断言：被拒时没有落库
    expect(calls.filter((c) => c.op === 'showcase.update')).toHaveLength(0);
  });

  it('学生不能查看审核列表与学生成果列表', async () => {
    const { prisma } = makePrisma();
    const svc = makeService(prisma);

    await expect(svc.listPublicReview(STUDENT, {})).rejects.toMatchObject({ httpStatus: 403 });
    await expect(svc.listStudentShowcases(STUDENT, {})).rejects.toMatchObject({ httpStatus: 403 });
  });

  it('老师不能审核非本班学生的公开申请', async () => {
    // 这条成果的作者在 CLASS_B，而老师只带 CLASS_A
    const { prisma, calls } = makePrisma({
      row: showcaseRow({
        author: { id: STUDENT.id, name: '学生甲', classId: CLASS_B, className: '高一六班' },
      }),
      teacherClasses: [CLASS_A],
    });
    const svc = makeService(prisma);

    await expect(
      svc.reviewPublic(TEACHER, SHOWCASE_ID, { action: 'approve' }),
    ).rejects.toMatchObject({ httpStatus: 403 });

    expect(calls.filter((c) => c.op === 'showcase.update')).toHaveLength(0);
  });

  it('学生未归班（class_id 为空）时老师看不到，管理员能看到', async () => {
    const orphan = showcaseRow({
      author: { id: STUDENT.id, name: '学生甲', classId: null, className: null },
    });
    const { prisma } = makePrisma({ row: orphan, teacherClasses: [CLASS_A] });
    const svc = makeService(prisma);

    await expect(
      svc.reviewPublic(TEACHER, SHOWCASE_ID, { action: 'approve' }),
    ).rejects.toMatchObject({ httpStatus: 403 });

    // 管理员不受班级限制
    const admin = makePrisma({ row: orphan, teacherClasses: [CLASS_A] });
    const adminSvc = makeService(admin.prisma);
    await expect(
      adminSvc.reviewPublic(ADMIN, SHOWCASE_ID, { action: 'approve' }),
    ).resolves.toBeDefined();
  });

  it('学生只能申请公开自己的成果', async () => {
    const { prisma, calls } = makePrisma();
    const svc = makeService(prisma);

    await expect(
      svc.requestPublic(OTHER_STUDENT, SHOWCASE_ID, { note: '我想公开' }),
    ).rejects.toMatchObject({ httpStatus: 403 });

    expect(calls.filter((c) => c.op === 'showcase.update')).toHaveLength(0);
  });

  it('学生只能撤回自己的公开申请', async () => {
    const { prisma, calls } = makePrisma();
    const svc = makeService(prisma);

    await expect(svc.cancelPublicRequest(OTHER_STUDENT, SHOWCASE_ID)).rejects.toMatchObject({
      httpStatus: 403,
    });

    expect(calls.filter((c) => c.op === 'showcase.update')).toHaveLength(0);
  });
});

describe('学生成果 · 公开申请的状态流转', () => {
  it('申请公开：pending 已提交时不允许重复申请', async () => {
    const { prisma, calls } = makePrisma({ row: showcaseRow({ publicRequest: 'pending' }) });
    const svc = makeService(prisma);

    await expect(svc.requestPublic(STUDENT, SHOWCASE_ID, {})).rejects.toMatchObject({
      httpStatus: 409,
    });
    expect(calls.filter((c) => c.op === 'showcase.update')).toHaveLength(0);
  });

  it('撤回申请：仅 pending 可撤，撤回后回到未申请', async () => {
    const { prisma, calls } = makePrisma({ row: showcaseRow({ publicRequest: 'pending' }) });
    const svc = makeService(prisma);

    await expect(svc.cancelPublicRequest(STUDENT, SHOWCASE_ID)).resolves.toBeDefined();

    const update = calls.find((c) => c.op === 'showcase.update');
    const data = (update?.args as { data: Row }).data;
    expect(data.publicRequest).toBe('none');
  });

  it('已审核通过的不再允许重复申请', async () => {
    const { prisma } = makePrisma({ row: showcaseRow({ publicRequest: 'approved' }) });
    const svc = makeService(prisma);

    await expect(svc.requestPublic(STUDENT, SHOWCASE_ID, {})).rejects.toMatchObject({
      httpStatus: 409,
    });
  });

  it('审核通过：publicRequest=approved 且 status=published，可见性按传入档位落库', async () => {
    const { prisma, calls } = makePrisma();
    const svc = makeService(prisma);

    await expect(
      svc.reviewPublic(ADMIN, SHOWCASE_ID, {
        action: 'approve',
        visibility: 'campus_network_readonly',
      }),
    ).resolves.toBeDefined();

    const update = calls.find((c) => c.op === 'showcase.update');
    const data = (update?.args as { data: Row }).data;
    expect(data.publicRequest).toBe('approved');
    expect(data.status).toBe('published');
    expect(data.visibility).toBe('campus_network_readonly');
    expect(data.publicReviewedBy).toBe(ADMIN.id);
    expect(data.publicReviewedAt).toBeInstanceOf(Date);
  });

  it('审核通过时不传可见性则落 school_only（不主动把学生成果推到更广范围）', async () => {
    const { prisma, calls } = makePrisma();
    const svc = makeService(prisma);

    await svc.reviewPublic(ADMIN, SHOWCASE_ID, { action: 'approve' });

    const update = calls.find((c) => c.op === 'showcase.update');
    const data = (update?.args as { data: Row }).data;
    expect(data.visibility).toBe('school_only');
  });

  it('审核驳回：必须写原因，原因进 publicRequestNote 展示给学生', async () => {
    const { prisma, calls } = makePrisma();
    const svc = makeService(prisma);

    await expect(
      svc.reviewPublic(ADMIN, SHOWCASE_ID, { action: 'reject' }),
    ).rejects.toMatchObject({ httpStatus: 400 });

    await expect(
      svc.reviewPublic(ADMIN, SHOWCASE_ID, { action: 'reject', note: '   ' }),
    ).rejects.toMatchObject({ httpStatus: 400 });
    expect(calls.filter((c) => c.op === 'showcase.update')).toHaveLength(0);

    await expect(
      svc.reviewPublic(ADMIN, SHOWCASE_ID, { action: 'reject', note: '含未授权人像，请处理后再报' }),
    ).resolves.toBeDefined();

    const update = calls.find((c) => c.op === 'showcase.update');
    const data = (update?.args as { data: Row }).data;
    expect(data.publicRequest).toBe('rejected');
    expect(data.publicRequestNote).toBe('含未授权人像，请处理后再报');
  });

  it('只有 pending 能审：已经审过的条目不给重复审核', async () => {
    const { prisma, calls } = makePrisma({ row: showcaseRow({ publicRequest: 'approved' }) });
    const svc = makeService(prisma);

    await expect(
      svc.reviewPublic(ADMIN, SHOWCASE_ID, { action: 'approve' }),
    ).rejects.toMatchObject({ httpStatus: 409 });
    expect(calls.filter((c) => c.op === 'showcase.update')).toHaveLength(0);
  });

  it('含未成年人且授权未核验时，不允许审到互联网公开', async () => {
    const { prisma, calls } = makePrisma();
    const svc = makeService(prisma);

    await expect(
      svc.reviewPublic(ADMIN, SHOWCASE_ID, {
        action: 'approve',
        visibility: 'internet_public',
      }),
    ).rejects.toMatchObject({ httpStatus: 409 });
    expect(calls.filter((c) => c.op === 'showcase.update')).toHaveLength(0);
  });
});

describe('学生成果 · 待审核列表按角色过滤', () => {
  it('老师只拿到本班学生的成果（author.classId 限死在带的班里）', async () => {
    const { prisma, calls } = makePrisma({ teacherClasses: [CLASS_A] });
    const svc = makeService(prisma);

    await svc.listPublicReview(TEACHER, {});

    const conds = authorClassFilter(calls) as Row[] | undefined;
    expect(conds).toBeDefined();
    expect(JSON.stringify(conds)).toContain(CLASS_A);
  });

  it('管理员不受班级限制', async () => {
    const { prisma, calls } = makePrisma();
    const svc = makeService(prisma);

    await svc.listPublicReview(ADMIN, {});

    const conds = authorClassFilter(calls) as Row[] | undefined;
    // 管理员没有 teacher_classes 约束，author 条件里不含班级过滤
    expect(conds === undefined || JSON.stringify(conds)).not.toContain(CLASS_A);
  });

  it('待审核列表默认只出 pending，可按状态 / 可见性 / 关键词筛选', async () => {
    const { prisma, calls } = makePrisma();
    const svc = makeService(prisma);

    await svc.listPublicReview(ADMIN, { public_request: 'rejected', visibility: 'school_only', keyword: '光谱' });

    const call = calls.find((c) => c.op === 'showcase.findMany');
    const where = (call?.args as { where: Row }).where;
    expect(where.publicRequest).toBe('rejected');
    expect(where.visibility).toBe('school_only');
    expect(JSON.stringify(where.OR)).toContain('光谱');
  });

  it('默认口径是待审核（pending）', async () => {
    const { prisma, calls } = makePrisma();
    const svc = makeService(prisma);

    await svc.listPublicReview(ADMIN, {});

    const call = calls.find((c) => c.op === 'showcase.findMany');
    const where = (call?.args as { where: Row }).where;
    expect(where.publicRequest).toBe('pending');
  });

  it('非法筛选值报 400 而不是塞进数据库', async () => {
    const { prisma } = makePrisma();
    const svc = makeService(prisma);

    await expect(svc.listPublicReview(ADMIN, { public_request: 'whatever' })).rejects.toMatchObject({
      httpStatus: 400,
    });
    await expect(svc.listPublicReview(ADMIN, { class_id: 'not-a-uuid' })).rejects.toMatchObject({
      httpStatus: 400,
    });
  });
});

describe('学生成果 · 教师 / 管理员代建后仍不直接上公开墙', () => {
  it('管理员指定学生创建的成果状态是待审，公开申请是「未申请」', async () => {
    const { prisma, calls } = makePrisma({ row: null });
    const svc = makeService(prisma);

    await svc.create(ADMIN, { title: '自制光谱仪', author_id: STUDENT.id });

    const create = calls.find((c) => c.op === 'showcase.create');
    const data = (create?.args as { data: Row }).data;
    expect(data.status).toBe('pending_review');
    expect(data.visibility).toBe('school_only');
    expect(data.publicRequest).toBe('none');
    expect(data.authorId).toBe(STUDENT.id);
  });

  it('公开列表只出管理员成果或已审核通过的学生成果', async () => {
    const { prisma, calls } = makePrisma();
    const svc = makeService(prisma);

    await svc.list({});

    const call = calls.find((c) => c.op === 'showcase.findMany');
    const where = (call?.args as { where: Row }).where;
    expect(where.status).toBe('published');
    // 未审核的学生成果（public_request != approved）被挡在公开列表之外
    expect(JSON.stringify(where.OR)).toContain('approved');
    // V2.9.9：公开列表只出互联网公开那一档，校内可见 / 校园网只读不对外
    expect(where.visibility).toBe('internet_public');
  });

  it('公开详情页同样要求学生成果已审核通过', async () => {
    const { prisma, calls } = makePrisma({
      row: showcaseRow({ status: 'published', publicRequest: 'none', visibility: 'internet_public' }),
    });
    const svc = makeService(prisma);

    await expect(svc.detail(SHOWCASE_ID)).rejects.toMatchObject({ httpStatus: 404 });

    const call = calls.find((c) => c.op === 'showcase.findFirst');
    const where = (call?.args as { where: Row }).where;
    expect(JSON.stringify(where.OR)).toContain('approved');
  });
});
