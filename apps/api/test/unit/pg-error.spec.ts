import { mapPgError } from "../../src/common/errors/pg-error";

describe("mapPgError", () => {
  it("maps 23P01 to 40909", () => {
    const err = mapPgError({ code: "23P01", constraint: "reservations_no_overlap" });
    expect(err?.code).toBe(40909);
    expect(err?.httpStatus).toBe(409);
  });

  it("maps labs room_code 23505 to 40915 not 40912", () => {
    const err = mapPgError({ code: "23505", constraint: "labs_room_code_key" });
    expect(err?.code).toBe(40915);
  });

  it("maps users.principal 23505 to 40912 PRINCIPAL_EXISTS", () => {
    const err = mapPgError({ code: "23505", constraint: "users_principal_key" });
    expect(err?.code).toBe(40912);
    expect(err?.data).toEqual({ reason: "PRINCIPAL_EXISTS" });
  });

  it("maps enrollments_user_active to 40911", () => {
    const err = mapPgError({ code: "23505", constraint: "enrollments_user_active" });
    expect(err?.code).toBe(40911);
  });

  it("maps enrollments_one_waitlisted to 40910", () => {
    const err = mapPgError({ code: "23505", constraint: "enrollments_one_waitlisted" });
    expect(err?.code).toBe(40910);
  });

  it("maps labs open CHECK to 40001", () => {
    const err = mapPgError({ code: "23514", constraint: "labs_open_requires_verified" });
    expect(err?.code).toBe(40001);
  });

  it("unwraps Prisma 7 driver adapter unique violations", () => {
    const err = mapPgError({
      code: "P2002",
      meta: {
        driverAdapterError: {
          cause: { originalCode: "23505", constraint: { fields: ["principal"] } },
        },
      },
    });
    expect(err?.code).toBe(40912);
    expect(err?.data).toEqual({ reason: "PRINCIPAL_EXISTS" });
  });

  /**
   * 真实事故回归：排他约束只给 P2039 + cause.detail，没有 constraint 字段。
   * 之前这里直接落 500，前端提示"服务器内部错误"，学生根本不知道是时段被占。
   */
  it("unwraps P2039 exclusion violation to 40909 using cause.detail", () => {
    const err = mapPgError({
      code: "P2039",
      meta: {
        modelName: "Reservation",
        driverAdapterError: {
          name: "DriverAdapterError",
          cause: {
            originalCode: "23P01",
            code: "23P01",
            kind: "postgres",
            message: 'conflicting key value violates exclusion constraint "reservations_no_overlap"',
            detail:
              'conflicting key value violates exclusion constraint "reservations_no_overlap"',
          },
        },
      },
    });
    expect(err?.code).toBe(40909);
    expect(err?.httpStatus).toBe(409);
  });

  /**
   * V2.1 回归：裸 SQL（$queryRaw / $executeRaw）失败时，Prisma 抛 P2010，
   * 真实的 PG SQLSTATE 与约束名只在**报文文本**里：
   *   Raw query failed. Code: `23505`. Message: `duplicate key value violates unique constraint "v2_custom_rubrics_name_version_uq"`
   * 之前这里读不到 SQLSTATE，全部落进 500，用户看到的是「服务器内部错误」。
   */
  it("unwraps P2010 raw-query unique violation from the message text", () => {
    const err = mapPgError({
      code: "P2010",
      message:
        'Raw query failed. Code: `23505`. Message: `duplicate key value violates unique constraint "v2_custom_rubrics_name_version_uq"`',
    });
    expect(err).not.toBeNull();
    expect(err?.httpStatus).toBe(409);
    // 自建量规的冲突要说人话
    expect(err?.message).toContain("版本号");
  });

  it("unwraps P2010 raw-query CHECK violation to 40001", () => {
    const err = mapPgError({
      code: "P2010",
      message:
        'Raw query failed. Code: `23514`. Message: `new row for relation "v2_projects" violates check constraint "v2_projects_source_ck"`',
    });
    expect(err?.code).toBe(40001);
  });

  it("unwraps P2010 raw-query foreign key violation to 40001", () => {
    const err = mapPgError({
      code: "P2010",
      message:
        'Raw query failed. Code: `23503`. Message: `insert or update on table "v2_project_stages" violates foreign key constraint "v2_project_stages_project_id_fkey"`',
    });
    expect(err?.code).toBe(40001);
  });
});

describe('Prisma 包裹码不能被当成 SQLSTATE（回归守卫）', () => {
  it('P2023（uuid 转换失败）应落到 22P02 → 400，而不是 500', () => {
    // 现象：prisma.showcase.findFirst({ where: { id: "None" } }) 抛
    //   PrismaClientKnownRequestError: Invalid input value: invalid input syntax for type uuid: "None"
    // code 是 "P2023"，真实 SQLSTATE 22P02 只在 meta.driverAdapterError.cause.originalCode 上。
    // 旧实现用 /^[0-9A-Z]{5}$/ 判断，于是 sqlstate 被赋成 "P2023"，
    // 既匹配不到 22P02 分支，也匹配不到任何已知分支 → 全部掉进 500。
    const err = {
      code: 'P2023',
      message: 'Invalid input value: invalid input syntax for type uuid: "None"',
      meta: {
        driverAdapterError: {
          cause: { originalCode: '22P02', originalMessage: 'invalid input syntax for type uuid: "None"' },
        },
      },
    };
    const mapped = mapPgError(err);
    expect(mapped).not.toBeNull();
    expect(mapped!.httpStatus).toBe(400);
    expect(mapped!.message).toContain('无法识别');
  });

  it('P20xx 开头的包装码一律不当成 SQLSTATE', () => {
    for (const code of ['P2002', 'P2010', 'P2023', 'P2039']) {
      const err = { code, message: 'x', meta: {} };
      // 没有 cause 时不能凭空造出 sqlstate
      expect(mapPgError(err)).toBeNull();
    }
  });
});

describe("P2025（记录不存在）映射为 404（走查回归）", () => {
  /**
   * 背景（走查发现的 500）：
   * `POST /v2/rubrics/:id/publish` 传一个不存在的量规 id 时，
   * prisma.v2Rubric.update() 抛 PrismaClientKnownRequestError P2025
   * （"An operation failed because it depends on one or more records that
   * were required but not found"）。
   *
   * P2025 是 Prisma 的包裹码，没有 SQLSTATE，所以旧的 mapPgError 取不到任何码，
   * 一路掉到兜底 → 500「服务器内部错误」。
   * 但调用方只是传了一个不存在的 id，这是 404 的语义。
   */
  it("P2025 应映射为 404 而不是 500", () => {
    const err = mapPgError({
      code: "P2025",
      message:
        "An operation failed because it depends on one or more records that were required but not found.",
      meta: { modelName: "V2Rubric" },
    });
    expect(err).not.toBeNull();
    expect(err!.httpStatus).toBe(404);
    expect(err!.code).toBe(40401);
  });
});
