/**
 * V2.2 · 成长工作台教程文案（G 组）
 *
 * G2 三套角色文案、G6 文案由助手直接生成、G3 基础/进阶两视图。
 * 这里只放纯数据，组件与页面各自取用，避免教程内容和交互代码搅在一起。
 */
export type GuideRole = 'student' | 'teacher' | 'admin';

export interface PanelGuide {
  tab: string;
  title: string;
  /** 这个面板是干什么的，一句话说清 */
  what: string;
  /** 第一次进来按什么顺序点 */
  how: string[];
  /** 最容易踩的坑 */
  tip: string;
  /** 属于基础视图还是进阶视图 */
  level: 'basic' | 'advanced';
}

export const PANEL_GUIDES: Record<string, PanelGuide> = {
  overview: {
    tab: 'overview', title: '总览', level: 'basic',
    what: '一屏看清你当前有多少实验会话、课题、随手记和待办，是所有面板的入口。',
    how: ['先看四个数字卡片，确认数据已经进来', '点卡片下方的快捷入口跳到对应面板', '不知道下一步做什么时，回到这里看「建议下一步」'],
    tip: '总览的数字是实时统计，不是快照；刚提交的记录刷新一下就会出现。',
  },
  session: {
    tab: 'session', title: '实验会话', level: 'basic',
    what: '预约通过后系统自动开一张「实验卡」：现场扫码签到 → 补过程证据 → 结束归档进课题档案。',
    how: ['到场后向现场老师要签到码，点「签到」并填入', '在详情里挂随手记、实验方案或现场照片', '实验结束后点「结束会话并归档」'],
    tip: '签到码由现场老师提供，不能自己猜；没网时可以先本地暂存，恢复网络后会自动补传。',
  },
  projects: {
    tab: 'projects', title: '课题档案', level: 'basic',
    what: '一个课题从研究问题、方案、过程记录到结论的完整档案，实验会话归档后会自动写进来。',
    how: ['先建课题，填清楚研究问题', '把实验会话、随手记挂到课题上', '结题时补齐结论与反思'],
    tip: '失败实验也请写清「为什么失败」，这是成长档案里最有价值的部分。',
  },
  quick: {
    tab: 'quick', title: '随手记', level: 'advanced',
    what: '现场随手记一条观察、一个数据、一张照片，先记下来，之后再整理进课题。',
    how: ['随手记尽量当天写，别攒到周末', '写完挂到对应课题或会话', '整理时按时间线回看'],
    tip: '随手记不是正式报告，允许不完整；它的价值是留住现场细节。',
  },
  timeline: {
    tab: 'timeline', title: '成长时间线', level: 'basic',
    what: '把你所有预约、会话、课题、随手记、报告按时间排成一条线，看到自己一学期走过哪些步骤。',
    how: ['选学年，看整条时间线', '点节点跳回原始记录', '学期末用「学期快照」留一份归档'],
    tip: '时间线只做纵向回顾，不给学生排名，也不做横向比较。',
  },
  report: {
    tab: 'report', title: '成长报告', level: 'basic',
    what: '把课题、会话、评价汇编成一份可分享的成长报告，支持生成分享链接给家长看。',
    how: ['选学生与学年', '勾选要纳入报告的章节', '生成后用分享链接发送'],
    tip: '分享链接是只读的，不含账号密码；不需要对方注册。',
  },
  cobuild: {
    tab: 'cobuild', title: '班级共建', level: 'advanced',
    what: '同班同学围绕一个主题共同发帖、补充资料，成熟后可以一键推进成正式课题。',
    how: ['在共建区发帖提出想法', '同学补充过程与资料', '内容成熟后点「推进为课题」'],
    tip: '共建帖推进成课题后不会丢失原讨论，会作为课题的第一批材料保留。',
  },
  funnel: {
    tab: 'funnel', title: '转化漏斗', level: 'advanced',
    what: '看全校从「提交预约」到「产出报告」六个环节各走了多少人，找出最卡的一环。',
    how: ['先看六个环节的流失数', '打开「待办队列」看具体卡住的记录', '按环节筛选并跳到对应业务页处理'],
    tip: '漏斗按「是否走过这一环」的存量口径统计，不是当前状态；预约过期不会让漏斗凭空掉一块。',
  },
  data: {
    tab: 'data', title: '量表统计', level: 'advanced',
    what: '按量规维度汇总评价结果，看班级整体与单项能力分布。',
    how: ['选学年与量规', '看各维度分布', '结合漏斗判断是不是评价环节没跟上'],
    tip: '量规要先在「教师教研」里配好，没配量规时这里会是空的。',
  },
  stage: {
    tab: 'stage', title: '课题流程', level: 'advanced',
    what: '把课题拆成选题、方案、实施、结题几个阶段，逐阶段审核推进。',
    how: ['给课题初始化阶段模板', '学生提交阶段材料', '教师逐阶段审核'],
    tip: '阶段是管理视图，不会阻止学生继续记录；没通过也能补材料重提。',
  },
  teaching: {
    tab: 'teaching', title: '教师教研', level: 'advanced',
    what: '维护量规库、评语库，写评价时可以一键套用，也支持 AI 评语（可降级关闭）。',
    how: ['先建量规维度', '再积累常用评语', '评价时直接选用'],
    tip: 'AI 评语依赖后台配置，没配时功能自动隐藏，不影响手工评价。',
  },
  family: {
    tab: 'family', title: '家校简报', level: 'advanced',
    what: '把阶段成果汇成简报，生成只读链接发给家长。',
    how: ['选学生与时间段', '勾选要展示的内容', '生成链接并发送'],
    tip: '简报链接只读且可随时停用，含未成年人内容需先完成授权核验。',
  },
  lab: {
    tab: 'lab', title: '实验室看板', level: 'advanced',
    what: '看今日各实验室占用、热力图、耗材领用，以及「哪个器材用得最多」。',
    how: ['先看今日占用与异常', '点器材排行查看借用明细', '按日期范围回看历史'],
    tip: '器材的维护入口在「后台 → 实验室与节次 → 编辑 → 器材」，这里是只读看板。',
  },
  failure: {
    tab: 'failure', title: '失败档案', level: 'advanced',
    what: '把「没做成什么」也记下来：这次哪里失败、为什么失败、下一版改什么，系统自动归类失败原因。',
    how: ['点右上角「记一次失败」，选课题', '写清没做成什么，尽量补上原因与改进', '到「迭代过程」看自己试了几次才成功'],
    tip: '写失败不扣分、不进评优材料；它会出现在你的成长报告里，是最有说服力的证据。',
  },
  consent: {
    tab: 'consent', title: '授权核验', level: 'advanced',
    what: '把「授权」从成果上的一个手填字段，变成可签署、可核验、可到期、可撤回的一份记录；撤回时自动收回已公开内容。',
    how: ['先「登记授权」生成家长一次性链接并发给家长', '家长凭链接签署后，授权进入「批量核验队列」', '到「授权台账」查看有效期与状态，必要时代为撤回'],
    tip: '家长没有账号，凭链接签署或撤回；撤回只收回公开范围，不删成果正文。',
  },
  lifecycle: {
    tab: 'lifecycle', title: '课题全周期', level: 'advanced',
    what: '把「立项」从一个按钮变成一条有材料、有责任人、有证据的流水线：申报书 → 评审立项 → 跨班组队 → 导师 → 实验 → 结题答辩包。',
    how: ['学生选模板写申报书，提交后教师评审', '评审通过自动建课题并铺好流程节点', '需要几个人合作就先组队，教师批准后成员写进课题', '结题时一键生成答辩包（内容快照）'],
    tip: '模板给的是「该想清楚什么」的提示，不是范文；导师必须本人同意；跨班必须教师审批。',
  },
  governance: {
    tab: 'governance', title: '数据治理', level: 'advanced',
    what: '审计可视化、学年归档、一键导出，供管理员做数据核查。',
    how: ['先看审计时间线', '学年结束做归档', '需要上报时导出'],
    tip: '归档不会删除数据，只把历史学年标记为只读，避免误改。',
  },
};

/**
 * 基础视图：人人可用、第一次进来就该看到的面板（V2.4.35 收敛到 5 个核心）。
 *
 * 之前这里手写 9 个 tab，教程页却按 PANEL_GUIDES[].level 过滤出 7 个 basic，
 * 两处口径不一致（工作台显示 9 个、教程说 6 个），而且只比全量少 1 个，
 * 「基础 / 进阶」几乎没起到简化作用。
 *
 * 现在改成从 PANEL_GUIDES 派生，单一来源：只把「预约 → 会话 → 课题 →
 * 时间线 → 报告」这条主线标 basic，其余一律 advanced。进阶视图仍显示全部
 * 面板，V2HubPage 遇到非基础 tab 会自动切进阶，不丢任何功能与旧链接。
 *
 * V2.4.30：占用平面图已拆成侧边栏独立页面，不再占工作台页签。
 */
export const BASIC_TABS: string[] = Object.values(PANEL_GUIDES)
  .filter((p) => p.level === 'basic')
  .map((p) => p.tab);

/**
 * 工作台页签分组（V2.4.35 从 V2HubPage 上移到纯数据模块）。
 * 之前这三个数组写在组件里，教程页想显示「进阶视图面板数」只能靠
 * BASIC_TABS.length + 1 这种碰巧相等的硬编码，基础视图一收敛就立刻算错。
 * 现在分组、基础视图、教程文案都从这里取，单一来源。
 */
export const RECORD_TABS = [
  'overview', 'session', 'projects', 'quick', 'cobuild',
  'timeline', 'report', 'failure', 'lifecycle', 'family',
];
export const SUPPORT_TABS = [
  'funnel', 'data', 'stage', 'teaching', 'lab', 'governance', 'consent',
];
export const ALL_TABS = [...RECORD_TABS, ...SUPPORT_TABS];

export interface RoleGuide {
  eyebrow: string;
  intro: string;
  firstSteps: { title: string; desc: string }[];
  faq: { q: string; a: string }[];
  scope: string;
}

export const ROLE_GUIDES: Record<GuideRole, RoleGuide> = {
  student: {
    eyebrow: '学生版 · 成长工作台',
    intro: '你只需要记住一条线：预约通过 → 现场签到 → 记录过程 → 结束归档 → 生成成长报告。所有面板都在为这条线服务。',
    scope: '学生可以看到自己的记录线（总览、实验会话、课题档案、随手记、成长时间线、成长报告）与班级共建；量表统计、教师教研、实验室看板等教师侧面板不向学生开放。',
    firstSteps: [
      { title: '① 先看总览', desc: '确认有没有自动开好的实验会话，数字卡片会告诉你现在待签到几条。' },
      { title: '② 到场签到', desc: '进实验室后向老师要签到码，在「实验会话」里点签到。没网可以先暂存，联网后自动补传。' },
      { title: '③ 边做边记', desc: '观察、数据、照片先写进「随手记」，别等做完再回忆。' },
      { title: '④ 结束归档', desc: '实验结束在会话详情里写结论并归档，内容会自动进课题档案。' },
      { title: '⑤ 汇成报告', desc: '学期末到「成长报告」勾选章节，生成只读分享链接给家长。' },
    ],
    faq: [
      { q: '预约通过了但这里没有实验会话？', a: '系统会在预约批准时自动开卡。刷新一次；若仍没有，找管理员在预约详情里点「补开会话」。' },
      { q: '签到码不对怎么办？', a: '签到码由现场老师提供，每次会话不同，请直接向老师确认，不要反复试。' },
      { q: '现场没网能签到吗？', a: '可以。勾选「弱网现场模式」后签到与现场记录会先存在本机，恢复网络后自动补传，页面会显示待补传条数。' },
      { q: '成果删除怎么操作？', a: '学生端成果可以直接发布；删除需要提交申请，老师、实验员或管理员审核通过后才生效。' },
    ],
  },
  teacher: {
    eyebrow: '教师版 · 成长工作台',
    intro: '教师侧的重点不是「记」，而是「带」：用阶段与量规推进课题，用看板发现卡点，用待办队列把掉队的记录捞回来。',
    scope: '教师可使用全部记录线面板，以及转化漏斗、量表统计、课题流程、教师教研、家校简报、实验室看板；账号、假期、回收站等主数据仅管理员可改。',
    firstSteps: [
      { title: '① 配好量规与评语', desc: '在「教师教研」先建量规维度和常用评语，后面评价会快很多。' },
      { title: '② 看漏斗找卡点', desc: '打开「转化漏斗 · 待办队列」，按环节筛出卡住的记录，直接跳到对应业务页。' },
      { title: '③ 推进课题阶段', desc: '在「课题流程」给课题初始化阶段，逐阶段审核学生材料。' },
      { title: '④ 现场核验与证据', desc: '签到时可补文字备注与现场照片；器材使用率看板能看出哪间实验室哪件器材最常用。' },
      { title: '⑤ 发家校简报', desc: '阶段成果汇成简报，生成只读链接发给家长。' },
    ],
    faq: [
      { q: '漏斗数字和预约列表对不上？', a: '漏斗按「是否走过这一环」的存量口径算，预约过期、取消都不会抹掉曾经通过的事实，所以会比当前状态列表大。' },
      { q: '待办队列里的记录能直接改吗？', a: '队列只做定位与跳转，点「前往处理」会打开对应的业务页面，在业务页完成审核或补录。' },
      { q: '器材在哪里维护？', a: '后台「实验室与节次 → 编辑 → 器材」页签，支持 Excel 批量新增/修改/删除；工作台这里只读。' },
      { q: '成果删除申请谁审？', a: '老师、实验员、管理员任一都可以审，通过后成果进回收站，可恢复。' },
    ],
  },
  admin: {
    eyebrow: '管理员版 · 成长工作台',
    intro: '管理员要同时顾两头：保证链路通电（预约 → 会话 → 档案 → 报告），以及保证数据可信（审计、归档、导出、回收站）。',
    scope: '管理员可见全部 14 个面板，并独有账号、假期、回收站、数据治理等管理能力。',
    firstSteps: [
      { title: '① 先确认链路通电', desc: '用「转化漏斗」看六环是否都有数据；某环为 0 通常说明上游自动开卡或审核没接通。' },
      { title: '② 每天清一次待办', desc: '「漏斗待办队列」按环节筛选，把超过时限的记录派给对应老师处理。' },
      { title: '③ 维护主数据', desc: '实验室（含指导老师与器材）、节次、假期、账号都在后台设置；器材支持 Excel 批量。' },
      { title: '④ 管住删除', desc: '所有删除走统一软删 + 回收站，删除前快照与审计日志都在；成果删除需先审申请。' },
      { title: '⑤ 学年归档与导出', desc: '学年结束在「数据治理」做归档（只读不删），需要上报时一键导出。' },
    ],
    faq: [
      { q: '删错了怎么办？', a: '后台「回收站」里按模块筛选，点恢复即可；恢复会还原删除前的整行快照。' },
      { q: '已审核通过的预约能删吗？', a: '不能。需要先撤销审核再删，这是为了防止把已完成的实验记录抹掉。' },
      { q: '器材使用率怎么算的？', a: '按申请单里的器材明细快照统计，器材软删后历史使用率仍保留；默认近 7 天 Top5，可切 30/90 天与自定义日期。' },
      { q: 'SMTP 没配或发信失败会怎样？', a: '静默降级，不阻断业务；失败会在管理员站内信里留一条报告，投递记录留在库里。' },
    ],
  },
};

const PREFIX = 'datong.v22.guide';

export function guideStorageKey(role: GuideRole, userId: string) {
  return `${PREFIX}.seen.${role}.${userId || 'anon'}`;
}
export function viewStorageKey(role: GuideRole, userId: string) {
  return `${PREFIX}.view.${role}.${userId || 'anon'}`;
}
export function helpStorageKey(role: GuideRole, userId: string) {
  return `${PREFIX}.help.${role}.${userId || 'anon'}`;
}

function read(key: string, fallback: string) {
  try {
    return localStorage.getItem(key) ?? fallback;
  } catch {
    return fallback;
  }
}
function write(key: string, value: string) {
  try {
    localStorage.setItem(key, value);
  } catch {
    /* 隐私模式下 localStorage 不可写，教程退化为每次都提示，不影响功能 */
  }
}

export function hasSeenGuide(role: GuideRole, userId: string) {
  return read(guideStorageKey(role, userId), '') === '1';
}
export function markGuideSeen(role: GuideRole, userId: string) {
  write(guideStorageKey(role, userId), '1');
}
export function resetGuideSeen(role: GuideRole, userId: string) {
  write(guideStorageKey(role, userId), '');
}
export function getViewMode(role: GuideRole, userId: string): 'basic' | 'advanced' {
  return read(viewStorageKey(role, userId), 'basic') === 'advanced' ? 'advanced' : 'basic';
}
export function setViewMode(role: GuideRole, userId: string, mode: 'basic' | 'advanced') {
  write(viewStorageKey(role, userId), mode);
}
export function isHelpHidden(role: GuideRole, userId: string) {
  return read(helpStorageKey(role, userId), '') === '1';
}
export function setHelpHidden(role: GuideRole, userId: string, hidden: boolean) {
  write(helpStorageKey(role, userId), hidden ? '1' : '');
}

/**
 * 后台可编辑文案的合并逻辑（G 组 N1）。
 * 规则：后台已发布的条目覆盖内置文案；某个字段为空则继续用内置值，
 * 保证「只改了标题没改步骤」这种半截编辑也不会把内容清空。
 */
export function mergePanelGuides(
  remote: { key: string; content: Record<string, unknown> }[],
): Record<string, PanelGuide> {
  const out: Record<string, PanelGuide> = { ...PANEL_GUIDES };
  for (const item of remote) {
    const base = out[item.key];
    if (!base) continue;
    const c = item.content ?? {};
    out[item.key] = {
      ...base,
      what: typeof c.what === 'string' && c.what.trim() ? c.what : base.what,
      how: Array.isArray(c.how) && c.how.length ? c.how.map((x) => String(x)) : base.how,
      tip: typeof c.tip === 'string' && c.tip.trim() ? c.tip : base.tip,
    };
  }
  return out;
}

export function mergeRoleGuides(
  remote: { key: string; content: Record<string, unknown> }[],
): Record<GuideRole, RoleGuide> {
  const out: Record<GuideRole, RoleGuide> = { ...ROLE_GUIDES };
  for (const item of remote) {
    const key = item.key as GuideRole;
    const base = out[key];
    if (!base) continue;
    const c = item.content ?? {};
    const firstSteps = Array.isArray(c.firstSteps)
      ? (c.firstSteps as unknown[])
          .filter((x): x is { title: string; desc: string } =>
            Boolean(x) && typeof x === 'object' && typeof (x as { title?: unknown }).title === 'string')
          .map((x) => ({ title: String(x.title), desc: String(x.desc ?? '') }))
      : base.firstSteps;
    const faq = Array.isArray(c.faq)
      ? (c.faq as unknown[])
          .filter((x): x is { q: string; a: string } =>
            Boolean(x) && typeof x === 'object' && typeof (x as { q?: unknown }).q === 'string')
          .map((x) => ({ q: String(x.q), a: String(x.a ?? '') }))
      : base.faq;
    out[key] = {
      ...base,
      intro: typeof c.intro === 'string' && c.intro.trim() ? c.intro : base.intro,
      scope: typeof c.scope === 'string' && c.scope.trim() ? c.scope : base.scope,
      firstSteps: firstSteps.length ? firstSteps : base.firstSteps,
      faq: faq.length ? faq : base.faq,
    };
  }
  return out;
}
