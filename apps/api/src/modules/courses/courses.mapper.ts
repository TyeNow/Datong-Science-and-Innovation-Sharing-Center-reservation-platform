export function coursePublic(row: {
  id: string;
  title: string;
  description: string | null;
  labId: string;
  courseDate: Date;
  periodIds: string[];
  startsAt: Date;
  endsAt: Date;
  signupOpenAt: Date;
  signupCloseAt: Date;
  reservationId: string | null;
  capacity: number;
  enrolledCount: number;
  version: number;
  status: string;
}) {
  return {
    id: row.id,
    title: row.title,
    description: row.description,
    lab_id: row.labId,
    course_date: row.courseDate.toISOString().slice(0, 10),
    period_ids: row.periodIds,
    starts_at: row.startsAt,
    ends_at: row.endsAt,
    signup_open_at: row.signupOpenAt,
    signup_close_at: row.signupCloseAt,
    reservation_id: row.reservationId,
    capacity: row.capacity,
    enrolled_count: row.enrolledCount,
    version: row.version,
    status: row.status,
  };
}
