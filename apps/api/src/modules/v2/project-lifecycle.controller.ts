import { Body, Controller, Delete, Get, Param, Patch, Post, Query, UsePipes } from "@nestjs/common";
import { CurrentUser } from "../../common/decorators/current-user.decorator";
import { AuthUser } from "../../common/guards/auth.types";
import { UuidParamPipe } from "../../common/pipes/uuid-param.pipe";
import { ProjectLifecycleService } from "./project-lifecycle.service";

type Q = Record<string, string | undefined>;
type Row = Record<string, unknown>;

/**
 * V2.4 · 课题全周期 + 跨班组队 + 结题答辩包（灵感 6）
 *
 * 路径挂在 /v2-ext/project-lifecycle 下，分五组：
 *   templates  申报书模板（管理员维护）
 *   proposals  申报书（学生填、教师评审、通过即立项）
 *   advisors   导师档案与匹配（推荐 + 申请制）
 *   teams      跨班组队（申请 → 队长确认 → 教师审批）
 *   defense    结题答辩包（内容快照）
 */
@UsePipes(new UuidParamPipe())
@Controller("v2-ext/project-lifecycle")
export class ProjectLifecycleController {
  constructor(private readonly service: ProjectLifecycleService) {}

  // ---------------- 申报书模板 ----------------

  @Get("templates")
  templates(@CurrentUser() user: AuthUser, @Query() q: Q) {
    return this.service.templates(user, q);
  }

  @Post("templates")
  createTemplate(@CurrentUser() user: AuthUser, @Body() body: Row) {
    return this.service.saveTemplate(user, body);
  }

  @Patch("templates/:id")
  updateTemplate(
    @CurrentUser() user: AuthUser,
    @Param("id") id: string,
    @Body() body: Row,
  ) {
    return this.service.saveTemplate(user, body, id);
  }

  @Delete("templates/:id")
  removeTemplate(@CurrentUser() user: AuthUser, @Param("id") id: string) {
    return this.service.removeTemplate(user, id);
  }

  // ---------------- 申报书 ----------------

  @Get("proposals")
  listProposals(@CurrentUser() user: AuthUser, @Query() q: Q) {
    return this.service.listProposals(user, q);
  }

  @Post("proposals")
  createProposal(@CurrentUser() user: AuthUser, @Body() body: Row) {
    return this.service.createProposal(user, body);
  }

  @Patch("proposals/:id")
  updateProposal(
    @CurrentUser() user: AuthUser,
    @Param("id") id: string,
    @Body() body: Row,
  ) {
    return this.service.updateProposal(user, id, body);
  }

  @Post("proposals/:id/submit")
  submitProposal(@CurrentUser() user: AuthUser, @Param("id") id: string) {
    return this.service.submitProposal(user, id);
  }

  @Post("proposals/:id/withdraw")
  withdrawProposal(@CurrentUser() user: AuthUser, @Param("id") id: string) {
    return this.service.withdrawProposal(user, id);
  }

  @Post("proposals/:id/review")
  reviewProposal(
    @CurrentUser() user: AuthUser,
    @Param("id") id: string,
    @Body() body: Row,
  ) {
    return this.service.reviewProposal(user, id, body);
  }

  // ---------------- 导师匹配 ----------------

  @Get("advisors")
  listAdvisors(@CurrentUser() user: AuthUser) {
    return this.service.listAdvisors(user);
  }

  @Post("advisors")
  createAdvisor(@CurrentUser() user: AuthUser, @Body() body: Row) {
    return this.service.saveAdvisor(user, body);
  }

  @Patch("advisors/:id")
  updateAdvisor(
    @CurrentUser() user: AuthUser,
    @Param("id") id: string,
    @Body() body: Row,
  ) {
    return this.service.saveAdvisor(user, body, id);
  }

  /** 推荐导师（按学科 + 方向打分）。 */
  @Post("advisors/recommend")
  recommend(@CurrentUser() user: AuthUser, @Body() body: Row) {
    return this.service.recommendAdvisors(user, body);
  }

  /** 学生申请导师。 */
  @Post("proposals/:id/advisor-request")
  requestAdvisor(
    @CurrentUser() user: AuthUser,
    @Param("id") id: string,
    @Body() body: Row,
  ) {
    return this.service.requestAdvisor(user, id, body);
  }

  /** 导师接受 / 婉拒。 */
  @Post("proposals/:id/advisor-decide")
  decideAdvisor(
    @CurrentUser() user: AuthUser,
    @Param("id") id: string,
    @Body() body: Row,
  ) {
    return this.service.decideAdvisor(user, id, body);
  }

  // ---------------- 跨班组队 ----------------

  @Get("teams")
  listTeams(@CurrentUser() user: AuthUser, @Query() q: Q) {
    return this.service.listTeams(user, q);
  }

  @Post("teams")
  createTeam(@CurrentUser() user: AuthUser, @Body() body: Row) {
    return this.service.createTeam(user, body);
  }

  @Post("teams/:id/join")
  joinTeam(
    @CurrentUser() user: AuthUser,
    @Param("id") id: string,
    @Body() body: Row,
  ) {
    return this.service.joinTeam(user, id, body);
  }

  @Post("teams/:id/members/:memberId/decide")
  decideMember(
    @CurrentUser() user: AuthUser,
    @Param("id") id: string,
    @Param("memberId") memberId: string,
    @Body() body: Row,
  ) {
    return this.service.decideMember(user, id, memberId, body);
  }

  /** 教师审批组队（跨班必须教师批）。 */
  @Post("teams/:id/review")
  reviewTeam(
    @CurrentUser() user: AuthUser,
    @Param("id") id: string,
    @Body() body: Row,
  ) {
    return this.service.reviewTeam(user, id, body);
  }

  @Post("teams/:id/dissolve")
  dissolveTeam(@CurrentUser() user: AuthUser, @Param("id") id: string) {
    return this.service.dissolveTeam(user, id);
  }

  // ---------------- 结题答辩包 ----------------

  @Get("defenses")
  listDefenses(@CurrentUser() user: AuthUser, @Query() q: Q) {
    return this.service.listDefenses(user, q);
  }

  @Get("defenses/:id")
  defenseDetail(@CurrentUser() user: AuthUser, @Param("id") id: string) {
    return this.service.defenseDetail(user, id);
  }

  /** 生成答辩包（快照）。 */
  @Post("projects/:id/defense")
  generateDefense(@CurrentUser() user: AuthUser, @Param("id") id: string) {
    return this.service.generateDefense(user, id);
  }
}
