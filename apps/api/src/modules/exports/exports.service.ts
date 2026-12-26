import { Injectable } from "@nestjs/common";
import ExcelJS from "exceljs";
import { Errors } from "../../common/errors/app-error";
import { AuthUser } from "../../common/guards/auth.types";
import { PrismaService } from "../../common/prisma/prisma.service";
import { importExportLimiter } from "../../common/utils/rate-limit";
import { sanitizeCell } from "./formula";

const ALLOWED = new Set(["reservations", "experiment-requests", "enrollments", "users"]);

@Injectable()
export class ExportsService {
  constructor(private readonly prisma: PrismaService) {}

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
      const items = await this.prisma.reservation.findMany({ take: 10000 });
      rows = items.map((r) => ({
        id: r.id,
        lab_id: r.labId,
        source: r.source,
        status: r.status,
        starts_at: r.startsAt.toISOString(),
        ends_at: r.endsAt.toISOString(),
      }));
    } else if (resource === "experiment-requests") {
      const items = await this.prisma.experimentRequest.findMany({ take: 10000 });
      rows = items.map((r) => ({
        id: r.id,
        title: r.title,
        status: r.status,
        due_at: r.dueAt.toISOString(),
      }));
    } else {
      const items = await this.prisma.enrollment.findMany({ take: 10000 });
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
}
