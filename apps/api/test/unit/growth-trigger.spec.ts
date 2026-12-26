import { GrowthPipelineService } from "../../src/modules/v2/growth-pipeline.service";

/**
 * 回归守卫：预约一旦变成 approved，就必须开出成长实验会话。
 *
 * 背景（V2.1 实测发现的真缺陷）：开卡动作原本只挂在 `reservations.approve()` 里，
 * 于是两条**真实存在的业务主路径**永远开不出档案，成长线 17 张表全空：
 *   1) 管理员自己建预约 —— 管理员即最终审核人，创建时直接 approved，绕过 approve()；
 *   2) 学生自主实验申请 —— 审核的是 experiment_request，批准时直接 UPDATE 预约状态。
 * 而学生端根本没有「直接调 reservations.approve」的入口，所以第 2 条是**唯一主路径**。
 *
 * 这里用静态断言锁住三个触发点，避免以后重构时又漏掉某一条。
 */
describe("成长开卡触发点", () => {
  const SRC_RESERVATIONS = "src/modules/reservations/reservations.service.ts";
  const SRC_REQUESTS = "src/modules/experiment-requests/experiment-requests.service.ts";
  const SRC_PIPELINE = "src/modules/v2/growth-pipeline.service.ts";

  async function readSrc(rel: string): Promise<string> {
    const { readFileSync } = await import("fs");
    const { join } = await import("path");
    return readFileSync(join(__dirname, "..", "..", rel), "utf-8");
  }

  it("流水线提供「已通过预约 → 开卡」的统一入口", async () => {
    const src = await readSrc(SRC_PIPELINE);
    expect(src).toContain("openSessionForApprovedReservation");
    // 非学生预约不占学生成长线：入口必须按 role 过滤。
    expect(src).toMatch(/role\s*!==\s*['"]student['"]/);
    // 幂等：重复触发不得产生第二个会话（created 为假时直接返回）。
    expect(src).toContain("if (!session.created)");
  });

  it("管理员建预约（直接生效）也触发开卡", async () => {
    const src = await readSrc(SRC_RESERVATIONS);
    // create() 里 status === "approved" 的分支必须显式开卡。
    expect(src).toMatch(/status\s*===\s*["']approved["'][\s\S]{0,400}openSessionForApprovedReservation/);
  });

  it("审核通过时仍触发开卡（教师/管理员在预约列表里直接批）", async () => {
    const src = await readSrc(SRC_RESERVATIONS);
    expect(src).toMatch(/openGrowthSession[\s\S]{0,200}openSessionForApprovedReservation/);
  });

  it("学生自主实验申请通过后触发开卡", async () => {
    const src = await readSrc(SRC_REQUESTS);
    // approve() 里要把关联预约的 id 带出来并交给流水线。
    expect(src).toMatch(/reservationId[\s\S]{0,3000}openSessionForApprovedReservation/);
  });

  it("开卡入口对非学生与非学生预约安全（教师/管理员自约不建档案）", async () => {
    const { readFileSync } = await import("fs");
    const { join } = await import("path");
    const src = readFileSync(join(__dirname, "..", "..", SRC_PIPELINE), "utf-8");
    // 入口必须先查预约的归属人角色，再决定是否开卡。
    expect(src).toMatch(/reservation\.findFirst/);
    expect(src).toMatch(/user:\s*\{\s*select:\s*\{[^}]*role/);
  });

  it("GrowthPipelineService 的构造依赖包含通知仓库（开卡要发站内信）", () => {
    // 静态锁构造签名，避免有人把 notes 注掉却不改调用点。
    // V2.9.3：新增第三个「可选」守卫参数（学年归档只读），故签名长度由 2 变 3。
    const ctor = GrowthPipelineService.length;
    expect(ctor).toBe(3);
  });

  it("学年归档只读：自动立项入口接入可选守卫且保持旁路语义", async () => {
    const src = await readSrc(SRC_PIPELINE);
    // 守卫必须可选注入，避免单测手动 new 时因缺依赖而崩。
    expect(src).toMatch(/@Optional\(\)\s+private readonly yearGuard\?: YearArchiveGuard/);
    // 自动立项/开会话前先断言学年可写。
    expect(src).toContain("assertYearWritable(this.yearGuard, currentSchoolYear())");
  });
});
