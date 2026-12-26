import { Injectable } from "@nestjs/common";
import { PrismaService } from "../../common/prisma/prisma.service";
import { hazardLabels } from "../labs/hazard-presets";

@Injectable()
export class PublicService {
  constructor(private readonly prisma: PrismaService) {}

  async overview() {
    const now = new Date();
    const [labs, courses, showcases, activityRows, correction] = await Promise.all([
      this.prisma.lab.findMany({
        // 核验与开放都不再作为展示门槛：所有在册实验室都展示，开放状态单独标注。
        where: { deletedAt: null },
        select: {
          id: true,
          name: true,
          roomCode: true,
          campus: true,
          capacity: true,
          images: true,
          hazards: true,
          openStatus: true,
        },
        orderBy: { roomCode: "asc" },
      }),
      this.prisma.course.findMany({
        where: {
          deletedAt: null,
          status: "published",
          endsAt: { gt: now },
          signupCloseAt: { gt: now },
        },
        select: {
          id: true,
          title: true,
          description: true,
          startsAt: true,
          endsAt: true,
          signupCloseAt: true,
          capacity: true,
          enrolledCount: true,
          lab: { select: { name: true, roomCode: true } },
        },
        orderBy: { startsAt: "asc" },
        take: 3,
      }),
      this.prisma.showcase.findMany({
        where: {
          deletedAt: null,
          status: "published",
          visibility: "internet_public",
          OR: [{ containsMinors: false }, { containsMinors: true, consentStatus: "verified" }],
          // 学生成果（author_id 非空）必须走过「申请公开 → 审核通过」才谈得上公开；
          // 管理员创建的成果（author_id 为空）是首页成果墙的原生数据，不受这一层约束。
          AND: [{ OR: [{ authorId: null }, { publicRequest: "approved" }] }],
        },
        select: { id: true, title: true, summary: true, coverStorageKey: true, createdAt: true },
        orderBy: { createdAt: "desc" },
        take: 6,
      }),
      this.prisma.$queryRaw<Array<{ count: bigint }>>`
        SELECT COUNT(DISTINCT (source::text, COALESCE(source_id::text, group_id::text, id::text))) AS count
        FROM reservations
        WHERE status = 'completed' AND deleted_at IS NULL
      `,
      this.prisma.auditLog.findFirst({
        where: { action: "activity_count_correction" },
        select: { payloadJson: true },
        orderBy: { createdAt: "desc" },
      }),
    ]);
    const corrected = (correction?.payloadJson || {}) as { to_value?: number };
    return {
      center: {
        name: "大同科创共享中心",
        school: "成都市第二十中学校",
        department: "高中教育技术保障中心",
        description: "面向本校高中学生开放实验室预约、开放实验课程与成果分享。",
      },
      labs: {
        total: labs.length,
        open_total: labs.filter((lab) => lab.openStatus === "open").length,
        items: labs.map((lab) => ({
          id: lab.id,
          name: lab.name,
          room_code: lab.roomCode,
          campus: lab.campus,
          capacity: lab.capacity,
          open_status: lab.openStatus,
          images: (lab.images ?? []).slice(0, 8),
          hazards: lab.hazards ?? [],
          hazard_labels: hazardLabels(lab.hazards),
        })),
      },
      courses_upcoming: courses.map((course) => ({
        id: course.id,
        title: course.title,
        summary: course.description,
        starts_at: course.startsAt,
        ends_at: course.endsAt,
        signup_deadline: course.signupCloseAt,
        room: course.lab.roomCode,
        lab_name: course.lab.name,
        remaining: Math.max(0, course.capacity - course.enrolledCount),
        capacity: course.capacity,
      })),
      showcases: showcases.map((item) => ({
        id: item.id,
        title: item.title,
        summary: item.summary,
        cover_storage_key: item.coverStorageKey,
        published_at: item.createdAt,
      })),
      activity_total: correction ? Number(corrected.to_value || 0) : Number(activityRows[0]?.count || 0),
    };
  }
}
