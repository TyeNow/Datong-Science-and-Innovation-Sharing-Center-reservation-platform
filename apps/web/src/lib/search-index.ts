import type { Role } from '../types/api';
import type { V2Row } from '../services/v2ext';

/**
 * 全局搜索 · 功能索引与跳转映射（V2.9.6）
 *
 * 背景：后端 /search 只检索 6 类业务数据，不含「功能/页面」本身。
 * 用户搜「候补」「推荐」「导出」时永远搜不到入口，正是这些功能藏得深的原因。
 * 本模块把三角色全部页面入口做成可检索索引（含口语别名），并统一负责
 * 「搜索结果 → 路由」的映射，供顶栏搜索与成长工作台搜索共用，避免两处漂移。
 *
 * 安全约束：本索引只登记平台既有功能，严禁包含任何签到 / 核销 / 到场核验入口。
 */

export type FeatureHit = V2Row & {
  kind: 'feature';
  id: string;
  title: string;
  excerpt: string;
  path: string;
};

type FeatureDef = {
  id: string;
  label: string;
  hint?: string;
  /** 别名关键词：口语、同义词、用户可能输入的说法 */
  keywords: string[];
  /** 路径模板，{role} 在运行时按当前角色替换 */
  path: string;
  /** 可见角色；不填表示三角色通用 */
  roles?: Role[];
};

/**
 * 功能入口索引。覆盖侧栏每一项 + 深层功能（智能推荐 / 候补 / 导出等）。
 * 深层功能刻意登记为独立条目，用户搜功能名即可直达，不再依赖在页面上「发现」。
 */
export const FEATURE_DEFS: FeatureDef[] = [
  // ---- 三角色通用 ----
  { id: 'hub', label: '成长工作台', hint: '课题 / 记录 / 报告一站式', keywords: ['成长工作台', '工作台', 'hub', '成长'], path: '/{role}/v2/hub' },
  { id: 'guide', label: '工作台教程', hint: '功能使用说明', keywords: ['教程', '指南', '帮助', 'guide'], path: '/{role}/v2/guide' },
  { id: 'settings', label: '设置', hint: '账号与偏好', keywords: ['设置', '账号', '偏好', 'setting'], path: '/{role}/settings' },
  { id: 'feedback', label: '意见反馈', hint: '提交意见与建议', keywords: ['反馈', '意见', '建议', 'feedback'], path: '/{role}/feedback' },
  { id: 'recycle-bin', label: '回收站', hint: '恢复误删内容', keywords: ['回收站', '删除', '恢复', 'recycle'], path: '/{role}/recycle-bin' },
  { id: 'floorplan', label: '占用平面图', hint: '实验室占用全景', keywords: ['平面图', '占用', '实验室占用', '楼层'], path: '/{role}/lab-floor-plan' },
  { id: 'portrait', label: '班级画像', hint: '班级群体分布', keywords: ['班级画像', '画像', '班级'], path: '/{role}/class-portrait' },

  // ---- 管理员专属 ----
  { id: 'admin-home', label: '工作台', hint: '管理总览', keywords: ['工作台', '首页', '总览'], path: '/admin/home', roles: ['admin'] },
  { id: 'admin-reservations', label: '预约审核', hint: '含候补排队管理', keywords: ['预约', '预约审核', '审核', '候补', '排队', '候补排队'], path: '/admin/reservations', roles: ['admin'] },
  { id: 'admin-requests', label: '学生申请', hint: '审批学生实验申请', keywords: ['学生申请', '申请审核', '申请'], path: '/admin/requests', roles: ['admin'] },
  { id: 'admin-registrations', label: '注册审核', hint: '审批新账号', keywords: ['注册', '注册审核', '账号审核'], path: '/admin/registrations', roles: ['admin'] },
  { id: 'admin-users', label: '账号与权限', hint: '人员与角色管理', keywords: ['账号', '权限', '人员', '用户', '角色'], path: '/admin/users', roles: ['admin'] },
  { id: 'admin-labs', label: '实验室与节次', hint: '维护实验室与节次', keywords: ['实验室', '节次', '节次管理'], path: '/admin/labs', roles: ['admin'] },
  { id: 'admin-courses', label: '开放课管理', hint: '开放课与报名', keywords: ['开放课', '课程', '报名'], path: '/admin/courses', roles: ['admin'] },
  { id: 'admin-activities', label: '活动比赛管理', hint: '发布与管理活动', keywords: ['活动', '比赛', '活动比赛'], path: '/admin/activities', roles: ['admin'] },
  { id: 'admin-showcases', label: '成果审核', hint: '全校成果管理', keywords: ['成果', '成果审核', '学生成果'], path: '/admin/showcases', roles: ['admin'] },
  { id: 'admin-showcase-del', label: '成果删除审核', keywords: ['成果删除', '删除审核'], path: '/admin/showcase-deletions', roles: ['admin'] },
  { id: 'admin-export', label: '成长档案导出', hint: '导出 Excel 成长档案', keywords: ['导出', '成长档案', 'excel', '导出excel', '档案导出', '下载'], path: '/admin/export', roles: ['admin'] },
  { id: 'admin-ai', label: 'AI 助手', hint: '智能辅助', keywords: ['ai', '智能', '助手'], path: '/admin/ai', roles: ['admin'] },
  { id: 'admin-mail', label: '邮件设置', hint: '通知邮件配置', keywords: ['邮件', '通知', 'mail'], path: '/admin/mail', roles: ['admin'] },

  // ---- 教师专属 ----
  { id: 'teacher-schedule', label: '我的课表', hint: '查看预约与课程安排', keywords: ['课表', '我的课表', '日程', '安排'], path: '/teacher/schedule', roles: ['teacher'] },
  { id: 'teacher-reservation-new', label: '新建预约', hint: '选实验室与节次预约', keywords: ['预约', '新建预约', '预约实验室', '实验室预约'], path: '/teacher/reservations/new', roles: ['teacher'] },
  { id: 'teacher-slot-recommend', label: '智能时段推荐', hint: '节次按钮上的「推荐」标记', keywords: ['智能推荐', '推荐', '时段推荐', '智能时段', '冷门时段', '推荐时段'], path: '/teacher/reservations/new', roles: ['teacher'] },
  { id: 'teacher-waitlist', label: '预约候补排队', hint: '时段被占时加入候补', keywords: ['候补', '排队', '候补排队', '预约候补', '等位', '递补'], path: '/teacher/reservations/new', roles: ['teacher'] },
  { id: 'teacher-request-new', label: '代学生申请', hint: '替学生提交实验申请', keywords: ['代申请', '代学生申请', '申请'], path: '/teacher/requests/new', roles: ['teacher'] },
  { id: 'teacher-classes', label: '我教的班', hint: '确认任教班级', keywords: ['我教的班', '班级', '任教'], path: '/teacher/my-classes', roles: ['teacher'] },
  { id: 'teacher-activity', label: '活动通知', hint: '教研活动材料', keywords: ['活动通知', '教研', '通知'], path: '/teacher/activity', roles: ['teacher'] },
  { id: 'teacher-activities', label: '活动与比赛', hint: '面向教师的活动', keywords: ['活动', '比赛', '活动比赛'], path: '/teacher/activities', roles: ['teacher'] },
  { id: 'teacher-showcases', label: '成果', hint: '记成果 / 审公开申请', keywords: ['成果', '学生成果'], path: '/teacher/showcases', roles: ['teacher'] },
  { id: 'teacher-showcase-del', label: '成果删除审核', keywords: ['成果删除', '删除审核'], path: '/teacher/showcase-deletions', roles: ['teacher'] },
  { id: 'teacher-export', label: '成长档案导出', hint: '工作台数据治理中导出', keywords: ['导出', '成长档案', 'excel', '导出excel', '档案导出'], path: '/teacher/v2/hub?tab=governance', roles: ['teacher'] },

  // ---- 学生专属 ----
  { id: 'student-home', label: '首页', keywords: ['首页', '主页'], path: '/student/home', roles: ['student'] },
  { id: 'student-request', label: '申请', hint: '提交实验申请', keywords: ['申请', '预约'], path: '/student/requests/new', roles: ['student'] },
  { id: 'student-courses', label: '开放课报名', keywords: ['开放课', '课程', '报名'], path: '/student/courses', roles: ['student'] },
  { id: 'student-activities', label: '活动与比赛', keywords: ['活动', '比赛', '活动比赛'], path: '/student/activities', roles: ['student'] },
  { id: 'student-showcases', label: '成果', keywords: ['成果'], path: '/student/showcases', roles: ['student'] },
  { id: 'student-my-showcases', label: '我的成果', hint: '申请公开 / 查看审核', keywords: ['我的成果', '成果', '公开'], path: '/student/my-showcases', roles: ['student'] },

  // ---- 成长工作台面板（直达 tab）----
  { id: 'tab-projects', label: '课题档案', hint: '工作台 · 课题', keywords: ['课题', '课题档案', '档案'], path: '/{role}/v2/hub?tab=projects' },
  { id: 'tab-quick', label: '随手记', hint: '工作台 · 碎片灵感', keywords: ['随手记', '灵感', '记录'], path: '/{role}/v2/hub?tab=quick' },
  { id: 'tab-cobuild', label: '班级共建', hint: '工作台 · 共享内容', keywords: ['共建', '班级共建', '共享'], path: '/{role}/v2/hub?tab=cobuild' },
  { id: 'tab-report', label: '成长报告', hint: '工作台 · 报告与档案', keywords: ['成长报告', '报告', '成长档案'], path: '/{role}/v2/hub?tab=report' },
  { id: 'tab-timeline', label: '成长时间线', keywords: ['时间线', '成长', '历程'], path: '/{role}/v2/hub?tab=timeline' },
  { id: 'tab-governance', label: '数据治理', hint: '工作台 · 导出与治理', keywords: ['数据治理', '治理', '导出'], path: '/{role}/v2/hub?tab=governance', roles: ['admin', 'teacher'] },
  { id: 'tab-funnel', label: '转化漏斗', keywords: ['漏斗', '转化', '转化漏斗'], path: '/{role}/v2/hub?tab=funnel', roles: ['admin', 'teacher'] },
  { id: 'tab-data', label: '量表统计', keywords: ['量表', '统计', '量表统计'], path: '/{role}/v2/hub?tab=data', roles: ['admin', 'teacher'] },
];

function resolvePath(template: string, role: Role): string {
  return template.replace(/\{role\}/g, role);
}

function norm(s: string): string {
  return s.trim().toLowerCase().replace(/\s+/g, '');
}

/**
 * 按关键词检索功能入口。匹配 label 或任一别名；完全相等优先，其次前缀，再包含。
 */
export function searchFeatures(keyword: string, role: Role, limit = 8): FeatureHit[] {
  const kw = norm(keyword);
  if (!kw) return [];
  const scored: { def: FeatureDef; score: number }[] = [];
  for (const def of FEATURE_DEFS) {
    if (def.roles && !def.roles.includes(role)) continue;
    const label = norm(def.label);
    let score = 0;
    if (label === kw) score = 100;
    else if (label.startsWith(kw)) score = 80;
    else if (label.includes(kw)) score = 60;
    else {
      for (const k of def.keywords) {
        const nk = norm(k);
        if (nk === kw) { score = Math.max(score, 50); break; }
        if (nk.startsWith(kw)) { score = Math.max(score, 40); break; }
        if (nk.includes(kw)) { score = Math.max(score, 20); break; }
      }
    }
    if (score > 0) scored.push({ def, score });
  }
  scored.sort((a, b) => b.score - a.score || a.def.label.localeCompare(b.def.label));
  return scored.slice(0, limit).map(({ def }) => ({
    kind: 'feature' as const,
    id: `feature:${def.id}`,
    title: def.label,
    excerpt: def.hint ?? '功能入口',
    path: resolvePath(def.path, role),
  }));
}

/**
 * 搜索结果 → 路由。功能条目直接取 path；业务数据按 kind + id 映射到既有页面。
 * 无对应落地页时返回 null，调用方应跳过该条（不渲染成可点）。
 */
export function resultPath(row: V2Row, role: Role): string | null {
  const kind = String(row.kind ?? '');
  if (kind === 'feature') {
    const p = row.path;
    return typeof p === 'string' && p ? p : null;
  }
  const id = row.id == null ? '' : String(row.id);
  if (!id) return null;
  const base = `/${role}`;
  switch (kind) {
    case 'project':
      return `${base}/v2/projects/${encodeURIComponent(id)}`;
    case 'quick':
      return `${base}/v2/hub?tab=quick`;
    case 'cobuild':
      return `${base}/v2/hub?tab=cobuild`;
    case 'showcase':
      return `/showcase/${encodeURIComponent(id)}`;
    case 'activity':
      return role === 'admin' ? `${base}/activities` : `${base}/activities/${encodeURIComponent(id)}`;
    case 'user':
      if (role === 'admin') return `${base}/users`;
      if (role === 'teacher') return `${base}/my-classes`;
      return null;
    default:
      return null;
  }
}

/** 供测试与审计：确认索引未混入签到/核销类功能。 */
export function hasForbiddenFeature(): boolean {
  const banned = ['签到', '核销', '到场', '打卡', 'checkin', 'check-in'];
  return FEATURE_DEFS.some((d) =>
    banned.some((b) => norm(d.label).includes(norm(b)) || d.keywords.some((k) => norm(k).includes(norm(b)))),
  );
}
