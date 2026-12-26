import { Injectable } from '@nestjs/common';
import { Prisma } from '../../generated/prisma';
import { Errors } from '../../common/errors/app-error';
import { PrismaService } from '../../common/prisma/prisma.service';

/**
 * V2.9.2 · 学年归档只读守卫
 *
 * 处于 archived 状态的学年，其成长数据冻结为只读：所有业务写入口须先过本守卫。
 * 解冻（restoreYear）是唯一豁免通道，由管理员显式操作；归档/解冻本身不受约束。
 *
 * 接入方式：各 service 以「可选注入」持有本守卫——
 *   constructor(..., @Optional() private readonly yearGuard?: YearArchiveGuard) {}
 * 线上由 Nest 自动注入生效；单测用 `new Service(prisma, ...)` 手动实例化时
 * 守卫为 undefined，此时 assertYearWritable 直接放行，不破坏既有单测。
 */
@Injectable()
export class YearArchiveGuard {
  constructor(private readonly prisma: PrismaService) {}

  /** 某学年是否已归档为只读。 */
  async isArchived(year: string): Promise<boolean> {
    if (!year) return false;
    const rows = await this.prisma.$queryRaw<Array<{ status: string }>>(Prisma.sql`
      SELECT status FROM v2_school_year_archives WHERE school_year = ${year} LIMIT 1
    `);
    return rows[0]?.status === 'archived';
  }

  /**
   * 断言学年可写：归档则抛 40912 冲突。
   * @param years 一个或多个学年；school_year 为空表示调用方未限定学年，放行。
   */
  async assertWritable(...years: Array<string | null | undefined>): Promise<void> {
    const clean = [...new Set(years.filter((y): y is string => Boolean(y)))];
    if (clean.length === 0) return;
    const rows = await this.prisma.$queryRaw<Array<{ school_year: string }>>(Prisma.sql`
      SELECT school_year FROM v2_school_year_archives
       WHERE status = 'archived' AND school_year IN (${Prisma.join(clean)})
    `);
    if (rows.length > 0) {
      throw Errors.conflict(
        `学年 ${rows[0].school_year} 已归档为只读，请先联系教师或管理员解冻后再操作`,
      );
    }
  }

  /** 按项目 id 反查其学年后断言可写（用于只拿到 project_id 的写入口）。 */
  async assertProjectWritable(projectId: string): Promise<void> {
    if (!projectId) return;
    const rows = await this.prisma.$queryRaw<Array<{ school_year: string }>>(Prisma.sql`
      SELECT school_year FROM v2_projects WHERE id = ${projectId}::uuid LIMIT 1
    `);
    if (rows[0]?.school_year) await this.assertWritable(rows[0].school_year);
  }

  /**
   * 按实体类型 + id 反查其所属学年后断言可写。
   * 覆盖所有「只拿到资源 id、学年需经关联反查」的写入口，避免各 service 重复写 SQL。
   * 未知实体或查不到记录时放行（不因为守卫自身的关联假设阻断正常业务）。
   */
  async assertEntityWritable(entity: EntityKind, id: string): Promise<void> {
    if (!id) return;
    const year = await this.yearOf(entity, id);
    if (year) await this.assertWritable(year);
  }

  private async yearOf(entity: EntityKind, id: string): Promise<string | null> {
    const uid = id;
    switch (entity) {
      case 'project':
        return this.firstYear(Prisma.sql`SELECT school_year FROM v2_projects WHERE id = ${uid}::uuid LIMIT 1`);
      case 'record':
        return this.firstYear(Prisma.sql`
          SELECT p.school_year FROM v2_experiment_records r
            JOIN v2_projects p ON p.id = r.project_id WHERE r.id = ${uid}::uuid LIMIT 1`);
      case 'attachment':
        return this.firstYear(Prisma.sql`
          SELECT p.school_year FROM v2_attachments a
            JOIN v2_projects p ON p.id = a.project_id WHERE a.id = ${uid}::uuid LIMIT 1`);
      case 'assessment':
        return this.firstYear(Prisma.sql`SELECT school_year FROM v2_assessments WHERE id = ${uid}::uuid LIMIT 1`);
      case 'stage':
        return this.firstYear(Prisma.sql`
          SELECT p.school_year FROM v2_project_stages s
            JOIN v2_projects p ON p.id = s.project_id WHERE s.id = ${uid}::uuid LIMIT 1`);
      case 'quick':
        // 随手记是 source='quick' 的 project，id 即 project_id
        return this.firstYear(Prisma.sql`
          SELECT school_year FROM v2_projects WHERE id = ${uid}::uuid LIMIT 1`);
      case 'cobuild':
        return this.firstYear(Prisma.sql`SELECT school_year FROM v2_cobuild_posts WHERE id = ${uid}::uuid LIMIT 1`);
      case 'stat':
        return this.firstYear(Prisma.sql`SELECT school_year FROM v2_activity_stats WHERE id = ${uid}::uuid LIMIT 1`);
      case 'scaleResult':
        return this.firstYear(Prisma.sql`SELECT school_year FROM v2_scale_results WHERE id = ${uid}::uuid LIMIT 1`);
      case 'reportSection':
        return this.firstYear(Prisma.sql`SELECT school_year FROM v2_report_sections WHERE id = ${uid}::uuid LIMIT 1`);
      case 'share':
        return this.firstYear(Prisma.sql`SELECT school_year FROM v2_growth_report_shares WHERE id = ${uid}::uuid LIMIT 1`);
      case 'consent':
        return this.firstYear(Prisma.sql`SELECT school_year FROM v2_consent_records WHERE id = ${uid}::uuid LIMIT 1`);
      case 'session':
        return this.firstYear(Prisma.sql`
          SELECT p.school_year FROM v2_sessions s
            JOIN v2_projects p ON p.id = s.project_id WHERE s.id = ${uid}::uuid LIMIT 1`);
      case 'defense':
        return this.firstYear(Prisma.sql`
          SELECT p.school_year FROM v2_defense_packages d
            JOIN v2_projects p ON p.id = d.project_id WHERE d.id = ${uid}::uuid LIMIT 1`);
      case 'team':
        return this.firstYear(Prisma.sql`
          SELECT p.school_year FROM v2_teams t
            JOIN v2_projects p ON p.id = t.project_id WHERE t.id = ${uid}::uuid LIMIT 1`);
      default:
        return null;
    }
  }

  private async firstYear(sql: Prisma.Sql): Promise<string | null> {
    try {
      const rows = await this.prisma.$queryRaw<Array<{ school_year: string }>>(sql);
      return rows[0]?.school_year ?? null;
    } catch {
      // 表结构差异或迁移未执行时不阻断业务，交给主流程自身处理
      return null;
    }
  }
}

/** 可反查学年的实体类型。 */
export type EntityKind =
  | 'project' | 'record' | 'attachment' | 'assessment' | 'stage' | 'quick'
  | 'cobuild' | 'stat' | 'scaleResult' | 'reportSection' | 'share'
  | 'consent' | 'session' | 'defense' | 'team';

/**
 * 供各 service 复用的可空守卫调用器。
 * 守卫未注入（单测场景）时直接放行；注入后把校验异常原样抛出。
 */
export async function assertYearWritable(
  guard: YearArchiveGuard | undefined,
  ...years: Array<string | null | undefined>
): Promise<void> {
  if (guard) await guard.assertWritable(...years);
}

/** 按项目 id 的可空守卫调用器。 */
export async function assertProjectYearWritable(
  guard: YearArchiveGuard | undefined,
  projectId: string,
): Promise<void> {
  if (guard) await guard.assertProjectWritable(projectId);
}

/** 按实体类型 + id 的可空守卫调用器。 */
export async function assertEntityYearWritable(
  guard: YearArchiveGuard | undefined,
  entity: EntityKind,
  id: string,
): Promise<void> {
  if (guard) await guard.assertEntityWritable(entity, id);
}
