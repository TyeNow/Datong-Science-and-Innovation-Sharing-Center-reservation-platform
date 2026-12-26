import { Injectable, Optional } from '@nestjs/common';
import { randomBytes } from 'crypto';
import { Prisma } from '../../generated/prisma';
import { PrismaService } from '../../common/prisma/prisma.service';
import { NotificationsRepository } from '../notifications/notifications.repository';
import { currentSchoolYear } from './v2-rubric-presets';
import { YearArchiveGuard, assertYearWritable } from './year-archive.guard';

/**
 * 成长数据流水线（V2.0 正式版 · 灵感 1 第 1 段）
 *
 * 背景：事务线（预约 / 审核）每天在跑，成长线（课题 / 档案 / 报告）却长期空着。
 * 原因不是老师不录入，而是两条线之间没有数据流：预约批准之后没有任何东西
 * 自动落到成长档案里，于是「成长功能压根没有」。
 *
 * 本服务负责把「预约被批准」这一事实，自动转成一个可签到、可书写的实验会话：
 *   预约通过 → 自动建（或复用）课题 → 自动建实验会话（带签到码）→ 写回 reservation_id
 *
 * 设计约束：
 * - 幂等：同一条预约重复批准（批量审核 / 重试）不会产生第二个会话；
 * - 不覆盖：已存在的会话绝不改写，只补齐缺失的关联字段；
 * - 旁路：失败只记日志，不阻断预约审核本身（预约是主流程，不能被成长线拖挂）。
 */
@Injectable()
export class GrowthPipelineService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly notes: NotificationsRepository,
    @Optional() private readonly yearGuard?: YearArchiveGuard,
  ) {}

  /**
   * 「预约已通过」的统一入口。
   *
   * 之前这个动作只挂在 `reservations.approve()` 里，于是有两类真实的业务路径
   * 永远开不出实验会话，成长线 17 张表全空：
   *   1) 管理员自己建预约 —— 管理员即最终审核人，创建时就直接生效（approved），
   *      根本不会经过 approve()，自然也不会开卡；
   *   2) 学生自主实验申请 —— 审核的是 experiment_request，批准后把关联预约
   *      直接 UPDATE 成 approved，同样绕过了 approve()。
   * 现在所有「预约变成 approved」的地方都改调这里，行为才一致。
   *
   * @param reservationId 刚刚变为 approved 的预约
   * @param actor 触发者（审核人），用于写活动流与通知
   * @returns 开出的会话信息；无需开卡时返回 null（教师/管理员自约、非学生、失败）
   */
  async openSessionForApprovedReservation(
    reservationId: string,
    actor: { id: string; name: string },
  ): Promise<{ projectId: string; sessionId: string } | null> {
    try {
      const row = await this.prisma.reservation.findFirst({
        where: { id: reservationId, deletedAt: null },
        select: {
          id: true,
          userId: true,
          labId: true,
          date: true,
          user: { select: { id: true, name: true, role: true } },
          lab: { select: { name: true } },
        },
      });
      if (!row) return null;
      // 只有学生预约才自动开档案；教师 / 管理员代约不占用学生成长线。
      const student = row.user;
      if (!student || student.role !== 'student') return null;

      const session = await this.ensureSessionForReservation({
        reservationId: row.id,
        studentId: student.id,
        labId: row.labId,
        date: row.date,
        labName: row.lab?.name ?? null,
      });
      if (!session) return null;
      // 已存在（重复触发）时不再重复写活动流，避免刷屏。
      if (!session.created) {
        return { projectId: session.projectId, sessionId: session.sessionId };
      }
      await this.feedReservationSession({
        actorId: actor.id,
        actorName: actor.name,
        studentId: student.id,
        studentName: student.name,
        labName: row.lab?.name ?? null,
        date: row.date,
        projectId: session.projectId,
      });
      await this.notes.insertIgnore(this.prisma, {
        userId: student.id,
        event: 'growth_session_opened',
        resourceType: 'session',
        resourceId: session.sessionId,
        dedupeKey: `${student.id}:growth_session_opened:reservation:${row.id}`,
        title: '实验会话已开卡',
        body: '你的预约已通过，系统在成长工作台开好了一次实验会话，扫码签到后即可补齐研究问题与过程。',
      });
      return { projectId: session.projectId, sessionId: session.sessionId };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      console.warn('[growth-pipeline] 预约转档案失败：', msg);
      return null;
    }
  }

  /**
   * 预约批准后调用：确保该预约对应一个实验会话存在。
   * 返回会话 id；任何异常都吞掉并返回 null（主流程不受影响）。
   */
  async ensureSessionForReservation(input: {
    reservationId: string;
    studentId: string;
    labId: string;
    date: Date;
    labName?: string | null;
  }): Promise<{ projectId: string; sessionId: string; created: boolean } | null> {
    try {
      // 学年归档只读：归档学年禁止自动立项/开会话。
      // 本服务是旁路写入口，守卫异常由上、下游 try/catch 吞掉，绝不阻断预约审核主流程。
      await assertYearWritable(this.yearGuard, currentSchoolYear());
      return await this.prisma.$transaction(async (tx) => {
        // 1) 幂等：这条预约是否已经开出会话？
        const existing = await tx.v2Session.findFirst({
          where: { reservationId: input.reservationId },
          select: { id: true, projectId: true },
        });
        if (existing) {
          return {
            projectId: existing.projectId ?? '',
            sessionId: existing.id,
            created: false,
          };
        }

        // 2) 找该学生本学年已有的「预约实验档案」课题；没有就建一个。
        const student = await tx.user.findUnique({
          where: { id: input.studentId },
          select: { id: true, name: true, className: true },
        });
        const schoolYear = currentSchoolYear();
        let project = await tx.v2Project.findFirst({
          where: {
            ownerUserId: input.studentId,
            schoolYear,
            source: 'reservation',
            deletedAt: null,
          },
          orderBy: { createdAt: 'desc' },
          select: { id: true },
        });
        if (!project) {
          const created = await tx.v2Project.create({
            data: {
              title: '预约实验档案',
              summary: '由实验室预约自动生成，请在此补充课题名称与研究问题。',
              ownerUserId: input.studentId,
              className: student?.className ?? null,
              schoolYear,
              source: 'reservation',
            },
            select: { id: true },
          });
          await tx.v2ProjectMember.create({
            data: { projectId: created.id, userId: input.studentId, roleInProject: 'owner' },
          });
          project = created;
        }

        // 3) 建实验会话：带实验室、实验日期、现场签到码。
        const day = new Date(input.date);
        day.setUTCHours(0, 0, 0, 0);
        const checkinToken = randomBytes(8).toString('hex');
        const session = await tx.v2Session.create({
          data: {
            reservationId: input.reservationId,
            projectId: project.id,
            studentId: input.studentId,
            labId: input.labId,
            sessionDate: day,
            status: 'planned',
            checkinToken,
          },
          select: { id: true },
        });
        return {
          projectId: project.id,
          sessionId: session.id,
          created: true,
        };
      });
    } catch (err) {
      // 旁路语义：绝不影响预约审核主流程。
      const msg = err instanceof Error ? err.message : String(err);
      console.warn('[growth-pipeline] 预约转实验会话失败：', msg);
      return null;
    }
  }

  /**
   * 预约批准后写一条动态流，让成长线有可见的「来源」痕迹。
   * 活动流是原始 SQL 表（不在 Prisma 模型内），故直接走 SQL。
   */
  async feedReservationSession(input: {
    actorId: string;
    actorName: string;
    studentId: string;
    studentName: string;
    labName: string | null;
    date: Date;
    projectId: string;
  }): Promise<void> {
    try {
      const day = input.date.toISOString().slice(0, 10);
      await this.prisma.$executeRaw(Prisma.sql`
        INSERT INTO v2_activity_feed (actor_id, actor_name, module, action, title, target_type, target_id)
        VALUES (${input.actorId}::uuid, ${input.actorName}, 'projects', 'reservation_session',
                ${`${input.studentName} 的预约实验已开卡（${input.labName ?? '实验室'} · ${day}），去成长工作台补齐研究问题与过程`},
                'project', ${input.projectId}::uuid)
      `);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      console.warn('[growth-pipeline] 动态流写入失败：', msg);
    }
  }
}
