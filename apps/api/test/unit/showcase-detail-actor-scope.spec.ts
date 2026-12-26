/**
 * 成果详情按角色可见范围（detailForActor）的权限测试。
 *
 * 目标：成果模块的「谁能看哪条成果」有一套确定的规则，越权一律 404 不泄露存在性：
 *  - 学生：只能看 authorId = 自己的；看别人的 404；
 *  - 教师：只能看「其负责学生」（teacher_classes 班级下、users.classId 命中）的成果；
 *    不是自己班学生的 404；平台级成果（authorId 为空）教师看不到；
 *  - 管理员：任意未删除条目都能看，含草稿 / 待审 / 未公开；
 *  - 匿名：只等同公开详情（已发布 + 公开申请通过或平台成果 + 互联网公开 + 授权合规）。
 */
import { ShowcasesService } from '../../src/modules/showcases/showcases.service';
import { AuthUser } from '../../src/common/guards/auth.types';
import { AuditService } from '../../src/modules/audit-logs/audit.service';

jest.mock('sanitize-html', () => ({
  __esModule: true,
  default: (html: string) => html,
}));

const STUDENT: AuthUser = {
  id: 'stu-1',
  role: 'student',
  name: '学生甲',
  tokenVer: 1,
  mustChangePassword: false,
} as AuthUser;

const TEACHER: AuthUser = {
  id: 'tea-1',
  role: 'teacher',
  name: '老师甲',
  tokenVer: 1,
  mustChangePassword: false,
} as AuthUser;

const ADMIN: AuthUser = {
  id: 'adm-1',
  role: 'admin',
  name: '管理员',
  tokenVer: 1,
  mustChangePassword: false,
} as AuthUser;

const CLASS_OWN = 'cls-own';
const CLASS_OTHER = 'cls-other';

type RowOpts = {
  authorId?: string | null;
  authorClassId?: string | null;
  status?: string;
  visibility?: string;
  publicRequest?: string;
  containsMinors?: boolean;
  consentStatus?: string;
};

function makeRow(id: string, opts: RowOpts = {}) {
  return {
    id,
    title: `成果 ${id}`,
    summary: '摘要',
    content: '正文',
    bodyHtml: null,
    blocks: [],
    coverStorageKey: null,
    authorId: opts.authorId ?? null,
    status: opts.status ?? 'published',
    visibility: opts.visibility ?? 'internet_public',
    containsMinors: opts.containsMinors ?? false,
    consentStatus: opts.consentStatus ?? 'not_applicable',
    publicRequest: opts.publicRequest ?? 'none',
    publicRequestNote: null,
    publicRequestAt: null,
    publicReviewedAt: null,
    createdAt: new Date('2026-11-24T00:00:00Z'),
    author: opts.authorId
      ? {
          id: opts.authorId,
          name: `作者 ${opts.authorId}`,
          classId: opts.authorClassId ?? null,
          className: null,
        }
      : null,
  };
}

function makeService(rows: Record<string, ReturnType<typeof makeRow>>, teacherClassIds: string[] = [CLASS_OWN]) {
  const prisma: any = {
    showcase: {
      findFirst: jest.fn(async ({ where }: any) => rows[where.id] ?? null),
    },
  };
  const audit = { write: jest.fn(async () => undefined) } as unknown as AuditService;
  const svc: any = new ShowcasesService(prisma, audit);
  svc.teacherClassIds = async (teacherId: string) => (teacherId === TEACHER.id ? teacherClassIds : []);
  return svc;
}

describe('成果详情按角色可见范围', () => {
  it('学生看自己的成果：200，返回自己的形态（含公开申请字段）', async () => {
    const svc = makeService({
      'sc-mine': makeRow('sc-mine', {
        authorId: STUDENT.id,
        authorClassId: CLASS_OWN,
        status: 'pending_review',
        visibility: 'school_only',
      }),
    });
    const out = await svc.detailForActor(STUDENT, 'sc-mine');
    expect(out.id).toBe('sc-mine');
    expect(out.public_request).toBe('none');
  });

  it('学生看别人的成果：404（不泄露存在性）', async () => {
    const svc = makeService({
      'sc-other': makeRow('sc-other', { authorId: 'stu-2', authorClassId: CLASS_OWN }),
    });
    await expect(svc.detailForActor(STUDENT, 'sc-other')).rejects.toMatchObject({ code: 40401 });
  });

  it('学生看平台成果（无作者）：404', async () => {
    const svc = makeService({
      'sc-platform': makeRow('sc-platform', { authorId: null }),
    });
    await expect(svc.detailForActor(STUDENT, 'sc-platform')).rejects.toMatchObject({ code: 40401 });
  });

  it('教师看本班学生的成果：200，返回带作者与班级', async () => {
    const svc = makeService({
      'sc-own': makeRow('sc-own', {
        authorId: 'stu-1',
        authorClassId: CLASS_OWN,
        status: 'pending_review',
        visibility: 'school_only',
      }),
    });
    const out = await svc.detailForActor(TEACHER, 'sc-own');
    expect(out.id).toBe('sc-own');
    expect(out.author_name).toBe('作者 stu-1');
    expect(out.author_class_id).toBe(CLASS_OWN);
  });

  it('教师看别的班学生的成果：404', async () => {
    const svc = makeService({
      'sc-other-class': makeRow('sc-other-class', {
        authorId: 'stu-3',
        authorClassId: CLASS_OTHER,
      }),
    });
    await expect(svc.detailForActor(TEACHER, 'sc-other-class')).rejects.toMatchObject({ code: 40401 });
  });

  it('教师看平台成果（未归属学生）：404 —— 教师只能看其负责学生的成果', async () => {
    const svc = makeService({ 'sc-platform': makeRow('sc-platform', { authorId: null }) });
    await expect(svc.detailForActor(TEACHER, 'sc-platform')).rejects.toMatchObject({ code: 40401 });
  });

  it('管理员看草稿 / 待审 / 非公开的任意条目：200', async () => {
    const svc = makeService({
      'sc-draft': makeRow('sc-draft', {
        authorId: 'stu-3',
        authorClassId: CLASS_OTHER,
        status: 'draft',
        visibility: 'school_only',
        publicRequest: 'pending',
      }),
    });
    const out = await svc.detailForActor(ADMIN, 'sc-draft');
    expect(out.id).toBe('sc-draft');
    expect(out.status).toBe('draft');
  });

  it('匿名看未公开条目：404；看互联网公开的平台成果：200', async () => {
    const svc = makeService({
      'sc-private': makeRow('sc-private', { authorId: 'stu-1', authorClassId: CLASS_OWN, status: 'pending_review', visibility: 'school_only' }),
      'sc-public': makeRow('sc-public', { authorId: null, status: 'published', visibility: 'internet_public' }),
    });
    await expect(svc.detailForActor(null, 'sc-private')).rejects.toMatchObject({ code: 40401 });
    const out = await svc.detailForActor(null, 'sc-public');
    expect(out.id).toBe('sc-public');
  });

  it('匿名看学生成果：只有 public_request = approved 且互联网公开才 200', async () => {
    const svc = makeService({
      'sc-approved': makeRow('sc-approved', {
        authorId: 'stu-1',
        authorClassId: CLASS_OWN,
        status: 'published',
        visibility: 'internet_public',
        publicRequest: 'approved',
      }),
      'sc-approved-school': makeRow('sc-approved-school', {
        authorId: 'stu-1',
        authorClassId: CLASS_OWN,
        status: 'published',
        visibility: 'school_only',
        publicRequest: 'approved',
      }),
    });
    const ok = await svc.detailForActor(null, 'sc-approved');
    expect(ok.id).toBe('sc-approved');
    await expect(svc.detailForActor(null, 'sc-approved-school')).rejects.toMatchObject({ code: 40401 });
  });

  it('条目已删除 / 不存在：一律 404', async () => {
    const svc = makeService({});
    await expect(svc.detailForActor(ADMIN, 'sc-none')).rejects.toMatchObject({ code: 40401 });
  });
});
