import { Injectable } from "@nestjs/common";
import { Prisma } from "../../generated/prisma";
import { Errors } from "../../common/errors/app-error";
import { mapPgError } from "../../common/errors/pg-error";
import { AuthUser } from "../../common/guards/auth.types";
import { PrismaService } from "../../common/prisma/prisma.service";
import { requireUuid } from "../../common/utils/validate";
import { AuditService } from "../audit-logs/audit.service";
import { CreateClassDto, ListClassesQueryDto, UpdateClassDto } from "./dto/class.dto";
import { AssignTeacherClassesDto } from "./dto/teacher-class.dto";

/**
 * 「查不到任何班级」时用的哨兵 id。
 *
 * Prisma 的 `in: []` 在不同版本上生成的 SQL 不一致（有的版本会拼出非法的
 * `IN ()`），这里统一用一个永远不存在的 uuid 表达空集合，行为稳定。
 */
const NO_CLASS_ID = "00000000-0000-0000-0000-000000000000";

type ClassRow = {
  id: string;
  name: string;
  grade: string;
  schoolYear: string;
  headTeacherId: string | null;
  sortNo: number;
  createdAt: Date;
  updatedAt: Date;
  _count?: { students: number; teachers: number };
};

function publicClass(c: ClassRow) {
  return {
    id: c.id,
    name: c.name,
    grade: c.grade,
    school_year: c.schoolYear,
    sort_no: c.sortNo,
    head_teacher_id: c.headTeacherId,
    student_count: c._count?.students ?? 0,
    teacher_count: c._count?.teachers ?? 0,
    created_at: c.createdAt,
    updated_at: c.updatedAt,
  };
}

/**
 * V2.6.4 · 班级主表 + 教师班级归属
 *
 * 在此之前，全库班级只是散落在 6+ 张表里的自由文本 class_name，
 * 导致两件事没法做：
 *   1) 「老师带哪几个班」无处可存（users.class_name 是单值，
 *      教师那格放的还是教研组）；
 *   2) 「班级画像」按 class_name 自由取参，等于全校班级对任何教师敞开。
 *
 * 这里把班级收成一张主表（classes），教师归属收成一张关联表（teacher_classes），
 * 并把「谁能看哪个班」的判断收敛到一处（teacherClassIds / assertClassAccess），
 * 让其它模块（班级画像、共建列表）复用同一套口径，不再各自写一遍过滤。
 *
 * 归属的确认语义（V2.6.8 起不再锁定）：
 *   · 归属以 teacher_classes 的现存行为准，教师本人可随时改、改完立即生效；
 *   · confirmedAt 仅作历史字段保留，不再作为「谁能改」的开关，
 *     任何读取路径都不得据它拒绝教师改自己的归属。
 */
@Injectable()
export class ClassRegistryService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  // ---------------------------------------------------------------- 通用能力

  /**
   * 教师带的班级 id 列表（不含已软删的班级）。
   *
   * 供其它模块复用：谁想按「教师带的班」过滤，先问这个方法，
   * 不要各自去 join teacher_classes —— 各写一遍迟早会漏掉 deleted_at 条件。
   */
  async teacherClassIds(teacherId: string): Promise<string[]> {
    const rows = await this.prisma.teacherClass.findMany({
      where: { teacherId, class: { deletedAt: null } },
      select: { classId: true },
    });
    return rows.map((r) => r.classId);
  }

  /**
   * 教师带的班级「全名」列表。
   *
   * 历史表（v2_projects / v2_cobuild_posts 等）里存的是写入时的 class_name 快照，
   * 按名字过滤时必须用这一份名字，不能拿 classes.id 去比字符串。
   */
  async teacherClassNames(teacherId: string): Promise<string[]> {
    const rows = await this.prisma.teacherClass.findMany({
      where: { teacherId, class: { deletedAt: null } },
      select: { class: { select: { name: true } } },
    });
    return rows.map((r) => r.class.name);
  }

  /**
   * 校验当前登录人对某个班级的访问权。
   *
   * classIdOrName 同时接受班级 id 与班级全名：调用方手里有时只有名字
   * （历史表里就是名字），有时只有 id（从主表点进来的）。
   *
   * 管理员全部放行；教师只放行自己带的班；学生只放行自己所在班。
   */
  async assertClassAccess(
    actor: AuthUser,
    classIdOrName: string,
    message?: string,
  ): Promise<void> {
    if (actor.role === "admin") return;
    const target = String(classIdOrName ?? "").trim();
    if (!target) throw Errors.validation("请指定班级");

    if (actor.role === "teacher") {
      const rows = await this.prisma.teacherClass.findMany({
        where: { teacherId: actor.id, class: { deletedAt: null } },
        select: { classId: true, class: { select: { name: true } } },
      });
      const allowed = rows.some((r) => r.classId === target || r.class.name === target);
      if (!allowed) throw Errors.forbidden(message ?? "只能查看自己所带班级的成长画像");
      return;
    }

    const me = await this.prisma.user.findFirst({
      where: { id: actor.id, deletedAt: null },
      select: { classId: true, className: true },
    });
    const allowed = Boolean(
      (me?.classId && me.classId === target) || (me?.className && me.className === target),
    );
    if (!allowed) throw Errors.forbidden(message ?? "只能查看自己所在班级的成长画像");
  }

  // ---------------------------------------------------------------- 班级主表

  /**
   * 班级列表。
   *
   * 管理员看全部；教师只看到自己带的班；学生只看到自己所在班。
   * 这不是「前端过滤」，是数据出口就收窄 —— 前端过滤等于把全校班级先发出去再藏起来。
   */
  async list(actor: AuthUser, query: ListClassesQueryDto) {
    const where = await this.scopeFor(actor, query);
    const rows = await this.prisma.class.findMany({
      where,
      orderBy: [
        { schoolYear: "desc" },
        { grade: "asc" },
        { sortNo: "asc" },
        { name: "asc" },
      ],
      include: { _count: { select: { students: true, teachers: true } } },
    });
    return { items: rows.map(publicClass) };
  }

  /**
   * 可选班级清单（教师首次登录选班级用）。
   *
   * 只给班级名与年级这类公开信息，不带任何学生数据 ——
   * 班级名字本身不是隐私，需要防的是「某个班的学生画像被外人看到」。
   * 这里之所以要单开一个接口而不用 GET /classes：
   * 老师第一次登录时还没有任何归属记录，GET /classes 对他必然是空的，
   * 他就没法选。管理员那边也顺手用同一个接口做下拉框。
   */
  async options(actor: AuthUser) {
    if (actor.role === "student") {
      throw Errors.forbidden("班级选项仅对教师与管理员开放");
    }
    const rows = await this.prisma.class.findMany({
      where: { deletedAt: null },
      orderBy: [
        { schoolYear: "desc" },
        { grade: "asc" },
        { sortNo: "asc" },
        { name: "asc" },
      ],
      select: { id: true, name: true, grade: true, schoolYear: true, sortNo: true },
    });
    return {
      items: rows.map((c) => ({
        id: c.id,
        name: c.name,
        grade: c.grade,
        school_year: c.schoolYear,
        sort_no: c.sortNo,
      })),
    };
  }

  /** 列表的可见范围。 */
  private async scopeFor(
    actor: AuthUser,
    query: ListClassesQueryDto,
  ): Promise<Prisma.ClassWhereInput> {
    const base: Prisma.ClassWhereInput = {
      deletedAt: null,
      ...(query.school_year ? { schoolYear: query.school_year } : {}),
      ...(query.grade ? { grade: query.grade } : {}),
      ...(query.keyword
        ? { name: { contains: query.keyword.trim(), mode: "insensitive" } }
        : {}),
    };
    if (actor.role === "admin") return base;
    if (actor.role === "teacher") {
      return { ...base, id: { in: await this.teacherClassIds(actor.id) } };
    }
    // 学生：只看自己所在班。
    // class_id 是权威归属；class_name 是历史快照，老数据可能只有名字没有 id，两个都认。
    const me = await this.prisma.user.findFirst({
      where: { id: actor.id, deletedAt: null },
      select: { classId: true, className: true },
    });
    const or: Prisma.ClassWhereInput[] = [];
    if (me?.classId) or.push({ id: me.classId });
    if (me?.className) or.push({ name: me.className });
    return or.length ? { ...base, OR: or } : { ...base, id: NO_CLASS_ID };
  }

  /** 建班：仅管理员。 */
  async create(actor: AuthUser, dto: CreateClassDto) {
    this.assertAdmin(actor);
    const name = dto.name.trim();
    const grade = dto.grade.trim();
    const schoolYear = dto.school_year.trim();
    await this.assertNameFree(schoolYear, name);
    try {
      const row = await this.prisma.class.create({
        data: {
          name,
          grade,
          schoolYear,
          sortNo: dto.sort_no ?? 0,
          createdById: actor.id,
        },
        include: { _count: { select: { students: true, teachers: true } } },
      });
      await this.audit.write(actor.id, "class_create", "classes", row.id, {
        name,
        grade,
        schoolYear,
      });
      return publicClass(row);
    } catch (err) {
      throw this.mapClassError(err);
    }
  }

  /** 改班：仅管理员。 */
  async update(actor: AuthUser, id: string, dto: UpdateClassDto) {
    this.assertAdmin(actor);
    const classId = requireUuid(id, "班级 ID");
    const current = await this.prisma.class.findFirst({
      where: { id: classId, deletedAt: null },
    });
    if (!current) throw Errors.notFound("班级不存在");

    // Prisma 的更新类型把标量字段写成「值或更新指令」的联合类型，
    // 这里自己收成普通标量，读起来清楚，传给 Prisma 也完全合法。
    const data: { name?: string; grade?: string; schoolYear?: string; sortNo?: number } = {};
    if (dto.name !== undefined) data.name = dto.name.trim();
    if (dto.grade !== undefined) data.grade = dto.grade.trim();
    if (dto.school_year !== undefined) data.schoolYear = dto.school_year.trim();
    if (dto.sort_no !== undefined) data.sortNo = dto.sort_no;

    const name = data.name ?? current.name;
    const schoolYear = data.schoolYear ?? current.schoolYear;
    if (name !== current.name || schoolYear !== current.schoolYear) {
      await this.assertNameFree(schoolYear, name, classId);
    }

    try {
      const row = await this.prisma.class.update({
        where: { id: classId },
        data,
        include: { _count: { select: { students: true, teachers: true } } },
      });
      await this.audit.write(actor.id, "class_update", "classes", classId, {
        name,
        grade: data.grade ?? current.grade,
        schoolYear,
      });
      return publicClass(row);
    } catch (err) {
      throw this.mapClassError(err);
    }
  }

  /**
   * 软删班级：仅管理员。
   *
   * 软删不会触发数据库的 ON DELETE CASCADE / SET NULL，
   * 所以关联数据必须手工收拾干净，否则会留下两种幽灵数据：
   *   · teacher_classes 里还挂着老师与这个已删班的归属；
   *   · users.class_id 还指着这个已删班，学生在「我的班级」里看到一个空班。
   */
  async remove(actor: AuthUser, id: string) {
    this.assertAdmin(actor);
    const classId = requireUuid(id, "班级 ID");
    const current = await this.prisma.class.findFirst({
      where: { id: classId, deletedAt: null },
    });
    if (!current) throw Errors.notFound("班级不存在");

    await this.prisma.$transaction(async (tx) => {
      await tx.teacherClass.deleteMany({ where: { classId } });
      await tx.user.updateMany({ where: { classId }, data: { classId: null } });
      await tx.class.update({ where: { id: classId }, data: { deletedAt: new Date() } });
    });
    await this.audit.write(actor.id, "class_delete", "classes", classId, {
      name: current.name,
    });
    return { ok: true };
  }

  /** 管理员才有的写操作，service 层再兜一道底。 */
  private assertAdmin(actor: AuthUser): void {
    if (actor.role !== "admin") throw Errors.forbidden("仅管理员可维护班级信息");
  }

  /**
   * 同一年内班级名唯一。
   *
   * 唯一索引建在 (school_year, name) 上且不带 deleted_at 条件，
   * 所以软删过的班级名在同一年内仍然占位 —— 这里要把这件事说清楚，
   * 而不是等数据库抛 23505。
   */
  private async assertNameFree(
    schoolYear: string,
    name: string,
    exceptId?: string,
  ): Promise<void> {
    const dup = await this.prisma.class.findFirst({
      where: { schoolYear, name, ...(exceptId ? { NOT: { id: exceptId } } : {}) },
      select: { id: true, deletedAt: true },
    });
    if (!dup) return;
    throw Errors.conflict(
      dup.deletedAt
        ? "同一年内已存在同名班级（该名称曾被删除），请换一个名称或联系管理员"
        : "同一年内已存在同名班级",
      "CLASS_NAME_EXISTS",
    );
  }

  private mapClassError(err: unknown): unknown {
    const mapped = mapPgError(err);
    if (mapped && mapped.code === 40912) {
      return Errors.conflict("同一年内已存在同名班级", "CLASS_NAME_EXISTS");
    }
    return mapped || err;
  }

  /**
   * 按班级全名解析出 class_id。
   *
   * 注册与批量建号时手里只有一个班级名字符串（「高一五班」），
   * 而学生归属的权威字段是 class_id。这里按「最近的学年优先」找同名班级：
   *
   *   · 找得到 → 顺手把 class_id 写上，学生一进系统就落在正确的班；
   *   · 找不到 → 返回 null，不报错。班级主表是管理员维护的，
   *     学生自己填的名字不一定与主表一致（可能是新班还没建），
   *     这时不该拦住注册，只是不挂班级，等管理员在「账号与权限」里补。
   */
  async resolveClassIdByName(name: string | null | undefined): Promise<string | null> {
    const target = String(name ?? "").trim();
    if (!target) return null;
    const hit = await this.prisma.class.findFirst({
      where: { name: target, deletedAt: null },
      orderBy: [{ schoolYear: "desc" }, { createdAt: "desc" }],
      select: { id: true },
    });
    return hit?.id ?? null;
  }

  // ---------------------------------------------------------------- 教师归属

  /**
   * 查某个人的任教班级。
   *
   * 管理员看任意人；教师只能看自己 —— 别人的任教班级属于他人的人事信息，
   * 教师之间互相可见没有业务道理。
   */
  async listTeacherClasses(actor: AuthUser, userId: string) {
    if (actor.role === "student") throw Errors.forbidden("仅教师与管理员可查看任教班级");
    // 教师端「我教的班」直接用 me 表示自己；先归一到真实 id 再做越权判断，
    // 否则 actor.id(UUID) 与字符串 me 必然不等，页面一进就被 403。
    const targetId = userId === "me" ? actor.id : userId;
    if (actor.role === "teacher" && actor.id !== targetId) {
      throw Errors.forbidden("只能查看自己的任教班级");
    }
    const target = await this.prisma.user.findFirst({
      where: { id: targetId, deletedAt: null },
      select: { id: true, name: true, role: true },
    });
    if (!target) throw Errors.notFound("用户不存在");
    const rows = await this.prisma.teacherClass.findMany({
      where: { teacherId: targetId, class: { deletedAt: null } },
      orderBy: [
        { class: { schoolYear: "desc" } },
        { class: { grade: "asc" } },
        { class: { sortNo: "asc" } },
        { class: { name: "asc" } },
      ],
      include: {
        class: {
          select: { id: true, name: true, grade: true, schoolYear: true, sortNo: true },
        },
      },
    });
    return {
      teacher_id: target.id,
      teacher_name: target.name,
      items: rows.map((r) => ({
        class_id: r.classId,
        class_name: r.class.name,
        grade: r.class.grade,
        school_year: r.class.schoolYear,
        sort_no: r.class.sortNo,
        is_head: r.isHead,
        confirmed: r.confirmedAt !== null,
        confirmed_at: r.confirmedAt,
        assigned_at: r.assignedAt,
      })),
    };
  }

  /**
   * 管理员整体替换某教师的班级归属。
   *
   * 两条语义要记牢：
   *   1) 整体替换：不在 class_ids 里的旧归属直接删掉，不做增量合并；
   *   2) 管理员指派是权威口径，随时可改，不依赖老师是否「确认」过。
   */
  async assign(actor: AuthUser, userId: string, dto: AssignTeacherClassesDto) {
    this.assertAdmin(actor);
    const teacherId = requireUuid(userId, "用户 ID");
    const target = await this.prisma.user.findFirst({
      where: { id: teacherId, deletedAt: null },
      select: { id: true, name: true, role: true },
    });
    if (!target) throw Errors.notFound("用户不存在");
    if (target.role !== "teacher") throw Errors.validation("仅可为教师设置任教班级");

    const classIds = [...new Set(dto.class_ids ?? [])];
    const isHeadMap = dto.is_head_map ?? {};
    for (const [cid, flag] of Object.entries(isHeadMap)) {
      if (typeof flag !== "boolean") throw Errors.validation("is_head_map 的取值必须是布尔值");
      if (classIds.length && !classIds.includes(cid)) {
        throw Errors.validation("is_head_map 里出现了不在班级名单中的班级");
      }
    }
    await this.assertClassesExist(classIds);

    await this.prisma.$transaction(async (tx) => {
      const previous = await tx.teacherClass.findMany({
        where: { teacherId },
        select: { classId: true },
      });
      if (classIds.length === 0) {
        await tx.teacherClass.deleteMany({ where: { teacherId } });
      } else {
        await tx.teacherClass.deleteMany({
          where: { teacherId, classId: { notIn: classIds } },
        });
      }
      for (const cid of classIds) {
        await tx.teacherClass.upsert({
          where: { teacherId_classId: { teacherId, classId: cid } },
          create: {
            teacherId,
            classId: cid,
            isHead: isHeadMap[cid] ?? false,
            assignedAt: new Date(),
          },
          update: {
            isHead: isHeadMap[cid] ?? false,
            assignedAt: new Date(),
          },
        });
      }
      await this.syncHeadTeacher(tx, [
        ...previous.map((p) => p.classId),
        ...classIds,
      ]);
    });
    await this.audit.write(actor.id, "teacher_class_assign", "users", teacherId, {
      class_ids: classIds,
    });
    return this.listTeacherClasses(actor, teacherId);
  }

  /**
   * 老师自己选任教班级：随时可改，保存后立即生效。
   *
   * V2.6.8：去掉了「确认后锁定」的旧口径。班主任归属显示的「待确认」
   * 曾让老师以为自己没入口改——现在归属完全以这里保存的结果为准，
   * 管理员指派也好、老师自选也好，改完就是最终状态，不需要再点确认。
   */
  async setOwn(actor: AuthUser, dto: AssignTeacherClassesDto) {
    if (actor.role !== "teacher") throw Errors.forbidden("仅教师可设置自己的任教班级");
    const classIds = [...new Set(dto.class_ids ?? [])];
    if (!classIds.length) throw Errors.validation("请至少选择一个任教班级");

    const existing = await this.prisma.teacherClass.findMany({
      where: { teacherId: actor.id },
      select: { classId: true },
    });
    await this.assertClassesExist(classIds);

    await this.prisma.$transaction(async (tx) => {
      const keep = new Set(classIds);
      for (const e of existing) {
        if (keep.has(e.classId)) continue;
        await tx.teacherClass.delete({
          where: { teacherId_classId: { teacherId: actor.id, classId: e.classId } },
        });
      }
      for (const cid of classIds) {
        await tx.teacherClass.upsert({
          where: { teacherId_classId: { teacherId: actor.id, classId: cid } },
          create: {
            teacherId: actor.id,
            classId: cid,
            isHead: false,
            assignedAt: new Date(),
          },
          // 保留管理员标过的「班主任」标记：老师自选只管带哪个班，
          // 是不是班主任由管理员定。确认状态已是历史字段，不再重置。
          update: {},
        });
      }
      await this.syncHeadTeacher(tx, [...existing.map((e) => e.classId), ...classIds]);
    });
    await this.audit.write(actor.id, "teacher_class_self_assign", "users", actor.id, {
      class_ids: classIds,
    });
    return this.listTeacherClasses(actor, actor.id);
  }

  /**
   * 兼容旧客户端的「确认」调用：V2.6.8 起归属已无需确认，
   * 这里只做幂等响应，不再写 confirmedAt、不再锁定归属。
   * 新前端不应再调用它；保留仅为不让升级期间的旧页面报错。
   */
  async confirmOwn(actor: AuthUser) {
    if (actor.role !== "teacher") throw Errors.forbidden("仅教师可操作任教班级");
    const rows = await this.prisma.teacherClass.findMany({
      where: { teacherId: actor.id },
      select: { confirmedAt: true },
    });
    if (!rows.length) throw Errors.validation("请先选择任教班级");
    return { ok: true, confirmed_at: rows[0]?.confirmedAt ?? null };
  }

  private async assertClassesExist(classIds: string[]): Promise<void> {
    if (!classIds.length) return;
    const found = await this.prisma.class.findMany({
      where: { id: { in: classIds }, deletedAt: null },
      select: { id: true },
    });
    if (found.length !== classIds.length) {
      throw Errors.validation("班级名单里存在无效或已删除的班级");
    }
  }

  /**
   * 把 classes.head_teacher_id 与 teacher_classes.is_head 对齐。
   *
   * 关联表是权威来源；主表上的 head_teacher_id 只是给「班主任是谁」一个直读位。
   * 一个班被标了多个班主任时置空 —— 与其猜一个，不如不猜。
   */
  private async syncHeadTeacher(
    tx: Prisma.TransactionClient,
    classIds: string[],
  ): Promise<void> {
    const ids = [...new Set(classIds)];
    for (const cid of ids) {
      const heads = await tx.teacherClass.findMany({
        where: { classId: cid, isHead: true },
        select: { teacherId: true },
      });
      await tx.class.update({
        where: { id: cid },
        data: { headTeacherId: heads.length === 1 ? heads[0].teacherId : null },
      });
    }
  }
}
