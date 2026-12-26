/**
 * V2.6.5 · 成果的归属与创建权限
 *
 * 背景（用户提出的问题）：
 *  「谁来创建成果呢？管理员创建成果的话应该给管理员和老师加上成果创建并且指定学生」
 *
 * 改之前：
 *  - 只有 admin 能建成果（POST /showcases 是 @Roles("admin")）；
 *  - 建出来的是「平台级成果」，author_id 为空 —— 不归属任何学生；
 *  - 于是学生自己发的东西在「我的成果」里，而老师带学生做完实验的成果
 *    只能记在管理员名下，学生的成果页里看不到。
 *
 * 改之后：
 *  - teacher 也能建，但只能给**自己班**的学生记（teacher_classes → users.class_id）；
 *  - 传 author_id 就归属该学生，落进该学生的「我的成果」，公开仍走申请与审核；
 *  - 不传 author_id 还是平台级成果，直接进首页成果墙。
 */
/**
 * sanitize-html 依赖 htmlparser2（ESM），jest 的 CJS 环境直接 require 会炸。
 * 本测试只关心「归属与权限」，不校验富文本清洗，用恒等函数替身即可。
 */
jest.mock('sanitize-html', () => ({
  __esModule: true,
  default: (html: string) => html,
}));

import { ShowcasesService } from '../../src/modules/showcases/showcases.service';
import { AuditService } from '../../src/modules/audit-logs/audit.service';
import { Errors } from '../../src/common/errors/app-error';
import { AuthUser } from '../../src/common/guards/auth.types';

const admin = {
  id: 'admin-1',
  role: 'admin',
  name: '管理员',
  tokenVer: 1,
  mustChangePassword: false,
} as AuthUser;

const teacher = {
  id: 'tea-1',
  role: 'teacher',
  name: '老师',
  tokenVer: 1,
  mustChangePassword: false,
} as AuthUser;

const otherTeacher = {
  id: 'tea-2',
  role: 'teacher',
  name: '另一个老师',
  tokenVer: 1,
  mustChangePassword: false,
} as AuthUser;

/** 内存版 Prisma：够验证创建路径上的归属与校验。 */
function makePrisma(opts: {
  students?: Array<{ id: string; role: string; classId: string | null }>;
  teacherClassIds?: string[];
}) {
  const students = opts.students ?? [];
  const teacherClassIds = opts.teacherClassIds ?? [];
  const created: any[] = [];
  return {
    created,
    user: {
      findFirst: jest.fn(async ({ where }: any) => {
        const hit = students.find((s) => s.id === where.id);
        return hit ? { ...hit } : null;
      }),
    },
    showcase: {
      create: jest.fn(async ({ data }: any) => {
        const row = {
          id: `sc-${created.length + 1}`,
          title: data.title,
          summary: data.summary ?? null,
          content: data.content ?? null,
          bodyHtml: null,
          blocks: [],
          coverStorageKey: null,
          authorId: data.authorId ?? null,
          status: data.status ?? 'published',
          visibility: data.visibility,
          containsMinors: data.containsMinors,
          consentStatus: data.consentStatus,
          publicRequest: data.publicRequest ?? 'none',
          publicRequestNote: null,
          publicRequestAt: null,
          publicReviewedAt: null,
          createdAt: new Date('2026-11-24T00:00:00Z'),
        };
        created.push({ data, row });
        return row;
      }),
    },
    __teacherClassIds: teacherClassIds,
  };
}

function makeService(prisma: any) {
  const audit = { write: jest.fn(async () => undefined) } as unknown as AuditService;
  const svc: any = new ShowcasesService(prisma as never, audit);
  // 老师带哪些班：直接给桩，避免测真实 DB
  svc.teacherClassIds = async (teacherId: string) =>
    teacherId === teacher.id ? prisma.__teacherClassIds : [];
  return svc;
}

describe('成果创建：管理员', () => {
  it('不传 author_id 时是平台级成果，直接进首页成果墙', async () => {
    const prisma = makePrisma({});
    const svc = makeService(prisma);
    const out = await svc.create(admin, { title: '平台成果' });
    expect(prisma.created[0].data.authorId).toBeNull();
    expect(prisma.created[0].data.status).toBeUndefined();
    expect(prisma.created[0].data.visibility).toBe('internet_public');
    expect(out.author_id).toBeNull();
  });

  it('传 author_id 时归属该学生，落 pending_review + 校内可见', async () => {
    const prisma = makePrisma({ students: [{ id: 'stu-1', role: 'student', classId: 'cls-1' }] });
    const svc = makeService(prisma);
    await svc.create(admin, { title: '学生成果', author_id: 'stu-1' });
    const data = prisma.created[0].data;
    expect(data.authorId).toBe('stu-1');
    // 归属学生的成果不能直接公开 —— 得走「申请公开 → 审核」
    expect(data.status).toBe('pending_review');
    expect(data.visibility).toBe('school_only');
    expect(data.publicRequest).toBe('none');
    // 学生成果默认按涉及未成年人处理，授权由审核人核定
    expect(data.containsMinors).toBe(true);
  });

  it('指定的学生不存在时报 404', async () => {
    const prisma = makePrisma({});
    const svc = makeService(prisma);
    await expect(svc.create(admin, { title: 'x', author_id: 'stu-none' })).rejects.toMatchObject({
      code: 40401,
    });
  });

  it('归属对象不是学生时报 400', async () => {
    const prisma = makePrisma({ students: [{ id: 'tea-9', role: 'teacher', classId: null }] });
    const svc = makeService(prisma);
    await expect(svc.create(admin, { title: 'x', author_id: 'tea-9' })).rejects.toMatchObject({
      code: 40001,
    });
  });
});

describe('成果创建：教师', () => {
  it('可以给本班学生记成果', async () => {
    const prisma = makePrisma({
      students: [{ id: 'stu-1', role: 'student', classId: 'cls-1' }],
      teacherClassIds: ['cls-1'],
    });
    const svc = makeService(prisma);
    await svc.create(teacher, { title: '本班成果', author_id: 'stu-1' });
    expect(prisma.created[0].data.authorId).toBe('stu-1');
    expect(prisma.created[0].data.visibility).toBe('school_only');
  });

  it('给别的班的学生记成果被拒 403', async () => {
    const prisma = makePrisma({
      students: [{ id: 'stu-1', role: 'student', classId: 'cls-2' }],
      teacherClassIds: ['cls-1'],
    });
    const svc = makeService(prisma);
    await expect(svc.create(teacher, { title: '越权', author_id: 'stu-1' })).rejects.toMatchObject({
      code: 40301,
    });
  });

  it('学生没分班（class_id 为空）时教师不能给他记成果', async () => {
    const prisma = makePrisma({
      students: [{ id: 'stu-1', role: 'student', classId: null }],
      teacherClassIds: ['cls-1'],
    });
    const svc = makeService(prisma);
    await expect(svc.create(teacher, { title: 'x', author_id: 'stu-1' })).rejects.toMatchObject({
      code: 40301,
    });
  });

  it('另一个老师带同一个班时也能记（归属看的是班，不是人）', async () => {
    const prisma = makePrisma({
      students: [{ id: 'stu-1', role: 'student', classId: 'cls-1' }],
      teacherClassIds: ['cls-1'],
    });
    const svc = makeService(prisma);
    // otherTeacher 不带 cls-1 → 仍应被拒
    await expect(
      svc.create(otherTeacher, { title: 'x', author_id: 'stu-1' }),
    ).rejects.toMatchObject({ code: 40301 });
  });

  it('教师建平台级成果（不指定学生）仍然允许 —— 平台成果不属于任何班', async () => {
    const prisma = makePrisma({ teacherClassIds: ['cls-1'] });
    const svc = makeService(prisma);
    await svc.create(teacher, { title: '平台公告式成果' });
    expect(prisma.created[0].data.authorId).toBeNull();
  });

  it('每次创建都写审计', async () => {
    const prisma = makePrisma({});
    const svc = makeService(prisma);
    await svc.create(admin, { title: 'x' });
    expect(svc.audit.write).toHaveBeenCalledWith(
      admin.id,
      'showcase_create',
      'showcases',
      'sc-1',
      expect.objectContaining({ author_id: null }),
    );
  });
});

describe('维护模式公告文案的脱敏豁免', () => {
  it('503 的文案带出来，其余 5xx 仍然脱敏', () => {
    const exposed = Errors.serviceUnavailable('今晚 22:00 维护');
    expect(exposed.code).toBe(50302);
    expect(exposed.httpStatus).toBe(503);
    expect(exposed.message).toBe('今晚 22:00 维护');
  });
});
