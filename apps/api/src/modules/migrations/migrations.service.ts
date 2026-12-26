import { Injectable } from "@nestjs/common";
import { Errors } from "../../common/errors/app-error";
import { AuthUser } from "../../common/guards/auth.types";
import { PrismaService } from "../../common/prisma/prisma.service";
import { Prisma } from "../../generated/prisma";
import { insertReservation } from "../reservations/occupancy.util";
import { LabsService } from "../labs/labs.service";
import { CreateMigrationBatchDto } from "./dto/create-migration-batch.dto";

type StagingRow = {
  lab_id: string;
  date: string;
  period_ids: string[];
  starts_at: string;
  ends_at: string;
  ended?: boolean;
};

@Injectable()
export class MigrationsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly labs: LabsService,
  ) {}

  list() {
    return this.prisma.migrationBatch.findMany({ orderBy: { createdAt: "desc" } });
  }

  async create(actor: AuthUser, body: CreateMigrationBatchDto) {
    const batch = await this.prisma.migrationBatch.create({
      data: {
        kind: body.kind,
        uploadedBy: actor.id,
        rows: {
          create: body.rows.map((raw, i) => {
            const payload = raw as Partial<StagingRow>;
            return {
              rowNo: i + 1,
              payloadJson: raw as Prisma.InputJsonValue,
              validationStatus: payload.lab_id ? "valid" : "invalid",
              errorCodes: payload.lab_id ? [] : ["MISSING_LAB"],
            };
          }),
        },
      },
      include: { rows: true },
    });
    return {
      id: batch.id,
      status: batch.status,
      kind: batch.kind,
      rows: batch.rows.map((r) => ({
        row_no: r.rowNo,
        validation_status: r.validationStatus,
        error_codes: r.errorCodes,
      })),
    };
  }

  async get(id: string) {
    const batch = await this.prisma.migrationBatch.findUnique({
      where: { id },
      include: { rows: true },
    });
    if (!batch) throw Errors.notFound("批次不存在");
    return batch;
  }

  async review(actor: AuthUser, id: string) {
    const batch = await this.prisma.migrationBatch.findUnique({ where: { id } });
    if (!batch) throw Errors.notFound("批次不存在");
    return this.prisma.migrationBatch.update({
      where: { id },
      data: { status: "reviewed", reviewedBy: actor.id, reviewedAt: new Date() },
    });
  }

  async commit(actor: AuthUser, id: string) {
    return this.prisma.$transaction(async (tx) => {
      const batch = await tx.migrationBatch.findUnique({
        where: { id },
        include: { rows: true },
      });
      if (!batch) throw Errors.notFound("批次不存在");
      if (batch.status !== "reviewed") throw Errors.conflict("未核对不得提交");
      for (const row of batch.rows) {
        const payload = row.payloadJson as StagingRow;
        await this.labs.requireBookable(payload.lab_id);
        const ended = payload.ended || new Date(payload.ends_at) <= new Date();
        await insertReservation(tx, {
          labId: payload.lab_id,
          userId: actor.id,
          date: new Date(payload.date),
          periodIds: payload.period_ids,
          startsAt: new Date(payload.starts_at),
          endsAt: new Date(payload.ends_at),
          status: ended ? "completed" : "approved",
          source: "legacy_migration",
          sourceId: row.id,
        });
        await tx.migrationStagingRow.update({
          where: { id: row.id },
          data: { validationStatus: "committed" },
        });
      }
      return tx.migrationBatch.update({
        where: { id },
        data: { status: "committed", committedAt: new Date() },
      });
    });
  }

  async cutover(actor: AuthUser, id: string) {
    const batch = await this.prisma.migrationBatch.findUnique({ where: { id } });
    if (!batch) throw Errors.notFound("批次不存在");
    if (batch.status !== "committed") throw Errors.conflict("未提交不得切换");
    return this.prisma.migrationBatch.update({
      where: { id },
      data: { status: "cutover", cutoverBy: actor.id, cutoverAt: new Date() },
    });
  }
}
