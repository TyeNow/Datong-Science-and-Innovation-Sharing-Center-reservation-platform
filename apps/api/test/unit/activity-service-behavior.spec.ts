/**
 * 活动与比赛 · 服务行为测试（真实执行纯函数与 service 分支）
 */
import { ActivitiesService } from "../../src/modules/activities/activities.service";
import {
  canStudentSubmit,
  canTransition,
  requireTransition,
  visibleStatuses,
  visibleVisibility,
} from "../../src/modules/activities/activity-visibility";
import { AuthUser } from "../../src/common/guards/auth.types";

const admin = { id: "a", role: "admin" } as AuthUser;
const teacher = { id: "t", role: "teacher" } as AuthUser;
const student = { id: "s", role: "student" } as AuthUser;

describe("可见性与状态规则", () => {
  it("可见范围按角色隔离", () => {
    expect(visibleVisibility(admin.role)).toEqual(["teacher", "student", "both"]);
    expect(visibleVisibility(teacher.role)).toEqual(["teacher", "both"]);
    expect(visibleVisibility(student.role)).toEqual(["student", "both"]);
  });

  it("非管理员只见已发布", () => {
    expect(visibleStatuses(admin.role)).toContain("draft");
    expect(visibleStatuses(teacher.role)).toEqual(["published"]);
    expect(visibleStatuses(student.role)).toEqual(["published"]);
  });

  it("状态流转闭环，非法流转抛错", () => {
    expect(canTransition("draft", "published")).toBe(true);
    expect(canTransition("published", "off_shelf")).toBe(true);
    expect(canTransition("off_shelf", "published")).toBe(true);
    expect(canTransition("draft", "off_shelf")).toBe(false);
    expect(() => requireTransition("off_shelf", "draft")).toThrow();
  });

  it("学生提交需已发布+可见对象含学生+未过期", () => {
    const now = new Date("2026-11-27T00:00:00Z");
    expect(canStudentSubmit("student", "both", "published", null, now)).toBe(true);
    expect(canStudentSubmit("student", "teacher", "published", null, now)).toBe(false);
    expect(canStudentSubmit("student", "student", "draft", null, now)).toBe(false);
    expect(canStudentSubmit("student", "student", "published", new Date("2026-11-01T00:00:00Z"), now)).toBe(false);
    expect(canStudentSubmit("teacher", "both", "published", null, now)).toBe(false);
  });
});

describe("提交服务行为", () => {
  function makeSvc(opts: {
    notice?: Record<string, unknown>;
    create?: jest.Mock;
    findExisting?: Record<string, unknown> | null;
  }) {
    const notice = opts.notice ?? { visibility: "both", status: "published", deadlineAt: null, title: "活动" };
    const prisma = {
      activityNotice: {
        findFirst: jest.fn().mockResolvedValue(notice),
        findUnique: jest.fn(),
        create: jest.fn(),
        update: jest.fn(),
        count: jest.fn().mockResolvedValue(0),
      },
      activitySubmission: {
        create: opts.create ?? jest.fn().mockResolvedValue({ id: "sub1" }),
        findFirst: jest.fn().mockResolvedValue(opts.findExisting ?? null),
        update: jest.fn().mockResolvedValue({ id: "sub1" }),
        count: jest.fn().mockResolvedValue(0),
      },
      mediaObject: { findUnique: jest.fn().mockResolvedValue({ detectedType: "application/pdf" }) },
    };
    const audit = { write: jest.fn().mockResolvedValue(undefined) };
    const uploads = { read: jest.fn().mockResolvedValue({ buffer: Buffer.from("x"), contentType: "application/pdf" }) };
    return { svc: new ActivitiesService(prisma as never, audit as never, uploads as never), prisma, uploads };
  }

  const dto = {
    work_title: "作品",
    direction: "交互教学课件",
    description: "这是作品说明文字",
  };

  it("学生对已发布且可见的活动提交成功", async () => {
    const { svc, prisma } = makeSvc({});
    const out = await svc.submit(student, "n1", dto);
    expect(out.status).toBe("submitted");
    expect(prisma.activitySubmission.create).toHaveBeenCalled();
  });

  it("活动是草稿时拒绝提交", async () => {
    const { svc, prisma } = makeSvc({ notice: { visibility: "both", status: "draft", deadlineAt: null, title: "x" } });
    await expect(svc.submit(student, "n1", dto)).rejects.toThrow();
    expect(prisma.activitySubmission.create).not.toHaveBeenCalled();
  });

  it("可见性为 teacher 时学生不能提交", async () => {
    const { svc, prisma } = makeSvc({ notice: { visibility: "teacher", status: "published", deadlineAt: null, title: "x" } });
    await expect(svc.submit(student, "n1", dto)).rejects.toThrow();
    expect(prisma.activitySubmission.create).not.toHaveBeenCalled();
  });

  it("数据库部分唯一索引冲突（P2002）转成明确冲突错误", async () => {
    const create = jest.fn().mockRejectedValue({ code: "P2002" });
    const { svc } = makeSvc({ create });
    await expect(svc.submit(student, "n1", dto)).rejects.toMatchObject({ code: 40912 });
  });

  it("编辑自己的提交走 update，不新建", async () => {
    const { svc, prisma } = makeSvc({ findExisting: { id: "sub1" } });
    const out = await svc.updateSubmission(student, "n1", dto);
    expect(out.status).toBe("submitted");
    expect(prisma.activitySubmission.update).toHaveBeenCalled();
  });

  it("学生详情里的 mine 用 snake_case，前端表单才能回填", async () => {
    const notice = {
      id: "n1",
      title: "学生参赛",
      content: "<p>正文</p>",
      visibility: "student",
      status: "published",
      deadlineAt: null,
      attachments: [],
      createdById: "a",
      publishedAt: new Date("2026-11-27T00:00:00Z"),
      createdAt: new Date("2026-11-27T00:00:00Z"),
      updatedAt: new Date("2026-11-27T00:00:00Z"),
      _count: { submissions: 1 },
    };
    const mine = {
      id: "sub1",
      workTitle: "我的作品",
      direction: "交互教学课件",
      description: "这是作品说明文字",
      contact: null,
      attachments: [],
      createdAt: new Date("2026-11-27T00:00:00Z"),
      updatedAt: new Date("2026-11-27T00:00:00Z"),
    };
    const { svc } = makeSvc({ notice, findExisting: mine });
    const out = await svc.detail(student, "n1") as { mine: { work_title: string } | null };
    expect(out.mine).toMatchObject({
      id: "sub1",
      work_title: "我的作品",
      direction: "交互教学课件",
      created_at: mine.createdAt,
    });
    expect(out.mine).not.toHaveProperty("workTitle");
  });

  it("管理员下载附件传 allowNonImage=true", async () => {
    const { svc, uploads } = makeSvc({});
    await svc.downloadAttachment(admin, "11111111-1111-1111-1111-111111111111");
    expect(uploads.read).toHaveBeenCalledWith("11111111-1111-1111-1111-111111111111", true);
  });
});
