/** OpenAPI 形状。禁止 labs.status / labs.active。 */

export type Role = 'admin' | 'teacher' | 'student';

export type ReservationStatus =
  | 'pending'
  | 'approved'
  | 'rejected'
  | 'cancelled'
  | 'completed'
  | 'expired';

export type RequestStatus = 'pending' | 'approved' | 'rejected' | 'withdrawn' | 'completed';

export type OccupancySource =
  | 'teacher'
  | 'experiment_request'
  | 'open_course'
  | 'legacy_migration';

export type OpenStatus = 'open' | 'closed' | 'maintenance';
export type VerificationStatus = 'pending_verification' | 'verified';

export type CourseStatus =
  | 'draft'
  | 'published'
  | 'signup_closed'
  | 'completed'
  | 'cancelled';

export type EnrollmentStatus = 'enrolled' | 'waitlisted' | 'cancelled';

export type RejectReasonType =
  | 'safety'
  | 'materials'
  | 'equipment'
  | 'time_conflict'
  | 'procedure'
  | 'other';

export type ApiReviewReason =
  | 'TIME_CONFLICT'
  | 'SAFETY_REJECT'
  | 'RESOURCE_UNAVAILABLE'
  | 'OTHER';

export interface ApiResponse<T = Record<string, unknown>> {
  code: number;
  data: T;
  message: string;
}

export interface PageQuery {
  page?: number;
  limit?: number;
}

export interface Paginated<T> {
  items: T[];
  total: number;
  page: number;
  limit: number;
  hasMore: boolean;
}

export interface AuthUser {
  id: string;
  principal: string;
  name: string;
  role: Role;
  must_change_password: boolean;
  status?: 'active' | 'disabled';
  /** V2.6.4 · 教师是否还没有任何任教班级（true 表示改密时必须选班） */
  need_class_selection?: boolean;
  /** V2.6.4 · 教师当前带的班级 id */
  teacher_class_ids?: string[];
  /** V2.6.9 · 当前生效昵称 */
  nickname?: string;
  /** V2.6.9 · 昵称审核状态：none / pending / approved / rejected */
  nickname_status?: 'none' | 'pending' | 'approved' | 'rejected';
  /** 待审昵称 */
  nickname_pending?: string | null;
  /** 驳回原因 */
  nickname_reject_reason?: string | null;
}

/** V2.6.9 · 昵称审核申请（管理员视角） */
export interface NicknameRequest {
  id: string;
  principal: string;
  current_name: string;
  requested_nickname: string | null;
  status: 'none' | 'pending' | 'approved' | 'rejected';
  reject_reason: string | null;
  reviewed_at: string | null;
  class_name: string | null;
}

export interface LoginRequest {
  principal: string;
  password: string;
  device_id?: string;
}

export interface LoginData {
  access_token?: string;
  token?: string;
  user: AuthUser;
  /** 顶层兼容字段；新版后端已同时写进 user。前端取值以 user 为准。 */
  must_change_password?: boolean;
  kiosk_session_id?: string;
}

export interface Lab {
  id: string;
  name: string;
  room_code: string;
  campus?: string;
  building?: string;
  room_no?: string;
  capacity?: number;
  open_status: OpenStatus;
  verification_status: VerificationStatus;
  verified_by?: string | null;
  verified_at?: string | null;
  aliases?: string[];
  /** 实验室实拍图 URL 列表 */
  images?: string[];
  /** 管理员勾选的安全隐患预设 key */
  hazards?: string[];
  /** 由后端映射好的中文标签，可直接展示 */
  hazard_labels?: string[];
  /** V2.2：学科、学段、指导老师 */
  subject?: string | null;
  stage?: string | null;
  advisor_name?: string | null;
  /** 带指导老师的展示名，申请页下拉直接用 */
  display_name?: string;
}

/** 安全隐患预设项：后端统一维护，设置页据此渲染勾选项。 */
export interface HazardPreset {
  key: string;
  label: string;
  group: string;
  note: string;
}

/** 常见实验室类型的快捷组合 */
export interface HazardTemplate {
  key: string;
  name: string;
  note: string;
  hazards: string[];
}

export interface LabRequest {
  name: string;
  room_code: string;
  campus?: string;
  building?: string;
  room_no?: string;
  capacity?: number;
  open_status?: OpenStatus;
  verification_status?: VerificationStatus;
  aliases?: string[];
  subject?: string;
  stage?: string;
  advisor_name?: string;
}

export interface Period {
  id: string;
  name: string;
  sort_no: number;
  starts_local: string;
  ends_local: string;
}

export interface Holiday {
  id: string;
  date: string;
  name: string;
  kind?: 'holiday';
}

export interface Reservation {
  id: string;
  lab_id: string;
  /** 列表接口只返回展示用的两项，不是完整 Lab。 */
  lab?: Pick<Lab, 'name' | 'room_code'> | null;
  user_id: string;
  user_name?: string;
  /** 学生班级或教师教研组 */
  class_or_group?: string | null;
  grade?: string | null;
  date: string;
  period_ids: string[];
  period_names?: string[];
  starts_at: string;
  ends_at: string;
  status: ReservationStatus;
  source: OccupancySource;
  source_id?: string | null;
  remark?: string;
  reason_type?: string | null;
  reject_reason?: string | null;
  comment?: string | null;
  /** V2.0 审核增强：以下字段由列表 / 详情接口补齐 */
  user_role?: Role | null;
  user_principal?: string | null;
  reason_code?: string | null;
  reason_label?: string | null;
  reject_reason_detail?: string | null;
  reviewed_by_name?: string | null;
  reviewed_at?: string | null;
  cancel_reason?: string | null;
  completed_at?: string | null;
  admin_note?: string | null;
  created_by_name?: string | null;
  on_behalf_name?: string | null;
  created_at?: string;
  updated_at?: string;
}

export interface ReservationPage extends Paginated<Reservation> {
  counts?: Record<string, number>;
}

export interface ReservationEvent {
  id: string;
  action: string;
  actor_name?: string | null;
  from_status?: string | null;
  to_status?: string | null;
  note?: string | null;
  created_at: string;
}

export interface ReservationDetail extends Reservation {
  meta?: Record<string, unknown> | null;
  events?: ReservationEvent[];
  actions?: string[];
}

export interface BatchReviewResult {
  succeeded: string[];
  failed: { id: string; message: string }[];
  total: number;
}

export interface CreateReservationRequest {
  lab_id: string;
  date: string;
  period_ids: string[];
  remark?: string;
  /** 管理员代学生/教师预约时指定归属账号 */
  on_behalf_of_user_id?: string;
  /** 管理员内部备注，只进审核时间线 */
  admin_note?: string;
  client_token: string;
}

export interface ExperimentRequest {
  id: string;
  user_id: string;
  user_name?: string;
  class_or_group?: string | null;
  grade?: string | null;
  lab_id: string;
  lab?: Pick<Lab, 'name' | 'room_code'> | null;
  title: string;
  description?: string;
  date?: string;
  period_ids?: string[];
  status: RequestStatus;
  due_at: string;
  sla_overdue: boolean;
  reservation_id?: string | null;
  reason_type?: string | null;
  reject_reason?: string | null;
  /** 结构化驳回：六档原因 + 补充说明 */
  reject_reason_code?: string | null;
  reject_reason_detail?: string | null;
  /** 教师/管理员代提交时的操作者；学生自提为 null */
  submitted_by?: string | null;
  /** V2.2：申请单选中的器材明细（可读） */
  equipment?: Array<{ name: string; hazard_labels?: string[] }>;
}

export interface CreateExperimentRequestBody {
  lab_id: string;
  /** 教师/管理员代学生提交时必填，学生自提时留空 */
  student_id?: string;
  date: string;
  period_ids: string[];
  title: string;
  description?: string;
  client_token: string;
  /** V2.2：选中的器材关联 ID（选填） */
  equipment_link_ids?: string[];
  /** 含危险标签器材时的安全知悉确认 */
  safety_ack?: boolean;
}

export interface Course {
  id: string;
  title: string;
  description?: string;
  lab_id: string;
  lab?: Lab;
  course_date: string;
  period_ids: string[];
  period_names?: string[];
  starts_at: string;
  ends_at: string;
  signup_open_at: string;
  signup_close_at: string;
  reservation_id?: string | null;
  capacity: number;
  enrolled_count: number;
  version?: number;
  status: CourseStatus;
  remaining?: number;
}

export interface CreateCourseRequest {
  title: string;
  description?: string;
  lab_id: string;
  course_date: string;
  period_ids: string[];
  signup_open_at: string;
  signup_close_at: string;
  capacity: number;
  version?: number;
}

export interface Enrollment {
  id: string;
  course_id: string;
  course?: Course;
  user_id: string;
  status: EnrollmentStatus;
}

export interface CreateShowcaseRequest {
  title: string;
  summary?: string;
  content?: string;
  body_html?: string;
  blocks?: ShowcaseBlock[];
  cover_storage_key?: string;
  visibility?: 'school_only' | 'campus_network_readonly' | 'internet_public';
  contains_minors?: boolean;
  consent_status?: 'unverified' | 'verified' | 'not_applicable';
  /**
   * V2.6.5 · 归属学生。
   *
   * 管理员 / 教师代学生记录成果时填学生的 id；不填就是平台级成果，
   * 不归属任何学生（首页成果墙那一批）。
   */
  author_id?: string;
}

export type ShowcaseBlock = {
  type: 'heading' | 'paragraph' | 'image';
  text?: string;
  src?: string;
  caption?: string;
};

export interface Showcase {
  id: string;
  title: string;
  summary?: string;
  content?: string | null;
  /** 已白名单清洗的富文本 HTML，存在时详情页优先渲染 */
  body_html?: string;
  blocks?: ShowcaseBlock[];
  cover_storage_key?: string;
  visibility: 'school_only' | 'campus_network_readonly' | 'internet_public';
  contains_minors?: boolean;
  consent_status?: 'unverified' | 'verified' | 'not_applicable';
  status?: 'pending_review' | 'published' | 'rejected' | 'unpublished';
  published_at?: string;
  created_at?: string;
  /** V2.6.4 · 公开申请状态：none 未申请 / pending 待审核 / approved 已通过 / rejected 已驳回 */
  public_request?: 'none' | 'pending' | 'approved' | 'rejected';
  /** 申请说明（待审核时）或驳回原因（已驳回时），直接展示给学生 */
  public_request_note?: string | null;
  public_request_at?: string | null;
  public_reviewed_at?: string | null;
  /** 审核视角才有的作者信息 */
  author_name?: string | null;
  author_class_id?: string | null;
  author_class_name?: string | null;
}

export interface AiProvider {
  id: string;
  name: string;
  base_url: string;
  protocol: 'openai' | 'anthropic';
  models: string[];
  key_url: string;
  note?: string;
}

export interface AiConfig {
  provider: string;
  model: string;
  base_url: string;
  enabled: boolean;
  has_api_key: boolean;
  api_key_hint: string;
  system_prompt: string;
  welcome: string;
  quick_asks: string[];
  updated_at?: string | null;
}

export interface AiStatus {
  enabled: boolean;
  /** 助手要求登录后使用；前端据此展示登录引导 */
  requires_login: boolean;
  provider: string;
  provider_name: string;
  model: string;
  welcome: string;
  quick_asks: string[];
}

export interface AiChatMessage {
  role: 'user' | 'assistant';
  content: string;
}

export interface NotificationItem {
  id: string;
  title?: string;
  body?: string;
  event?: string;
  resource_type?: string;
  resource_id?: string;
  read_at?: string | null;
  resolved_at?: string | null;
  created_at?: string;
}

export interface JobSummary {
  name?: string;
  status?: string;
  last_error?: string | null;
  finished_at?: string | null;
}

export interface ActivityCounts {
  auto_count: number;
  corrected_count: number;
  correction?: {
    from_value: number;
    to_value: number;
    reason: string;
    actor_name?: string;
    at?: string;
  } | null;
}

export interface MigrationBatch {
  id: string;
  kind: string;
  status: string;
  created_at?: string;
  rows?: MigrationRow[];
  validation?: { message?: string; row_no?: number }[];
}

export interface MigrationRow {
  row_no: number;
  payload?: Record<string, unknown>;
  error?: string | null;
}

export interface UnreadCount {
  count: number;
}

export type ApprovalStatus = 'pending' | 'approved' | 'rejected';

export interface RegisterRequest {
  role: 'student' | 'teacher';
  name: string;
  /** 教师：18 位身份证号码（不带 G 前缀） */
  principal?: string;
  /** 学生：班级，与姓名一起生成账号 */
  class_name?: string;
  grade?: string;
  password: string;
  confirm_password: string;
}

export interface RegisterResult {
  accepted: boolean;
  message: string;
  /** 命中在册名单，免审核直接开通 */
  auto_approved?: boolean;
  must_change_password?: boolean;
}

/** 状态查询 / 重新提交统一入参：学生靠班级+姓名，教师靠身份证。 */
export interface RegistrationCredentials {
  role: 'student' | 'teacher';
  name: string;
  principal?: string;
  class_name?: string;
  password: string;
}

export interface BatchResult {
  total: number;
  succeeded?: number;
  deleted?: number;
  created?: number;
  updated?: number;
  skipped?: Array<{ id?: string; class_name?: string; name?: string; reason: string }>;
}

export interface RosterItem {
  id: string;
  class_name: string;
  name: string;
  grade?: string | null;
  note?: string | null;
}

/** 后台「账号与权限」列表项 */
export interface UserAccount {
  id: string;
  principal: string;
  name: string;
  role: Role;
  status: 'active' | 'disabled';
  must_change_password?: boolean;
  created_at?: string;
  class_name?: string | null;
  /** V2.6.4 · 班级主表 id，权威归属；class_name 只是快照 */
  class_id?: string | null;
  grade?: string | null;
  phone?: string | null;
}

export type UserPermissionAction = 'set_role' | 'enable' | 'disable' | 'revoke' | 'delete';

export interface RegistrationStatus {
  status: ApprovalStatus;
  /** V2.2：后端统一给出的四态文案（待审 / 未过审 / 已通过 / 异常） */
  message?: string;
  name?: string;
  role?: 'student' | 'teacher';
  class_name?: string | null;
  grade?: string | null;
  submitted_at?: string | null;
  /** V2.2：审核通过时间 */
  reviewed_at?: string | null;
  reject_reason?: string | null;
}

export interface RegistrationItem {
  id: string;
  principal: string;
  name: string;
  role: 'student' | 'teacher';
  class_name?: string | null;
  grade?: string | null;
  /** 小程序微信登录用的核对号码，审核时可补录 */
  phone?: string | null;
  status: ApprovalStatus;
  submitted_at?: string | null;
  reviewed_at?: string | null;
  reject_reason?: string | null;
}

export interface PublicOverview {
  center: {
    name: string;
    school: string;
    department: string;
    description: string;
  };
  labs: {
    total: number;
    open_total?: number;
    items: Array<{
      id: string;
      name: string;
      room_code: string;
      campus?: string | null;
      capacity?: number | null;
      open_status?: string;
      images?: string[];
      hazards?: string[];
      hazard_labels?: string[];
    }>;
  };
  courses_upcoming: Array<{
    id: string;
    title: string;
    summary?: string | null;
    starts_at: string;
    ends_at: string;
    signup_deadline: string;
    room: string;
    lab_name: string;
    remaining: number;
    capacity: number;
  }>;
  showcases: Array<{
    id: string;
    title: string;
    summary?: string | null;
    cover_storage_key?: string | null;
    published_at: string;
  }>;
  activity_total: number;
}

export interface ApiErrorBody {
  code: number;
  message: string;
  data?: {
    fields?: string[];
    conflicting_periods?: Array<number | string>;
    reason?: string;
  };
}

/** 小程序微信绑定状态，用于「我的」页展示是否已绑定 */
export interface WxBindState {
  bound: boolean;
  phone?: string | null;
}

/* ===== 意见反馈 ===== */

export type FeedbackCategory =
  | 'lab'
  | 'reservation'
  | 'course'
  | 'account'
  | 'showcase'
  | 'other';

export type FeedbackStatus = 'pending' | 'processing' | 'resolved' | 'closed';

/** 分类 / 状态文案由后端统一返回，前端不写死中文 */
export interface FeedbackCategoryPreset {
  key: string;
  label: string;
  note: string;
}

export interface FeedbackStatusPreset {
  key: string;
  label: string;
}

export interface FeedbackAuthor {
  id: string;
  name: string;
  role: Role;
  principal?: string;
  class_or_group?: string | null;
  grade?: string | null;
}

export interface FeedbackItem {
  id: string;
  category: FeedbackCategory;
  category_label: string;
  title: string;
  content: string;
  contact?: string | null;
  status: FeedbackStatus;
  status_label: string;
  reply?: string | null;
  replied_by?: string | null;
  replied_by_name?: string | null;
  replied_at?: string | null;
  created_at: string;
  updated_at?: string;
  user: FeedbackAuthor;
}

export interface FeedbackStats {
  total: number;
  pending: number;
  processing: number;
  resolved: number;
  closed: number;
  /** 待处理 + 处理中，用于管理员侧栏角标 */
  unreplied: number;
}

export interface CreateFeedbackBody {
  category?: FeedbackCategory;
  title: string;
  content: string;
  contact?: string;
}

/** V2.6.4 · 管理员系统设置 */
export interface MaintenanceState {
  enabled: boolean;
  message?: string;
  updated_at?: string;
}

export interface RestartRequest {
  nonce: string;
  requested_at: string;
  requested_by?: string;
  requested_by_name?: string;
  /** 非空表示宿主守护脚本已执行完这次重启 */
  handled_at?: string;
}

export interface RuntimeStatus {
  node_version: string;
  platform: string;
  uptime_seconds: number;
  started_at: string;
  memory: { rss: number; heap_used: number; heap_total: number };
  disk: { total: number; free: number; usedPercent: number };
  api_version: string;
}

export interface SystemSettingsOverview {
  maintenance: MaintenanceState;
  restart: RestartRequest | null;
  runtime: RuntimeStatus;
}

/**
 * V2.6.4 · 班级主表
 *
 * class_name 在历史表里是自由文本快照，class_id 才是权威归属。
 * 前端展示班级名、提交班级 id，两件事分开，别混用。
 */
export interface ClassItem {
  id: string;
  name: string;
  grade: string;
  school_year: string;
  sort_no: number;
  /** 班主任用户 id；一个班有多个班主任时后端置空 */
  head_teacher_id?: string | null;
  student_count?: number;
  teacher_count?: number;
  created_at?: string;
  updated_at?: string;
}

/** 班级下拉选项：教师首次登录选班、后台下拉框用。 */
export interface ClassOption {
  id: string;
  name: string;
  grade: string;
  school_year: string;
  sort_no: number;
}

/** 教师任教班级的一条归属记录。 */
export interface TeacherClassItem {
  class_id: string;
  class_name: string;
  grade?: string;
  school_year?: string;
  sort_no?: number;
  /** 是否班主任 */
  is_head: boolean;
  /** 后端同时给 confirmed 与 confirmed_at 两个口径 */
  confirmed?: boolean;
  confirmed_at?: string | null;
  assigned_at?: string | null;
}

/** 某个教师的任教班级全貌。 */
export interface TeacherClassList {
  teacher_id: string;
  teacher_name: string;
  items: TeacherClassItem[];
}
