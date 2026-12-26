/** 反馈分类与状态文案由后端统一维护，前端只按 key 渲染，避免各处写死中文。 */
export type FeedbackCategoryKey =
  | "lab"
  | "reservation"
  | "course"
  | "account"
  | "showcase"
  | "other";

export type FeedbackStatusKey = "pending" | "processing" | "resolved" | "closed";

export const FEEDBACK_CATEGORY_KEYS: string[] = [
  "lab",
  "reservation",
  "course",
  "account",
  "showcase",
  "other",
];

export const FEEDBACK_STATUS_KEYS: string[] = ["pending", "processing", "resolved", "closed"];

export const FEEDBACK_CATEGORIES: Array<{ key: string; label: string; note: string }> = [
  { key: "lab", label: "实验室与设备", note: "房间开放状态、仪器损坏、耗材补充、安全隐患" },
  { key: "reservation", label: "预约与审核", note: "节次冲突、审核结果、代预约、取消与改期" },
  { key: "course", label: "开放实验课", note: "课程报名、名额、时间地点与签到" },
  { key: "account", label: "账号与登录", note: "注册审核、密码、班级信息、权限" },
  { key: "showcase", label: "成果展示", note: "文章纠错、图片补充、投稿与授权" },
  { key: "other", label: "其他建议", note: "功能建议、使用体验、其他问题" },
];

export const FEEDBACK_STATUSES: Array<{ key: string; label: string }> = [
  { key: "pending", label: "待处理" },
  { key: "processing", label: "处理中" },
  { key: "resolved", label: "已回复" },
  { key: "closed", label: "已关闭" },
];

export function feedbackCategoryLabel(key: string): string {
  return FEEDBACK_CATEGORIES.find((item) => item.key === key)?.label ?? key;
}

export function feedbackStatusLabel(key: string): string {
  return FEEDBACK_STATUSES.find((item) => item.key === key)?.label ?? key;
}
