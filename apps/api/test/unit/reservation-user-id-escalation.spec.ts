/**
 * V2.7.13 · 预约列表 user_id 越权
 *
 * 业务规则：教师只能看自己名下的预约，学生只能看自己名下 + 开放课程。
 * query.user_id 是管理员筛选申请人的参数；非管理员传它不能突破角色范围。
 *
 * 回归点：buildWhere 先按角色写 where.userId = actor.id，
 * 随后 query.user_id 无条件覆盖，导致教师传他人 UUID 可读他人预约，
 * 列表与 CSV 导出都走这套 where。
 */
import { ReservationsService } from "../../src/modules/reservations/reservations.service";
import { AuthUser } from "../../src/common/guards/auth.types";

const TEACHER: AuthUser = {
  id: "11111111-1111-1111-1111-111111111111",
  role: "teacher",
  name: "教师甲",
  tokenVer: 1,
  mustChangePassword: false,
} as AuthUser;

const STUDENT: AuthUser = {
  id: "22222222-2222-2222-2222-222222222222",
  role: "student",
  name: "学生甲",
  tokenVer: 1,
  mustChangePassword: false,
} as AuthUser;

const ADMIN: AuthUser = {
  id: "33333333-3333-3333-3333-333333333333",
  role: "admin",
  name: "管理员",
  tokenVer: 1,
  mustChangePassword: false,
} as AuthUser;

const OTHER = "99999999-9999-9999-9999-999999999999";

function makeSvc(): ReservationsService {
  return new ReservationsService(
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
  );
}

/** buildWhere 是私有方法，这里用 any 直接取到 where，专注验证筛选条件本身 */
function where(actor: AuthUser, query: Record<string, string | undefined>) {
  return (makeSvc() as unknown as {
    buildWhere: (a: AuthUser, q: Record<string, string | undefined>) => Record<string, unknown>;
  }).buildWhere(actor, query);
}

describe("V2.7.13 · 预约列表 user_id 越权", () => {
  it("教师传他人 user_id 抛 403，不得越权读取", () => {
    expect(() => where(TEACHER, { user_id: OTHER })).toThrow();
  });

  it("学生传他人 user_id 抛 403，不得越权读取", () => {
    expect(() => where(STUDENT, { user_id: OTHER })).toThrow();
  });

  it("非管理员传自己的 user_id 不破坏角色范围（学生保留 open_course 的 OR）", () => {
    const tw = where(TEACHER, { user_id: TEACHER.id }) as { userId?: string };
    expect(tw.userId).toBe(TEACHER.id);

    const sw = where(STUDENT, { user_id: STUDENT.id }) as { userId?: string; OR?: unknown[] };
    expect(sw.userId).toBeUndefined(); // 不被覆盖
    expect(sw.OR).toBeDefined(); // 自己的预约 + 开放课程范围保持
  });

  it("管理员传 user_id 仍可按申请人筛选", () => {
    const w = where(ADMIN, { user_id: OTHER }) as { userId?: string };
    expect(w.userId).toBe(OTHER);
  });
});
