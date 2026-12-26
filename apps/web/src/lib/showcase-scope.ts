/**
 * 成果模块 · 按角色可见范围与入口层级（纯逻辑，可单测）。
 *
 * 业务规则（与后端 ShowcasesService.detailForActor 同一口径）：
 *  - 学生 → 只看本人成果（author_id = 自己）；
 *  - 教师 → 只看其负责学生（teacher_classes 班级下的学生）的成果；
 *  - 管理员 → 全部；
 *  - 未授权用户 → 不能看他人成果。
 *
 * 前端这三档只是「页面入口与展示层级」的收敛：真正挡越权的是后端接口，
 * 前端拿到 404 时按「无权限 / 不可见」展示，不泄露条目是否存在。
 */

export type ShowcaseRole = 'student' | 'teacher' | 'admin' | string;

/** 成果模块里当前角色能看什么（用于页面标题、说明与入口层级）。 */
export function showcaseScopeLabel(role: ShowcaseRole): string {
  if (role === 'admin') return '全校成果（含未公开）';
  if (role === 'teacher') return '我负责学生的成果';
  if (role === 'student') return '我的成果';
  return '公开成果';
}

/** 页面一句话说明：告诉用户这一页的数据范围。 */
export function showcaseScopeHint(role: ShowcaseRole): string {
  if (role === 'admin') {
    return '管理员可见全校成果：含草稿 / 待审 / 未公开，可审核公开申请与上下架。';
  }
  if (role === 'teacher') {
    return '只显示你所带班级学生的成果；未带班、或不归属学生的平台成果不会出现在这里。';
  }
  if (role === 'student') {
    return '只显示你名下的成果；他人成果不可见。想公开请在你自己的成果里申请。';
  }
  return '仅显示对外公开的成果。';
}

/**
 * 当前角色在成果模块里的「主入口」：
 * 学生先看「我的成果」（含未公开的自己的全部），再看公开成果墙；
 * 教师 / 管理员直接看学生成果列表（可筛选、可审核）。
 */
export function showcasePrimaryEntry(role: ShowcaseRole): 'my-showcases' | 'staff-list' | 'public-wall' {
  if (role === 'student') return 'my-showcases';
  if (role === 'teacher' || role === 'admin') return 'staff-list';
  return 'public-wall';
}

/**
 * 详情页的「返回」落点：各角色回自己的成果入口，不再统一回首页。
 * 这样从列表点进详情、再返回，浏览路径是闭环的。
 */
export function showcaseDetailBackPath(role: ShowcaseRole): string {
  if (role === 'student') return '/student/my-showcases';
  if (role === 'teacher') return '/teacher/showcases';
  if (role === 'admin') return '/admin/showcases';
  return '/';
}

/**
 * 详情接口 404 时的文案：统一说「不存在或无权查看」，不透露条目是否真的存在。
 */
export function showcaseNotFoundText(role: ShowcaseRole): string {
  if (role === 'student') return '这条成果不存在，或不属于你，无法查看。';
  if (role === 'teacher') return '这条成果不存在，或不属于你负责的学生，无法查看。';
  return '这条成果不存在，或你无权查看。';
}

/** 成果可见性档位的中文说法（列表与详情共用）。 */
export function visibilityText(v?: string | null): string {
  if (v === 'school_only') return '校内可见';
  if (v === 'campus_network_readonly') return '校园网只读';
  if (v === 'internet_public') return '互联网公开';
  return v || '—';
}

/** 成果状态中文说法（学生视角 / 后台共用一套）。 */
export function showcaseStatusText(v?: string | null): string {
  if (v === 'published') return '已发布';
  if (v === 'pending_review') return '待审核';
  if (v === 'draft') return '草稿';
  if (v === 'rejected') return '已驳回';
  if (v === 'unpublished') return '已下架';
  return v || '—';
}
