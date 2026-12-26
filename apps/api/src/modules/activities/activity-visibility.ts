import { Errors } from "../../common/errors/app-error";
import { AuthUser } from "../../common/guards/auth.types";

export type Visibility = "teacher" | "student" | "both";
export type ActivityState = "draft" | "published" | "off_shelf";

/** 某角色能看到哪些可见性的活动通知。管理员不受限，全部可见。 */
export function visibleVisibility(role: AuthUser["role"]): Visibility[] {
  if (role === "admin") return ["teacher", "student", "both"];
  if (role === "teacher") return ["teacher", "both"];
  if (role === "student") return ["student", "both"];
  return [];
}

/**
 * 学生能否在某条通知下提交：可见对象含学生，且通知已发布，且未过截止。
 * 教师与管理员不提交参赛表单。
 */
export function canStudentSubmit(
  role: AuthUser["role"],
  visibility: Visibility,
  status: ActivityState,
  deadlineAt: Date | null,
  now: Date = new Date(),
): boolean {
  if (role !== "student") return false;
  if (visibility !== "student" && visibility !== "both") return false;
  if (status !== "published") return false;
  if (deadlineAt && deadlineAt.getTime() <= now.getTime()) return false;
  return true;
}

/** 学生可见列表只展示已发布且未过期的通知；草稿/下架不对外。 */
export function visibleStatuses(role: AuthUser["role"]): ActivityState[] {
  if (role === "admin") return ["draft", "published", "off_shelf"];
  return ["published"];
}

/** 状态流转表。下架后允许重新发布，形成闭环。 */
const TRANSITIONS: Record<ActivityState, ActivityState[]> = {
  draft: ["published"],
  published: ["off_shelf"],
  off_shelf: ["published"],
};

export function canTransition(from: ActivityState, to: ActivityState): boolean {
  return (TRANSITIONS[from] ?? []).includes(to);
}

/** 下架是唯一允许从已发布退出的动作；校验失败直接抛 409。 */
export function requireTransition(from: ActivityState, to: ActivityState): void {
  if (!canTransition(from, to)) {
    throw Errors.conflict(`不允许从「${from}」流转到「${to}」`, "INVALID_STATE_TRANSITION");
  }
}
