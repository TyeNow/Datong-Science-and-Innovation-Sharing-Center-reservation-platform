import { UsersService } from "../../src/modules/users/users.service";
import { UsersRepository } from "../../src/modules/users/users.repository";

/**
 * 学生下拉必须「先有数据再搜」。
 *
 * 之前后端对关键词少于 2 个字符直接返回空数组，前端打开下拉只能看到「暂无数据」，
 * 老师得先猜出学生名字里的两个字才看得到人。现在关键词为空时返回一份默认名单。
 */
describe("查找学生", () => {
  const students = [
    { id: "u1", principal: "高一(1)班 张三", name: "张三", className: "高一(1)班" },
    { id: "u2", principal: "高一(2)班 李四", name: "李四", className: "高一(2)班" },
  ];

  /** 仓储层返回 PrismaPromise，这里只需要 Promise 语义，测试里不必绑 Prisma 类型 */
  function service(repo: Record<string, unknown>) {
    return new UsersService(
      repo as unknown as UsersRepository,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
    );
  }

  it("关键词为空时返回默认名单（不报错、不返回空数组）", async () => {
    const calls: Array<[string | undefined, number]> = [];
    const svc = service({
      searchStudents: async (kw: string | undefined, take: number) => {
        calls.push([kw, take]);
        return students;
      },
    });
    const rows = await svc.searchStudents(undefined);
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({ id: "u1", name: "张三", class_name: "高一(1)班" });
    // 空关键词走默认名单，条数放宽到 50
    expect(calls[0][0]).toBe("");
    expect(calls[0][1]).toBe(50);
  });

  it("空串与纯空格都按「不筛选」处理", async () => {
    const svc = service({
      searchStudents: async (kw: string | undefined, take: number) => {
        expect(kw).toBe("");
        expect(take).toBe(50);
        return students;
      },
    });
    await expect(svc.searchStudents("")).resolves.toHaveLength(2);
    await expect(svc.searchStudents("   ")).resolves.toHaveLength(2);
  });

  it("有关键词时照常搜，且返回班级便于分辨同名学生", async () => {
    const svc = service({
      searchStudents: async (kw: string | undefined, take: number) => {
        expect(kw).toBe("张");
        expect(take).toBe(20);
        return [students[0]];
      },
    });
    const rows = await svc.searchStudents("张");
    expect(rows).toHaveLength(1);
    expect(rows[0].class_name).toBe("高一(1)班");
  });

  it("班级为空时给出 null，不伪造空串", async () => {
    const svc = service({
      searchStudents: async () => [{ id: "u3", principal: "王五", name: "王五", className: null }],
    });
    const rows = await svc.searchStudents("王");
    expect(rows[0].class_name).toBeNull();
  });

  it("仓储层：空关键词不下 OR 过滤，并带上班级字段", async () => {
    const findMany = jest.fn().mockResolvedValue([]);
    const repo = new UsersRepository({ user: { findMany } } as never);
    await repo.searchStudents("", 50);
    const args = findMany.mock.calls[0][0] as {
      where: Record<string, unknown>;
      select: Record<string, unknown>;
      take: number;
    };
    expect(args.where.OR).toBeUndefined();
    expect(args.where.role).toBe("student");
    expect(args.select.className).toBe(true);
    expect(args.take).toBe(50);
  });

  it("仓储层：有关键词时才按学号或姓名模糊匹配", async () => {
    const findMany = jest.fn().mockResolvedValue([]);
    const repo = new UsersRepository({ user: { findMany } } as never);
    await repo.searchStudents("张", 20);
    const args = findMany.mock.calls[0][0] as { where: { OR: unknown[] } };
    expect(args.where.OR).toHaveLength(2);
  });
});
