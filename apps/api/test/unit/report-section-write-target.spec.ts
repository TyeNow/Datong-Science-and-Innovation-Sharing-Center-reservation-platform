/**
 * V2.6.6 · 报告章节写入的目标人必须显式
 *
 * 背景（真实缺陷）：教师在成长工作台写「教师评语」时若没先选学生，
 * 前端把 student_id 传成 undefined，后端 reportStudent() 就回落到
 * actor.id —— 章节被写到「教师自己」名下。学生查不到这段评语，
 * 而教师自己那边却显示「已写」。数据库层面完全合法，属于静默写错地方。
 *
 * 修法：写操作走 reportStudentForWrite()，教师/管理员缺 student_id 直接报错；
 * 读操作仍保留「缺省即自己」，因为查看自己的报告是合理诉求。
 */
import { V2ExtService } from '../../src/modules/v2/v2-ext.service';
import { ClassRegistryService } from '../../src/modules/classes/classes.service';
import { AuthUser } from '../../src/common/guards/auth.types';

const TEACHER: AuthUser = {
  id: '11111111-1111-4111-8111-111111111111',
  role: 'teacher',
  name: '老师甲',
  tokenVer: 1,
  mustChangePassword: false,
} as AuthUser;

const ADMIN: AuthUser = {
  id: '33333333-3333-4333-8333-333333333333',
  role: 'admin',
  name: '管理员',
  tokenVer: 1,
  mustChangePassword: false,
} as AuthUser;

const STUDENT: AuthUser = {
  id: '44444444-4444-4444-8444-444444444444',
  role: 'student',
  name: '学生甲',
  tokenVer: 1,
  mustChangePassword: false,
} as AuthUser;

const TARGET_STUDENT = '55555555-5555-4555-8555-555555555555';

function makePrismaStub() {
  const rawQueries: unknown[] = [];
  let q = 0;
  const prisma: Record<string, unknown> = {};
  prisma.$transaction = async (fn: (tx: unknown) => Promise<unknown>) => fn(prisma);
  prisma.$queryRaw = async (sql: unknown) => {
    rawQueries.push(sql);
    const rows: unknown[][] = [[], [], []];
    q += 1;
    return rows[(q - 1) % rows.length] ?? [];
  };
  prisma.$executeRaw = async (sql: unknown) => {
    rawQueries.push(sql);
    return 1;
  };
  const model = () =>
    new Proxy(
      {},
      {
        get(_target, op: string) {
          return async () => {
            if (op === 'findFirst') return null;
            if (op === 'findMany') return [];
            if (op === 'count') return 0;
            return { count: 0 };
          };
        },
      },
    );
  prisma.class = model();
  prisma.teacherClass = model();
  prisma.user = model();
  prisma.auditLog = model();
  return { prisma, rawQueries };
}

function makeRegistry(prisma: unknown): ClassRegistryService {
  return new ClassRegistryService(prisma as never, { write: async () => ({}) } as never);
}

function sqlOf(sql: unknown): { text: string; values: unknown[] } {
  const s = sql as { strings: string[]; values: unknown[] };
  return { text: s.strings.join(" "), values: s.values };
}

describe('报告章节写入 · 目标人必须显式', () => {
  it('教师未指定学生 → 报错，且不发出任何写库 SQL', async () => {
    const { prisma, rawQueries } = makePrismaStub();
    const ext = new V2ExtService(prisma as never, makeRegistry(prisma));

    await expect(
      ext.saveReportSection(TEACHER, { section_key: 'teacher_comment', title: '教师评语', body: 'x' }),
    ).rejects.toMatchObject({ httpStatus: 400 });

    // 关键：一条 SQL 都不能发出去，否则就是又写错地方了
    expect(rawQueries.filter((s) => sqlOf(s).text.includes('INSERT'))).toHaveLength(0);
  });

  it('管理员未指定学生 → 同样报错', async () => {
    const { prisma, rawQueries } = makePrismaStub();
    const ext = new V2ExtService(prisma as never, makeRegistry(prisma));

    await expect(
      ext.saveReportSection(ADMIN, { section_key: 'teacher_comment', title: '教师评语', body: 'x' }),
    ).rejects.toMatchObject({ httpStatus: 400 });

    expect(rawQueries.filter((s) => sqlOf(s).text.includes('INSERT'))).toHaveLength(0);
  });

  it('教师指定学生 → 章节写到该学生名下', async () => {
    const { prisma, rawQueries } = makePrismaStub();
    const ext = new V2ExtService(prisma as never, makeRegistry(prisma));

    await ext.saveReportSection(TEACHER, {
      student_id: TARGET_STUDENT,
      section_key: 'teacher_comment',
      title: '教师评语',
      body: '本学期表现稳定',
    });

    const inserts = rawQueries.filter((s) => sqlOf(s).text.includes('INSERT INTO v2_report_sections'));
    expect(inserts).toHaveLength(1);
    const { text, values } = sqlOf(inserts[0]);
    // 第一个参数就是 student_id —— 必须是被指定的学生
    expect(text).toContain('student_id');
    expect(values[0]).toBe(TARGET_STUDENT);
    // 教师 id 只会出现在 author_id（记录作者），不能出现在 student_id 位置
    expect(values[0]).not.toBe(TEACHER.id);
  });

  it('学生本人写章节 → 落在自己名下（不需要指定 student_id）', async () => {
    const { prisma, rawQueries } = makePrismaStub();
    const ext = new V2ExtService(prisma as never, makeRegistry(prisma));

    await ext.saveReportSection(STUDENT, {
      section_key: 'self_review',
      title: '学生自评',
      body: '这学期我学会了焊接',
    });

    const inserts = rawQueries.filter((s) => sqlOf(s).text.includes('INSERT INTO v2_report_sections'));
    expect(inserts).toHaveLength(1);
    expect(sqlOf(inserts[0]).values).toContain(STUDENT.id);
  });

  it('读操作仍允许缺省：教师查报告章节不报错（查看自己合理）', async () => {
    const { prisma } = makePrismaStub();
    const ext = new V2ExtService(prisma as never, makeRegistry(prisma));

    const res = await ext.reportSections(TEACHER, {});
    expect(res.student_id).toBe(TEACHER.id);
  });
});

describe('报告章节富文本 · is_html 落库', () => {
  it('is_html=true 时写 is_html 列并清洗正文', async () => {
    const { prisma, rawQueries } = makePrismaStub();
    const ext = new V2ExtService(prisma as never, makeRegistry(prisma));

    await ext.saveReportSection(TEACHER, {
      student_id: TARGET_STUDENT,
      section_key: 'teacher_comment',
      title: '教师评语',
      body: '<p>有<strong>粗体</strong></p><script>alert(1)</script>',
      is_html: true,
    });

    const inserts = rawQueries.filter((s) => sqlOf(s).text.includes('INSERT INTO v2_report_sections'));
    expect(inserts).toHaveLength(1);
    const { text, values } = sqlOf(inserts[0]);
    expect(text).toContain('is_html');
    const body = values.find((v) => typeof v === 'string' && v.includes('<strong>')) as string;
    expect(body).toContain('<strong>粗体</strong>');
    expect(body).not.toMatch(/<script/i);
  });

  it('is_html 缺省时按纯文本存，不带 is_html=true', async () => {
    const { prisma, rawQueries } = makePrismaStub();
    const ext = new V2ExtService(prisma as never, makeRegistry(prisma));

    await ext.saveReportSection(TEACHER, {
      student_id: TARGET_STUDENT,
      section_key: 'teacher_comment',
      title: '教师评语',
      body: '普通一段话 <script>alert(1)</script>',
    });

    const inserts = rawQueries.filter((s) => sqlOf(s).text.includes('INSERT INTO v2_report_sections'));
    const { values } = sqlOf(inserts[0]);
    const body = values.find((v) => typeof v === 'string' && v.includes('普通一段话')) as string;
    // 纯文本原样存（不做 HTML 清洗），前端也不会当 HTML 渲染
    expect(body).toContain('<script>alert(1)</script>');
    expect(values).toContain(false);
  });
});
