import { Prisma } from "../../generated/prisma";
import { Errors } from "../../common/errors/app-error";
import { mapPgError } from "../../common/errors/pg-error";

export async function insertReservation(
  tx: Prisma.TransactionClient,
  data: {
    labId: string;
    userId: string;
    date: Date;
    periodIds: string[];
    startsAt: Date;
    endsAt: Date;
    status: "pending" | "approved" | "completed";
    source: "teacher" | "experiment_request" | "open_course" | "legacy_migration";
    sourceId?: string | null;
    groupId?: string | null;
    remark?: string | null;
  },
) {
  try {
    const row = await tx.reservation.create({
      data: {
        labId: data.labId,
        userId: data.userId,
        date: data.date,
        periodIds: data.periodIds,
        startsAt: data.startsAt,
        endsAt: data.endsAt,
        status: data.status,
        source: data.source,
        sourceId: data.sourceId ?? null,
        groupId: data.groupId ?? null,
        remark: data.remark ?? null,
      },
    });
    if (process.env.OCCUPANCY_MODE === "period_unique") {
      await tx.reservationPeriodSlot.createMany({
        data: data.periodIds.map((periodId) => ({
          reservationId: row.id,
          groupId: data.groupId ?? row.id,
          labId: data.labId,
          date: data.date,
          periodId,
        })),
      });
    }
    return row;
  } catch (err) {
    throw mapPgError(err) || err;
  }
}

export function occupancyResponse(row: {
  id: string;
  labId: string;
  userId: string;
  date: Date;
  periodIds: string[];
  startsAt: Date;
  endsAt: Date;
  status: string;
  source: string;
  sourceId: string | null;
  remark: string | null;
  rejectReason: string | null;
}) {
  return {
    id: row.id,
    lab_id: row.labId,
    user_id: row.userId,
    date: row.date.toISOString().slice(0, 10),
    period_ids: row.periodIds,
    starts_at: row.startsAt,
    ends_at: row.endsAt,
    status: row.status,
    source: row.source,
    source_id: row.sourceId,
    remark: row.remark,
    reject_reason: row.rejectReason,
  };
}

export function assertSourceAllowed(source: string) {
  if (source === "course") throw Errors.validation("source 禁止 course");
}
