import { Injectable } from "@nestjs/common";
import { JwtService } from "@nestjs/jwt";
import * as bcrypt from "bcryptjs";
import { createHash } from "crypto";
import { Errors } from "../../common/errors/app-error";
import { mapPgError } from "../../common/errors/pg-error";
import { normalizeGPrincipal, normalizeIdPrincipal, normalizeLoginPrincipal, studentPrincipal, idPrincipalIssueText } from "../../common/utils/g-principal";
import { PrismaService } from "../../common/prisma/prisma.service";
import {
  accountLoginLimiter,
  authCredentialKey,
  globalAuthLimiter,
  loginLimiter,
  registrationLimiter,
  registrationStatusLimiter,
} from "../../common/utils/rate-limit";
import { AuthUser } from "../../common/guards/auth.types";
import { AuthRepository } from "./auth.repository";
import { WxService } from "./wx.service";
import { ChangePasswordDto, LoginDto } from "./dto/login.dto";
import { SubmitNicknameDto } from "./dto/nickname.dto";
import { RegisterDto, RegistrationCredentialsDto, ResubmitRegistrationDto } from "./dto/registration.dto";
import { ClassRegistryService } from "../classes/classes.service";

@Injectable()
export class AuthService {
  constructor(
    private readonly repo: AuthRepository,
    private readonly jwt: JwtService,
    private readonly wx: WxService,
    private readonly prisma: PrismaService,
    private readonly classes: ClassRegistryService,
  ) {}

  /**
   * 登录限流键。
   *
   * 之前这里把 UA 哈希拼进了键里，看着精细，实际是个漏洞：
   * 攻击者只要每次换一个 User-Agent，就能拿到一份全新的计数桶，
   * 于是「5 次失败锁定」形同虚设。UA 是攻击者完全可控的输入，
   * 不能参与任何安全决策的键。
   *
   * 现在只按「账号 + 来源 IP」计数：
   * - 撞库（同 IP 试很多账号）→ 被 IP 维度限流挡住；
   * - 定向爆破（换 IP 试同一账号）→ 被账号维度限流挡住。
   * 两个维度缺一不可。
   */
  private loginKey(principal: string, ip: string) {
    const digest = createHash("sha256").update(principal).digest("hex").slice(0, 16);
    return `${digest}|${ip}`;
  }

  /** 纯账号维度的限流键：不带 IP，用于挡住换 IP 的分布式爆破。 */
  private accountKey(principal: string) {
    return createHash("sha256").update(principal).digest("hex").slice(0, 16);
  }

  private registrationKey(principal: string, ip: string) {
    const digest = createHash("sha256").update(principal).digest("hex").slice(0, 16);
    return `${digest}|${ip}`;
  }

  private async checkRegistrationRate(principal: string, ip: string): Promise<void> {
    const hit = await registrationLimiter.hit(this.registrationKey(principal, ip));
    if (!hit.allowed) throw Errors.loginRate("操作过于频繁，请稍后");
  }

  /**
   * V2.2（I 组）· 注册状态查询限流：同 IP + 同姓名双维度，每分钟 5 次。
   * 只按 IP 的话，换个 IP 就能一直查同一个人；加上姓名维度后，
   * 「换 IP 查同一个名字」也会被挡住，而不同人正常互不影响。
   */
  private async checkRegistrationStatusRate(name: string, ip: string): Promise<void> {
    const byIp = await registrationStatusLimiter.hit(`ip:${ip}`);
    const byName = await registrationStatusLimiter.hit(`name:${name.toLowerCase()}`);
    if (!byIp.allowed || !byName.allowed) {
      throw Errors.validation("查询太频繁，请稍后再试");
    }
  }

  /** 学生按「班级 姓名」定位；教师按身份证定位，同时兼容历史 G 账号查询。 */
  private resolveRegistrationPrincipal(dto: {
    role: string;
    name?: string;
    principal?: string;
    class_name?: string;
  }): string | null {
    if (dto.role === "student") {
      return studentPrincipal(dto.class_name || "", (dto.name ?? "").trim());
    }
    return normalizeIdPrincipal(dto.principal || "") || normalizeGPrincipal(dto.principal || "");
  }

  /**
   * 查询注册状态用的凭据校验。
   *
   * 与登录不同，这里要区分「查无此记录」与「密码不对」，两种情况给不同的
   * 业务提示，方便师生自己核对（口径由用户确认：区分文案）。
   * 状态码统一 400，避免用状态码泄露「该姓名是否已注册」。
   */
  private async registrationUserForStatus(dto: RegistrationCredentialsDto, ip: string) {
    const role = dto.role === "teacher" ? "teacher" : "student";
    const name = (dto.name ?? "").trim();
    if (!name) throw Errors.validation("请填写姓名后再查询");
    if (!dto.password) throw Errors.validation("请填写注册时设置的密码后再查询");
    if (role === "teacher" && !(dto.principal ?? "").trim()) {
      throw Errors.validation("教师查询请填写 18 位身份证号码（注册账号）");
    }
    if (role === "student" && !(dto.class_name ?? "").trim()) {
      throw Errors.validation("学生查询请填写班级");
    }
    await this.checkRegistrationStatusRate(name, ip);
    const principal = this.resolveRegistrationPrincipal({
      role,
      name,
      principal: dto.principal,
      class_name: dto.class_name,
    });
    if (!principal) throw Errors.validation("没有查到对应的注册记录，请核对姓名与班级（或身份证号）");
    const user = await this.repo.findByPrincipal(principal);
    if (!user) throw Errors.validation("没有查到对应的注册记录，请核对姓名与班级（或身份证号）");
    const ok = await bcrypt.compare(dto.password, user.passwordHash);
    if (!ok) throw Errors.validation("密码不正确，请核对注册时设置的密码");
    return user;
  }

  private async registrationUser(dto: RegistrationCredentialsDto, ip: string) {
    const principal = this.resolveRegistrationPrincipal(dto);
    if (!principal) throw Errors.unauthorized("账号或密码错误");
    await this.checkRegistrationRate(principal, ip);
    const user = await this.repo.findByPrincipal(principal);
    if (!user || !(await bcrypt.compare(dto.password ?? "", user.passwordHash))) {
      throw Errors.unauthorized("账号或密码错误");
    }
    return user;
  }

  async register(dto: RegisterDto, ip: string) {
    const isStudent = dto.role === "student";
    const principal = isStudent
      ? studentPrincipal(dto.class_name || "", dto.name)
      : normalizeIdPrincipal(dto.principal || "");
    if (!principal) {
      // 身份证失败有三种原因（格式 / 出生日期 / 校验位），分开说，
      // 否则「校验位不对」会被说成「不是 18 位身份证号码」，误导用户。
      throw Errors.validation(
        isStudent
          ? "请填写班级与姓名"
          : idPrincipalIssueText(dto.principal || "") || "账号应为 18 位身份证号码",
      );
    }
    await this.checkRegistrationRate(principal, ip);
    if (dto.password !== dto.confirm_password) throw Errors.validation("两次输入的密码不一致");
    if (Buffer.byteLength(dto.password, "utf8") > 72) throw Errors.validation("密码不能超过 72 字节");

    // 命中在册名单的学生直接开通，并要求首次登录改密；未命中仍进人工审核队列。
    const className = (dto.class_name || "").trim();
    const autoApproved = isStudent
      ? Boolean(
          await this.prisma.studentRoster.findUnique({
            where: { className_name: { className, name: dto.name.trim() } },
            select: { id: true },
          }),
        )
      : false;
    const accepted = {
      accepted: true,
      auto_approved: autoApproved,
      must_change_password: autoApproved,
      message: autoApproved
        ? "你已在学校名单中，账号已直接开通。请登录后立即修改密码。"
        : "注册申请已提交，请等待实验员审核",
    };
    const passwordHash = await bcrypt.hash(dto.password, 10);
    // V2.4.35：只判存活账号。软删账号已被 0042 的部分唯一索引让出登录名，
    // 同名不同人重新注册会 INSERT 一条全新 id 的账号（不继承旧成长档案），
    // 不再有「复活同一个 id」这条路径。
    const existing = await this.repo.findByPrincipal(principal);
    if (existing) {
      // 存活账号重复注册：保持幂等，绝不覆盖他人密码与审核状态。
      return accepted;
    }
    try {
      // 学生注册时顺手把班级主表里的同名班解析出来写进 class_id，
      // 这样「老师只看本班学生」对新注册的账号立刻生效；
      // 解析不到（班级主表还没建这个班）也不拦注册，留给管理员补。
      //
      // 这里对 classes 做了存在性判断：解析班级是「锦上添花」，
      // 不能因为它出错就让人注册不了。
      const classId =
        isStudent && this.classes
          ? await this.classes.resolveClassIdByName(className)
          : null;
      await this.repo.createRegistration({
        principal,
        name: dto.name.trim(),
        role: dto.role,
        passwordHash,
        status: "active",
        approvalStatus: autoApproved ? "approved" : "pending",
        mustChangePassword: autoApproved,
        registrationSubmittedAt: new Date(),
        className: className || null,
        classId,
        grade: dto.grade?.trim() || null,
      });
      return accepted;
    } catch (err) {
      const mapped = mapPgError(err);
      // 并发注册同名：另一个请求已经建好，按幂等成功处理。
      if (mapped?.code === 40912) return accepted;
      throw mapped || err;
    }
  }

  async registrationStatus(dto: RegistrationCredentialsDto, ip: string) {
    const user = await this.registrationUserForStatus(dto, ip);
    const status = user.approvalStatus;
    return {
      status,
      message: this.registrationStatusMessage(status, user.registrationRejectReason),
      name: user.name,
      role: user.role,
      class_name: user.className,
      grade: user.grade,
      submitted_at: user.registrationSubmittedAt,
      reviewed_at: user.registrationReviewedAt,
      reject_reason: status === "rejected" ? user.registrationRejectReason : null,
    };
  }

  /**
   * 四种状态的统一文案（I 组口径：四态一句话说清）。
   * 前端直接展示这段话，不用自己拼，也就不会出现「两种状态同一句话」的糊涂。
   */
  private registrationStatusMessage(status: string, rejectReason?: string | null): string {
    switch (status) {
      case "pending":
        return "申请已提交，正在等待实验员审核，请耐心等待。";
      case "approved":
        return "审核已通过，请直接用姓名与密码登录。";
      case "rejected":
        return rejectReason
          ? `申请未通过审核：${rejectReason}。可修改后重新提交。`
          : "申请未通过审核，可修改后重新提交。";
      default:
        return "该账号当前状态异常，请联系实验员或管理员。";
    }
  }

  async resubmitRegistration(dto: ResubmitRegistrationDto, ip: string) {
    const user = await this.registrationUser(dto, ip);
    if (user.approvalStatus !== "rejected") throw Errors.conflict("仅已驳回的申请可重新提交");
    const result = await this.repo.resubmitRegistration(user.id, {
      name: (dto.name ?? "").trim(),
      role: dto.role,
      className: dto.class_name?.trim() || null,
      grade: dto.grade?.trim() || null,
      approvalStatus: "pending",
      registrationSubmittedAt: new Date(),
      registrationReviewedAt: null,
      registrationReviewedBy: null,
      registrationRejectReason: null,
    });
    if (result.count !== 1) throw Errors.conflict("申请状态已变化，请刷新后重试");
    return { accepted: true, message: "已重新提交，请等待实验员审核" };
  }

  async login(dto: LoginDto, ip: string, _ua: string) {
    const principal = normalizeLoginPrincipal(dto.principal);
    // 两道闸：
    // 1) 账号 + IP 组合：挡住同 IP 的撞库与定向爆破；
    // 2) 纯账号（跨 IP）：挡住换 IP 绕过第一道的分布式爆破。
    // 两道闸互不依赖：并发打，把两次共享计数往返压到一次 RTT。
    // 仍然 await 完再判断，任何一道超阈值都会挡住登录。
    const [hit, accountHit] = await Promise.all([
      loginLimiter.hit(this.loginKey(principal, ip)),
      accountLoginLimiter.hit(this.accountKey(principal)),
    ]);
    if (!hit.allowed) {
      throw Errors.loginRate();
    }
    if (!accountHit.allowed) {
      throw Errors.loginRate("该账号登录尝试过于频繁，请稍后再试");
    }
    const user = await this.repo.findByPrincipal(principal);
    if (!user || user.status !== "active" || user.approvalStatus !== "approved") {
      throw Errors.unauthorized("账号或密码错误");
    }
    const ok = await bcrypt.compare(dto.password, user.passwordHash);
    if (!ok) throw Errors.unauthorized("账号或密码错误");
    // 登录成功后要清三只桶、更新登录时间——四件事互不依赖，并发完成。
    // 串行时这里是四次共享计数往返，叠加起来是登录慢的主要来源之一。
    // 这里用原始 dto.principal 拼 key，与中间件读到的请求体完全一致；
    // 不能用 normalizeLoginPrincipal 之后的 principal，两边规范化结果可能不同。
    await Promise.all([
      loginLimiter.reset(this.loginKey(principal, ip)),
      accountLoginLimiter.reset(this.accountKey(principal)),
      // 中间件的登录凭据桶也在记这次尝试，成功后必须一并清掉：
      // 否则正常用户（以及全量回归脚本）反复登录会被自己的全局闸挡住。
      globalAuthLimiter.reset(
        authCredentialKey(`principal:${dto.principal.trim().toLowerCase()}`),
      ),
      this.repo.touchLogin(user.id),
    ]);
    // 签 token 与查教师班级状态互不依赖，并发完成（教师登录少一次串行往返）。
    const [token, classState] = await Promise.all([
      this.jwt.signAsync({
        sub: user.id,
        role: user.role,
        name: user.name,
        token_ver: user.tokenVer,
      }),
      this.teacherClassState(user),
    ]);
    let kiosk_session_id: string | undefined;
    if (dto.device_id) {
      const session = await this.repo.createKioskSession(user.id, dto.device_id);
      kiosk_session_id = session.id;
    }
    return {
      access_token: token,
      token_type: "Bearer",
      must_change_password: user.mustChangePassword,
      // must_change_password 必须同时放进 user：前端把它存进会话用于路由守卫，
      // 只放在顶层会导致守卫读到 undefined，直接进管理台再被所有接口 403。
      user: {
        id: user.id,
        principal: user.principal,
        name: user.name,
        role: user.role,
        must_change_password: user.mustChangePassword,
        ...classState,
      },
      kiosk_session_id,
    };
  }

  /**
   * 改密码。
   *
   * 教师在这次改密里必须把任教班级一起定下来。
   *
   * 为什么绑在一起：老师登录后不知道自己属于哪个班，
   * 班级画像看不到、学生名单对不上、共建也发不到班里去 ——
   * 与其放他进来之后再修，不如第一次就把这件事做完。
   * 新注册的教师会被 PasswordChangeGuard 拦到改密页，这条路径就是主入口。
   *
   * 若管理员已经指派过归属，则以管理员的为准，老师的提交被忽略并回一句提示；
   * 老师想改，只能找管理员（或者管理员改完后老师再确认）。
   */
  async changePassword(actor: AuthUser, dto: ChangePasswordDto) {
    const user = await this.repo.findById(actor.id);
    if (!user) throw Errors.unauthorized();
    const ok = await bcrypt.compare(dto.old_password, user.passwordHash);
    if (!ok) throw Errors.validation("旧密码不正确");

    let hint: string | undefined;
    if (user.role === "teacher") {
      // 用 teacherClassIds 而不是原始行数：指向已软删班级的归属不算数，
      // 否则老师会卡在一个「有归属但那个班已经没了」的死角里。
      const assigned = await this.classes.teacherClassIds(actor.id);
      if (assigned.length === 0) {
        const classIds = (dto.class_ids ?? []).filter((id) => Boolean(id));
        if (!classIds.length) throw Errors.validation("请先选择您任教的班级");
        await this.classes.setOwn(actor, { class_ids: classIds });
      } else if (dto.class_ids?.length) {
        hint = "任教班级已由管理员指派，本次提交的班级选择未生效";
      }
    }

    const hash = await bcrypt.hash(dto.new_password, 10);
    await this.repo.bumpTokenAndPassword(user.id, hash);
    return { ok: true, ...(hint ? { message: hint } : {}) };
  }

  async me(actor: AuthUser) {
    const user = await this.repo.findById(actor.id);
    if (!user) throw Errors.unauthorized();
    return {
      id: user.id,
      principal: user.principal,
      name: user.name,
      role: user.role,
      must_change_password: user.mustChangePassword,
      nickname: user.nickname ?? user.name,
      nickname_status: user.nicknameStatus,
      nickname_pending: user.nicknamePending ?? null,
      nickname_reject_reason: user.nicknameRejectReason ?? null,
      ...(await this.teacherClassState(user)),
    };
  }

  /**
   * 学生提交昵称修改。
   *
   * 只写待审字段，不动 name —— 昵称会出现在成果署名等公开位置，
   * 必须管理员点头才生效。审核期间仍可重新提交，后一次覆盖前一次。
   */
  async submitNickname(actor: AuthUser, dto: SubmitNicknameDto) {
    if (actor.role !== "student") {
      throw Errors.forbidden("仅学生可申请修改昵称");
    }
    const nickname = dto.nickname.trim();
    if (nickname.length < 2 || nickname.length > 16) {
      throw Errors.validation("昵称需为 2–16 个字");
    }
    // 昵称会出现在署名等位置，换行/控制字符会破坏排版，直接挡掉
    if ([...nickname].some((ch) => ch.charCodeAt(0) < 32 && !/\s/.test(ch))) {
      throw Errors.validation("昵称不能包含控制字符");
    }
    const result = await this.repo.submitNickname(actor.id, nickname);
    if (result.count !== 1) throw Errors.notFound("用户不存在");
    return {
      nickname: nickname,
      status: "pending",
      message: "昵称已提交，等待管理员审核",
    };
  }

  /**
   * 教师的班级状态：还差哪些班要选、已经带了哪些班。
   *
   * 前端要靠它判断「这次改密要不要顺便选班级」——
   * 首次登录时 PasswordChangeGuard 只放行 /auth/me 与 /classes/options，
   * 老师查不到自己的归属记录，只能从这里拿判断依据。
   */
  private async teacherClassState(user: {
    id: string;
    role: string;
  }): Promise<{ need_class_selection: boolean; teacher_class_ids: string[] }> {
    if (user.role !== "teacher") {
      return { need_class_selection: false, teacher_class_ids: [] };
    }
    const ids = await this.classes.teacherClassIds(user.id);
    return { need_class_selection: ids.length === 0, teacher_class_ids: ids };
  }

  /** 登录成功后的统一响应体，Web 与小程序共用，避免两端字段含义漂移。 */
  private async sessionPayload(user: {
    id: string;
    principal: string;
    name: string;
    role: string;
    mustChangePassword: boolean;
    tokenVer: number;
  }) {
    const token = await this.jwt.signAsync({
      sub: user.id,
      role: user.role,
      name: user.name,
      token_ver: user.tokenVer,
    });
    return {
      access_token: token,
      token_type: "Bearer",
      must_change_password: user.mustChangePassword,
      user: {
        id: user.id,
        principal: user.principal,
        name: user.name,
        role: user.role,
        must_change_password: user.mustChangePassword,
        ...(await this.teacherClassState(user)),
      },
    };
  }

  /** 小程序登录：已绑定直接给令牌，未绑定只回 need_bind，绝不静默建号。 */
  async wxLogin(code: string) {
    const session = await this.wx.code2session(code);
    const user = await this.wx.findByOpenid(session.openid);
    if (!user) return { need_bind: true as const };
    await this.repo.touchLogin(user.id);
    return { need_bind: false as const, ...(await this.sessionPayload(user)) };
  }

  async wxBindByPhone(code: string, phone: string) {
    const session = await this.wx.code2session(code);
    const bound = await this.wx.bindByPhone(session.openid, phone);
    const user = await this.repo.findById(bound.id);
    if (!user) throw Errors.unauthorized("账号不存在");
    if (user.status !== "active" || user.approvalStatus !== "approved") {
      throw Errors.unauthorized("账号未通过审核或已停用");
    }
    await this.repo.touchLogin(user.id);
    return this.sessionPayload(user);
  }

  /**
   * 新注册账号（学生「班级 姓名」、教师 18 位身份证号）没有登记手机号，
   * 手机号绑定路径不可用，这里改为账号 + 密码自证身份后绑定微信。
   * 与密码登录共用限流，避免拿绑定接口绕过登录防爆破。
   */
  async wxBindByAccount(code: string, principalRaw: string, password: string, ip: string) {
    const principal = normalizeLoginPrincipal(principalRaw);
    const key = this.loginKey(principal, ip);
    if (!(await loginLimiter.hit(key)).allowed) throw Errors.loginRate();
    if (!(await accountLoginLimiter.hit(this.accountKey(principal))).allowed) {
      throw Errors.loginRate("该账号登录尝试过于频繁，请稍后再试");
    }
    const session = await this.wx.code2session(code);
    const user = await this.repo.findByPrincipal(principal);
    if (!user || !(await bcrypt.compare(password, user.passwordHash))) {
      throw Errors.unauthorized("账号或密码错误");
    }
    if (user.status !== "active" || user.approvalStatus !== "approved") {
      throw Errors.unauthorized("账号未通过审核或已停用");
    }
    await this.wx.bindToUser(session.openid, user.id);
    await loginLimiter.reset(key);
    await this.repo.touchLogin(user.id);
    return this.sessionPayload(user);
  }

  async wxUnbind(actor: AuthUser) {
    return this.wx.unbind(actor.id);
  }

  async heartbeat(actor: AuthUser) {
    if (!actor.kioskSessionId) throw Errors.unauthorized("缺少一体机会话");
    await this.repo.heartbeat(actor.kioskSessionId, actor.id);
    return { ok: true };
  }

  async logoutKiosk(actor: AuthUser) {
    if (!actor.kioskSessionId) throw Errors.unauthorized("缺少一体机会话");
    await this.repo.logoutKiosk(actor.kioskSessionId, actor.id);
    return { ok: true };
  }
}
