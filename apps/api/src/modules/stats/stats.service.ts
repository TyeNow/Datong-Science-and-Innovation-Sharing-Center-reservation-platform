import { Injectable } from "@nestjs/common";
import { Errors } from "../../common/errors/app-error";
import { AuthUser } from "../../common/guards/auth.types";
import { PrismaService } from "../../common/prisma/prisma.service";
import { AuditService } from "../audit-logs/audit.service";

@Injectable()
export class StatsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async activityCounts() {
    const rows = await this.prisma.$queryRaw<Array<{ auto_count: bigint }>>`
      SELECT COUNT(DISTINCT (source::text, COALESCE(source_id::text, group_id::text, id::text))) AS auto_count
      FROM reservations
      WHERE status = 'completed' AND deleted_at IS NULL
    `;
    const auto = Number(rows[0]?.auto_count || 0);
    const last = await this.prisma.auditLog.findFirst({
      where: { action: "activity_count_correction" },
      orderBy: { createdAt: "desc" },
    });
    const payload = (last?.payloadJson || {}) as { to_value?: number };
    const corrected = last ? Number(payload.to_value) : auto;
    return {
      auto_count: auto,
      corrected_count: corrected,
      correction: last
        ? { id: last.id, payload: last.payloadJson, created_at: last.createdAt }
        : null,
    };
  }

  async correct(actor: AuthUser, body: { from_value: number; to_value: number; reason: string }) {
    const current = await this.activityCounts();
    if (body.from_value !== current.corrected_count) {
      throw Errors.conflict("from_value 必须等于当前展示值");
    }
    await this.audit.write(actor.id, "activity_count_correction", "stats", null, {
      from_value: body.from_value,
      to_value: body.to_value,
      reason: body.reason,
    });
    return { auto_count: current.auto_count, corrected_count: body.to_value };
  }
}
