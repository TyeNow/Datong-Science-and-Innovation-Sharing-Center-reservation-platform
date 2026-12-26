/**
 * V2.4 · 失败原因分类器（灵感 4 · 失败与试错档案）
 *
 * 现在成长档案里只有「做成了什么」，没有「没做成什么」。
 * 失败实验往往比成功实验更有价值，但它一直只是一段自由文本，
 * 教师看到一堆文字时很难回答三个问题：
 *   1. 学生最常在哪一步卡住？
 *   2. 哪些失败原因是可以靠提前准备避免的？
 *   3. 同一个失败原因在本班是普遍现象还是个别现象？
 *
 * 这里用「关键词命中」做一个轻量分类器：
 *   - 只做粗分类，不打分、不排名、不下结论；
 *   - 命中不了就归「其他/未说明」，绝不硬猜；
 *   - 关键词表可以由教研组在后台维护（见 failureTaxonomy 的说明）。
 *
 * 刻意不做的事：不做自然语言理解、不做因果推断、不判断学生能力。
 */

/** 分类键（与前端展示一一对应）。 */
export const FAILURE_CATEGORIES = [
  "operation", // 操作手法
  "reagent", // 试剂耗材
  "equipment", // 器材设备
  "timing", // 时间控制
  "variable", // 变量控制
  "measurement", // 数据测量
  "safety", // 安全规范
  "design", // 方案设计
  "other", // 其他 / 未说明
] as const;

export type FailureCategory = (typeof FAILURE_CATEGORIES)[number];

export const FAILURE_CATEGORY_LABELS: Record<FailureCategory, string> = {
  operation: "操作手法",
  reagent: "试剂耗材",
  equipment: "器材设备",
  timing: "时间控制",
  variable: "变量控制",
  measurement: "数据测量",
  safety: "安全规范",
  design: "方案设计",
  other: "其他 / 未说明",
};

export const FAILURE_CATEGORY_HINTS: Record<FailureCategory, string> = {
  operation: "加液顺序、转移、洗涤、摇匀等动作本身出的问题",
  reagent: "试剂浓度、配比、变质、不足或污染",
  equipment: "器材本身故障、损坏、规格不合适",
  timing: "等待、冷却、保温、反应时长控制不当",
  variable: "自变量以外的因素没控住，几次结果不一致",
  measurement: "读数、记录、单位换算、误差处理",
  safety: "防护、步骤规范、通风、烫伤与溅洒",
  design: "方案本身不可行、假设方向错、路线要换",
  other: "文字里没有可识别的原因线索",
};

/** 关键词表：命中即归类，按数组顺序优先级从高到低。 */
const KEYWORDS: Record<Exclude<FailureCategory, "other">, string[]> = {
  safety: [
    "安全", "防护", "护目镜", "口罩", "手套", "未戴", "没戴", "烫", "灼", "溅", "起火",
    "冒烟", "通风", "违规", "危险", "泄漏", "洒到", "灼伤",
  ],
  measurement: [
    "读数", "误差", "记录错", "记错", "抄错", "看错", "单位", "精度", "刻度", "量错",
    "算错", "数据错", "数据异常", "测得", "测错", "仪器漂移",
  ],
  timing: [
    "超时", "时间", "等待", "太久", "太短", "冷却", "保温", "延时", "反应时间",
    "来不及", "过期时间", "停久",
  ],
  variable: [
    "变量", "条件不一致", "没有控住", "没控住", "其他因素", "不一致", "环境",
    "温度不同", "浓度不同", "干扰", "混杂", "一次一个样",
  ],
  equipment: [
    "器材", "仪器", "设备", "天平", "烧杯", "漏斗", "温度计", "故障", "坏了", "损坏",
    "漏水", "卡住", "打不开", "不灵", "缺件", "规格", "量筒",
  ],
  reagent: [
    "试剂", "药品", "浓度", "配比", "失效", "变质", "过期", "污染", "不够用", "余量",
    "取错", "标签",
  ],
  operation: [
    "操作", "手法", "步骤错", "忘了", "忘记", "误操作", "撒了", "洒了", "溢出", "溢出",
    "贴壁", "摇匀", "洗涤", "转移", "加液", "滴加", "顺序", "没洗", "倒掉", "打翻",
  ],
  design: [
    "方案", "设计", "思路", "假设错", "假设不成立", "原理", "路线", "不可行", "方向错",
    "想错", "重来", "推翻",
  ],
};

/**
 * 对一段失败文本做分类。
 * @param text 失败原因自由文本
 * @returns 分类键、命中的关键词、是否成功归因
 */
export function classifyFailure(text: string): {
  category: FailureCategory;
  label: string;
  matched: string | null;
  attributed: boolean;
} {
  const raw = String(text ?? "").trim();
  if (!raw) {
    return {
      category: "other",
      label: FAILURE_CATEGORY_LABELS.other,
      matched: null,
      attributed: false,
    };
  }
  const hay = raw.toLowerCase();
  // 按优先级顺序找第一个命中的分类；safety 优先，避免把烫伤归成操作问题。
  const order: Array<Exclude<FailureCategory, "other">> = [
    "safety",
    "measurement",
    "timing",
    "variable",
    "equipment",
    "reagent",
    "design",
    "operation",
  ];
  for (const cat of order) {
    for (const kw of KEYWORDS[cat]) {
      if (hay.includes(kw.toLowerCase())) {
        return {
          category: cat,
          label: FAILURE_CATEGORY_LABELS[cat],
          matched: kw,
          attributed: true,
        };
      }
    }
  }
  return {
    category: "other",
    label: FAILURE_CATEGORY_LABELS.other,
    matched: null,
    attributed: false,
  };
}
