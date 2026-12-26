/**
 * V2.6.4 · 学生成果「申请公开」的纯逻辑
 *
 * 抽到 lib 里是为了能单独测：状态机的四个分支（未申请 / 待审核 / 已通过 / 已驳回）、
 * 每种状态下学生与审核人各能做什么、驳回原因怎么展示。
 * 组件只负责调接口，判定口径全在这里，避免 UI 与后端各说各话。
 */

export type PublicRequestState = 'none' | 'pending' | 'approved' | 'rejected';

export const PUBLIC_REQUEST_STATES: PublicRequestState[] = ['none', 'pending', 'approved', 'rejected'];

/** 可见性档位：审核人通过时可把学生成果提到哪一档。 */
export const VISIBILITY_OPTIONS: { value: string; label: string }[] = [
  { value: 'school_only', label: '校内可见' },
  { value: 'campus_network_readonly', label: '校园网只读' },
  { value: 'internet_public', label: '互联网公开' },
];

const REQUEST_LABEL: Record<PublicRequestState, string> = {
  none: '未申请公开',
  pending: '待审核',
  approved: '已通过',
  rejected: '已驳回',
};

const REQUEST_COLOR: Record<PublicRequestState, string> = {
  none: 'default',
  pending: 'gold',
  approved: 'green',
  rejected: 'red',
};

export function isPublicRequestState(v: unknown): v is PublicRequestState {
  return typeof v === 'string' && (PUBLIC_REQUEST_STATES as string[]).includes(v);
}

/** 把后端返回的 public_request 归一成四种状态之一；不认识的值按「未申请」处理。 */
export function publicRequestState(v?: string | null): PublicRequestState {
  return isPublicRequestState(v) ? v : 'none';
}

export function publicRequestLabel(v?: string | null): string {
  return REQUEST_LABEL[publicRequestState(v)];
}

export function publicRequestColor(v?: string | null): string {
  return REQUEST_COLOR[publicRequestState(v)];
}

/** 学生能不能发起申请：没申请过或被驳回后可以再申请；待审核 / 已通过则不行。 */
export function canRequestPublic(v?: string | null): boolean {
  const s = publicRequestState(v);
  return s === 'none' || s === 'rejected';
}

/** 学生能不能撤回：仅「待审核」可撤。 */
export function canCancelPublicRequest(v?: string | null): boolean {
  return publicRequestState(v) === 'pending';
}

/** 审核人能不能审这条：仅「待审核」可审。 */
export function canReviewPublic(v?: string | null): boolean {
  return publicRequestState(v) === 'pending';
}

/**
 * 驳回原因要不要展示给学生。
 * 已驳回且写了原因才展示；通过 / 待审核时那一列装的是申请说明，不叫「驳回原因」。
 */
export function rejectNoteToShow(
  v?: string | null,
  note?: string | null,
): string | null {
  if (publicRequestState(v) !== 'rejected') return null;
  const text = (note ?? '').trim();
  return text ? text : null;
}

/** 审核通过时可见性能提到哪一档；含未成年人且授权未核验的不能提到互联网。 */
export function visibilityOptionsFor(
  containsMinors?: boolean,
  consentStatus?: string,
): { value: string; label: string }[] {
  if (!containsMinors || consentStatus === 'verified') return VISIBILITY_OPTIONS;
  return VISIBILITY_OPTIONS.filter((o) => o.value !== 'internet_public');
}

/** 审核通过不传可见性时的默认档位：校内可见，不主动把学生成果推到更广的范围。 */
export const DEFAULT_APPROVED_VISIBILITY = 'school_only';
