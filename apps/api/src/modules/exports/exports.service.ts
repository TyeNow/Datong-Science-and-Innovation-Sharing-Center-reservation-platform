import { Injectable, Optional } from "@nestjs/common";
import ExcelJS from "exceljs";
import { Errors } from "../../common/errors/app-error";
import { AuthUser } from "../../common/guards/auth.types";
import { PrismaService } from "../../common/prisma/prisma.service";
import { importExportLimiter } from "../../common/utils/rate-limit";
import { GrowthSuiteService } from "../v2/growth-suite.service";
import { sanitizeCell } from "./formula";
import { growthWorkbookSheets } from "./growth-export-xlsx";

const ALLOWED = new Set(["reservations", "experiment-requests", "enrollments", "users"]);

@Injectable()
export class ExportsService {
  constructor(
    private readonly prisma: PrismaService,
    @Optional() private readonly growthSuite?: GrowthSuiteService,
  ) {}

  async build(actor: AuthUser, resource: string): Promise<Buffer> {
    if (!ALLOWED.has(resource)) throw Errors.validation("不支持的导出资源");
    const hit = await importExportLimiter.hit(`export:${actor.id}`);
    if (!hit.allowed) throw Errors.importRate();
    const workbook = new ExcelJS.Workbook();
    const sheet = workbook.addWorksheet(resource);
    let rows: Array<Record<string, unknown>> = [];
    if (resource === "users") {
      const items = await this.prisma.user.findMany({ take: 10000, where: { deletedAt: null } });
      rows = items.map((u) => ({
        principal: u.principal,
        name: u.name,
        role: u.role,
        status: u.status,
      }));
    } else if (resource === "reservations") {
      // 回收站软删除的记录不进导出（与 list/统计口径一致，避免导出已删除数据）。
      const items = await this.prisma.reservation.findMany({
        take: 10000,
        where: { deletedAt: null },
      });
      rows = items.map((r) => ({
        id: r.id,
        lab_id: r.labId,
        source: r.source,
        status: r.status,
        starts_at: r.startsAt.toISOString(),
        ends_at: r.endsAt.toISOString(),
      }));
    } else if (resource === "experiment-requests") {
      const items = await this.prisma.experimentRequest.findMany({
        take: 10000,
        where: { deletedAt: null },
      });
      rows = items.map((r) => ({
        id: r.id,
        title: r.title,
        status: r.status,
        due_at: r.dueAt.toISOString(),
      }));
    } else {
      const items = await this.prisma.enrollment.findMany({
        take: 10000,
        where: { deletedAt: null },
      });
      rows = items.map((r) => ({
        id: r.id,
        course_id: r.courseId,
        user_id: r.userId,
        status: r.status,
      }));
    }
    const headers = rows[0] ? Object.keys(rows[0]) : ["empty"];
    sheet.addRow(headers);
    for (const row of rows) {
      sheet.addRow(headers.map((h) => sanitizeCell(row[h])));
    }
    const buf = await workbook.xlsx.writeBuffer();
    return Buffer.from(buf);
  }

  /**
   * 成长档案 Excel（V2.9.5）：复用 growthSuite.exportGrowth 的聚合结果作为唯一数据源，
   * 与 JSON 版口径一致；权限裁剪（谁能导出谁的档案）也交由 exportGrowth 内部的 resolveStudent 判定。
   */
  async buildGrowth(actor: AuthUser, studentId: string, schoolYear?: string): Promise<Buffer> {
    if (!this.growthSuite) throw Errors.validation("成长档案导出未启用");
    const hit = await importExportLimiter.hit(`export:${actor.id}`);
    if (!hit.allowed) throw Errors.importRate();
    const data = await this.growthSuite.exportGrowth(actor, {
      student_id: studentId,
      school_year: schoolYear,
      format: "xlsx",
    });
    const workbook = new ExcelJS.Workbook();
    for (const sheetDef of growthWorkbookSheets(data as never)) {
      const sheet = workbook.addWorksheet(sheetDef.name);
      for (const row of sheetDef.rows) sheet.addRow(row);
    }
    const buf = await workbook.xlsx.writeBuffer();
    return Buffer.from(buf);
  }
}
