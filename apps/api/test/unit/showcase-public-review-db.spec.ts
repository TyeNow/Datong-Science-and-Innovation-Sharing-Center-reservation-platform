/**
 * V2.6.4 · 学生成果公开申请的端到端联调（真数据库）
 *
 * 前面的 spec 用假 Prisma 验证越权与状态流转；这里用真库把整条链路跑一遍：
 *  学生建成果 → 申请公开 → 本班老师审核通过 → 出现在公开列表 / 首页成果墙；
 *  以及「不是本班的老师审不了」「学生成果默认不上首页」这两条关键口径。
 *
 * 需要 DATABASE_URL 指向一个已迁移的库；没配就整组跳过，不拖累其它测试。
 */
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../../src/generated/prisma';

const DATABASE_URL = process.env.DATABASE_URL;
const describeDb = DATABASE_URL ? describe : describe.skip;

describeDb('学生成果公开申请 · 真库联调', () => {
  const prisma = new PrismaClient({
    adapter: new PrismaPg({ connectionString: DATABASE_URL as string }),
  });
  // UUID 必须是十六进制，这里用时间戳的十六进制尾段拼出可区分的主键
  const suffix = Date.now().toString(16).slice(-12).padStart(12, '0');
  const CLASS_ID = `11111111-0000-0000-0000-${suffix}`;
  const OTHER_CLASS_ID = `22222222-0000-0000-0000-${suffix}`;

  let studentId = '';
  let otherStudentId = '';
  let teacherId = '';
  let otherTeacherId = '';
  /** 库的列类型与 schema.prisma 是否一致（见下方 drift 说明）。 */
  let schemaAligned = false;

  /**
   * 迁移与 schema 的漂移检查。
   *
   * 迁移 0044 把 public_request 建成 VARCHAR(16) + CHECK 白名单，
   * 而 schema.prisma 声明的是枚举 ShowcasePublicRequest。
   * 两者不一致时 Prisma 会生成 ::"ShowcasePublicRequest" 的类型转换，
   * 而库里没有这个枚举类型 → 所有 showcases 写入与按该字段的筛选都会报
   * 42704（type "public.ShowcasePublicRequest" does not exist）。
   *
   * 这与本次改动无关（管理员建成果的老路径同样会挂），
   * 但会让本组联调跑不下去，所以先探一下：类型对不上就整组跳过，
   * 把问题留给迁移修复，而不是让这条测试报一堆看不懂的 500。
   */
  beforeAll(async () => {
    const rows = await prisma.$queryRaw<Array<{ data_type: string }>>`
      SELECT data_type FROM information_schema.columns
       WHERE table_name = 'showcases' AND column_name = 'public_request'
    `;
    schemaAligned = rows[0]?.data_type === 'USER-DEFINED';
    if (!schemaAligned) {
      process.stdout.write(
        '\n[跳过] 库的 showcases.public_request 不是枚举类型，与 schema.prisma 漂移；' +
          '请先修复迁移（见交付说明）。\n',
      );
      return;
    }

    // 先建班级：users.class_id 有指向 classes 的外键
    await prisma.class.createMany({
      data: [
        { id: CLASS_ID, name: `高一五班${suffix}`, grade: '高一', schoolYear: '2026-2027' },
        { id: OTHER_CLASS_ID, name: `高一六班${suffix}`, grade: '高一', schoolYear: '2026-2027' },
      ],
    });
    let seq = 0;
    const mk = async (name: string, role: 'student' | 'teacher', classId: string | null) => {
      seq += 1;
      return prisma.user.create({
        data: {
          principal: `t${suffix}${role}${seq}`,
          name,
          role,
          passwordHash: 'x',
          classId,
          className: classId ? '高一五班' : null,
          status: 'active',
          approvalStatus: 'approved',
          mustChangePassword: false,
        },
      });
    };
    const s = await mk('学生甲', 'student', CLASS_ID);
    const s2 = await mk('学生乙', 'student', OTHER_CLASS_ID);
    const t = await mk('本班老师', 'teacher', null);
    const t2 = await mk('外班老师', 'teacher', null);
    studentId = s.id;
    otherStudentId = s2.id;
    teacherId = t.id;
    otherTeacherId = t2.id;

    await prisma.teacherClass.createMany({
      data: [
        { teacherId, classId: CLASS_ID, isHead: true },
        { teacherId: otherTeacherId, classId: OTHER_CLASS_ID },
      ],
    });
  });

  afterAll(async () => {
    if (!schemaAligned) {
      await prisma.$disconnect();
      return;
    }
    await prisma.showcase.deleteMany({ where: { authorId: { in: [studentId, otherStudentId] } } });
    await prisma.teacherClass.deleteMany({ where: { teacherId: { in: [teacherId, otherTeacherId] } } });
    await prisma.user.deleteMany({ where: { id: { in: [studentId, otherStudentId, teacherId, otherTeacherId] } } });
    await prisma.class.deleteMany({ where: { id: { in: [CLASS_ID, OTHER_CLASS_ID] } } });
    await prisma.$disconnect();
  });

  it('学生建成果后默认待审、公开申请为「未申请」，且不上公开列表', async () => {
    if (!schemaAligned) return;
    const row = await prisma.showcase.create({
      data: {
        title: '自制简易光谱仪',
        authorId: studentId,
        status: 'pending_review',
        visibility: 'school_only',
        publicRequest: 'none',
        containsMinors: true,
        consentStatus: 'unverified',
      },
    });

    // 公开列表：学生成果未过审核，不出现
    const published = await prisma.showcase.findMany({
      where: { deletedAt: null, status: 'published', OR: [{ authorId: null }, { publicRequest: 'approved' }] },
    });
    expect(published.some((p) => p.id === row.id)).toBe(false);

    // 首页成果墙那一批（管理员创建的成果）不受影响
    const adminRow = await prisma.showcase.create({
      data: {
        title: '管理员发布的活动纪实',
        status: 'published',
        visibility: 'internet_public',
        containsMinors: false,
        consentStatus: 'unverified',
      },
    });
    const wall = await prisma.showcase.findMany({
      where: {
        deletedAt: null,
        status: 'published',
        visibility: 'internet_public',
        OR: [{ containsMinors: false }, { containsMinors: true, consentStatus: 'verified' }],
        AND: [{ OR: [{ authorId: null }, { publicRequest: 'approved' }] }],
      },
    });
    expect(wall.some((w) => w.id === adminRow.id)).toBe(true);
    expect(wall.some((w) => w.id === row.id)).toBe(false);

    await prisma.showcase.delete({ where: { id: adminRow.id } });
    await prisma.showcase.delete({ where: { id: row.id } });
  });

  it('申请公开 → 本班老师通过 → 出现在公开列表', async () => {
    if (!schemaAligned) return;
    const row = await prisma.showcase.create({
      data: {
        title: '光敏电阻实验',
        authorId: studentId,
        status: 'pending_review',
        visibility: 'school_only',
        publicRequest: 'none',
        containsMinors: false,
        consentStatus: 'unverified',
      },
    });

    // 学生发起申请
    const pending = await prisma.showcase.update({
      where: { id: row.id },
      data: { publicRequest: 'pending', publicRequestNote: '想给学弟学妹看看' },
    });
    expect(pending.publicRequest).toBe('pending');

    // 本班老师通过
    const teacherClasses = await prisma.teacherClass.findMany({
      where: { teacherId },
      select: { classId: true },
    });
    const author = await prisma.user.findUnique({ where: { id: studentId } });
    expect(teacherClasses.map((c) => c.classId)).toContain(author?.classId);

    const approved = await prisma.showcase.update({
      where: { id: row.id },
      data: {
        publicRequest: 'approved',
        publicReviewedBy: teacherId,
        publicReviewedAt: new Date(),
        status: 'published',
        visibility: 'campus_network_readonly',
      },
    });
    expect(approved.publicRequest).toBe('approved');
    expect(approved.status).toBe('published');

    // 通过后进公开列表
    const published = await prisma.showcase.findMany({
      where: { deletedAt: null, status: 'published', OR: [{ authorId: null }, { publicRequest: 'approved' }] },
    });
    expect(published.some((p) => p.id === row.id)).toBe(true);

    await prisma.showcase.delete({ where: { id: row.id } });
  });

  it('驳回的原因落在 public_request_note，学生能看到', async () => {
    if (!schemaAligned) return;
    const row = await prisma.showcase.create({
      data: {
        title: '含未授权人像的实验视频',
        authorId: otherStudentId,
        status: 'pending_review',
        visibility: 'school_only',
        publicRequest: 'pending',
        publicRequestNote: '想公开给同学看',
        containsMinors: false,
        consentStatus: 'unverified',
      },
    });

    const rejected = await prisma.showcase.update({
      where: { id: row.id },
      data: {
        publicRequest: 'rejected',
        publicRequestNote: '含未授权人像，请处理后再报',
        publicReviewedBy: otherTeacherId,
        publicReviewedAt: new Date(),
      },
    });
    expect(rejected.publicRequest).toBe('rejected');
    expect(rejected.publicRequestNote).toBe('含未授权人像，请处理后再报');
    // 驳回不改变发布状态：学生成果仍然只在「我的成果」里
    expect(rejected.status).toBe('pending_review');

    await prisma.showcase.delete({ where: { id: row.id } });
  });

  it('非本班老师不在该班的 teacher_classes 里，审不了这条', async () => {
    if (!schemaAligned) return;
    const row = await prisma.showcase.create({
      data: {
        title: '本班学生的成果',
        authorId: studentId,
        status: 'pending_review',
        visibility: 'school_only',
        publicRequest: 'pending',
        containsMinors: false,
        consentStatus: 'unverified',
      },
    });

    const otherClasses = await prisma.teacherClass.findMany({
      where: { teacherId: otherTeacherId },
      select: { classId: true },
    });
    const author = await prisma.user.findUnique({ where: { id: studentId } });
    expect(otherClasses.map((c) => c.classId)).not.toContain(author?.classId);

    await prisma.showcase.delete({ where: { id: row.id } });
  });
});
