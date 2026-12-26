/**
 * 成长档案 Excel 导出 · 服务接线测试
 * buildGrowth 必须复用 GrowthSuiteService.exportGrowth 的聚合结果（单一数据源），
 * 不能自己另写一遍 SQL（否则与 JSON 版口径漂移）。
 */
import { ExportsService } from "../../src/modules/exports/exports.service";
import { AuthUser } from "../../src/common/guards/auth.types";

const actor = { id: "admin-1", name: "管理员", role: "admin" } as AuthUser;

const aggregate = {
  student: { name: "张三", class_name: "高一二班" },
  school_year: "2025-2026",
  exported_at: "2026-12-15T00:00:00.000Z",
  projects: [{ title: "桥梁承重", status: "active" }],
  records: [], scales: [], sessions: [], contributions: [], assessments: [], snapshots: [],
};

describe("成长档案 Excel 导出服务", () => {
  it("复用 exportGrowth 聚合数据，产出 xlsx Buffer（PK 头）", async () => {
    const growth = { exportGrowth: jest.fn().mockResolvedValue(aggregate) };
    const service = new ExportsService({} as never, growth as never);
    const buf = await service.buildGrowth(actor, "student-1", "2025-2026");
    expect(Buffer.isBuffer(buf)).toBe(true);
    expect(buf.subarray(0, 2).toString()).toBe("PK"); // xlsx 是 zip
    expect(growth.exportGrowth).toHaveBeenCalledWith(
      actor,
      expect.objectContaining({ student_id: "student-1", school_year: "2025-2026", format: "xlsx" }),
    );
  });

  it("导出审计留痕由 exportGrowth 负责，service 不重复写库", async () => {
    const growth = { exportGrowth: jest.fn().mockResolvedValue(aggregate) };
    const prisma = {}; // 没有任何 prisma 方法被调用
    const service = new ExportsService(prisma as never, growth as never);
    await service.buildGrowth(actor, "student-1", undefined);
    expect(Object.keys(prisma)).toHaveLength(0);
  });
});
