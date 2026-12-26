import { WxService } from "../../src/modules/auth/wx.service";

type Row = { id: string; deletedAt: Date | null; status: string; approvalStatus: string; phone?: string };

/** 只测 WxService 里的判定逻辑，不碰真实微信接口与数据库。 */
function makeService(opts: {
  bindings?: Array<{ id: string; openid: string; userId: string; user: Row }>;
  users?: Row[];
}) {
  const bindings = [...(opts.bindings ?? [])];
  const users = [...(opts.users ?? [])];
  const prisma = {
    wxBinding: {
      findFirst: async ({ where }: { where: { openid?: string; userId?: string } }) =>
        bindings.find((b) => (where.openid ? b.openid === where.openid : b.userId === where.userId)) ??
        null,
      create: async ({ data }: { data: { openid: string; userId: string } }) => {
        const user = users.find((u) => u.id === data.userId)!;
        const row = { id: `b${bindings.length + 1}`, ...data, user };
        bindings.push(row);
        return row;
      },
      update: async ({ where, data }: { where: { id: string }; data: { userId: string } }) => {
        const row = bindings.find((b) => b.id === where.id)!;
        row.userId = data.userId;
        row.user = users.find((u) => u.id === data.userId)!;
        return row;
      },
      deleteMany: async () => ({ count: 0 }),
    },
    user: {
      findFirst: async ({ where }: { where: { phone: string } }) =>
        users.find((u) => u.phone === where.phone && !u.deletedAt) ?? null,
    },
  };
  return new WxService(prisma as never);
}

const student: Row = {
  id: "u1",
  deletedAt: null,
  status: "active",
  approvalStatus: "approved",
  phone: "13800138000",
};

describe("微信绑定", () => {
  it("手机号未登记时拒绝，不静默建号", async () => {
    const svc = makeService({ users: [] });
    await expect(svc.bindByPhone("openid-a", "13800138000")).rejects.toMatchObject({
      code: 40101,
    });
  });

  it("手机号与在册账号一致时建立绑定", async () => {
    const svc = makeService({ users: [student] });
    const user = await svc.bindByPhone("openid-a", "138-0013-8000");
    expect(user.id).toBe("u1");
  });

  it("手机号格式不对直接拒绝，不去查库", async () => {
    const svc = makeService({ users: [student] });
    await expect(svc.bindByPhone("openid-a", "1380013800")).rejects.toMatchObject({
      code: 40001,
    });
  });

  it("已绑定的微信再次绑定沿用原账号", async () => {
    const svc = makeService({
      bindings: [{ id: "b1", openid: "openid-a", userId: "u1", user: student }],
      users: [student],
    });
    const user = await svc.bindByPhone("openid-a", "13800138000");
    expect(user.id).toBe("u1");
  });

  it("停用或未审核的账号换取 openid 登录时返回 null", async () => {
    const pending: Row = { ...student, id: "u2", approvalStatus: "pending" };
    const svc = makeService({
      bindings: [{ id: "b2", openid: "openid-b", userId: "u2", user: pending }],
    });
    expect(await svc.findByOpenid("openid-b")).toBeNull();
  });

  it("手机号脱敏只露前三后四", () => {
    const svc = makeService({});
    expect(svc.maskPhone("13800138000")).toBe("138****8000");
  });
});
