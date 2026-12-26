/**
 * V2.7.13 · 成果删除申请的归属校验
 *
 * 业务规则：成果由教师 / 管理员创建并指定学生（authorId），
 * 学生只能对自己名下的成果发起删除申请。
 *
 * 回归点：submit 只按 showcase_id 查成果，未校验 authorId === actor.id。
 * 学生 A 拿学生 B 的成果 id 提交删除申请会成功，审核通过后误删 B 的成果。
 */
import { ShowcaseDeletionService } from "../../src/modules/showcases/showcase-deletion.service";
import { AuthUser } from "../../src/common/guards/auth.types";

const STUDENT_A = {
  id: "11111111-1111-1111-1111-111111111111",
  role: "student",
  name: "学生甲",
  tokenVer: 1,
  mustChangePassword: false,
} as AuthUser;

const STUDENT_B_ID = "22222222-2222-2222-2222-222222222222";
const SHOWCASE_B = "bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb";
const TEACHER = {
  id: "33333333-3333-3333-3333-333333333333",
  role: "teacher",
  name: "教师",
  tokenVer: 1,
  mustChangePassword: false,
} as AuthUser;

function makeSvc(authorId: string | null, createSpy: jest.Mock) {
  const prisma = {
    showcase: {
      findFirst: async () => ({ id: SHOWCASE_B, title: "B的成果", authorId }),
    },
    showcaseDeletionRequest: {
      findFirst: async () => null,
      create: createSpy,
    },
    user: { findMany: async () => [] },
  };
  const audit = { write: jest.fn().mockResolvedValue(undefined) };
  const mailer = { send: jest.fn().mockResolvedValue(undefined) };
  return new ShowcaseDeletionService(prisma as never, audit as never, mailer as never);
}

describe("V2.7.13 · 成果删除申请归属校验", () => {
  it("学生为他人成果提交删除申请被拒（403），不落库", async () => {
    const create = jest.fn();
    const svc = makeSvc(STUDENT_B_ID, create);
    await expect(
      svc.submit(STUDENT_A, { showcase_id: SHOWCASE_B, reason: "想删" } as never),
    ).rejects.toThrow();
    expect(create).not.toHaveBeenCalled();
  });

  it("学生为自己名下的成果提交删除申请可通过归属校验", async () => {
    const create = jest.fn().mockResolvedValue({ id: "r1", status: "pending", reason: null });
    const svc = makeSvc(STUDENT_A.id, create);
    const out = await svc.submit(STUDENT_A, { showcase_id: SHOWCASE_B, reason: "我自己的" } as never);
    expect(create).toHaveBeenCalled();
    expect(out).toMatchObject({ status: "pending" });
  });

  it("教师 / 管理员可代提交（不受作者归属限制）", async () => {
    const create = jest.fn().mockResolvedValue({ id: "r2", status: "pending", reason: null });
    const svc = makeSvc(STUDENT_B_ID, create);
    const out = await svc.submit(TEACHER, { showcase_id: SHOWCASE_B, reason: "代学生提交" } as never);
    expect(create).toHaveBeenCalled();
    expect(out).toMatchObject({ status: "pending" });
  });
});
