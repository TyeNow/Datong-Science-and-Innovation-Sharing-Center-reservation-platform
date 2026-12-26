/**
 * 全局搜索结果的 kind → 中文标签。
 * 与后端 v2-ext.service.ts globalSearch 的 UNION 分支一一对应；
 * 抽成独立模块供 AppShell 顶栏搜索与成长工作台的搜索面板共用，避免两处漂移。
 */
export const SEARCH_KIND_TEXT: Record<string, string> = {
  project: '课题档案',
  quick: '随手记',
  cobuild: '班级共建',
  showcase: '成果',
  activity: '参赛作品',
  user: '人员',
};

export function searchKindLabel(kind: unknown): string {
  const k = typeof kind === 'string' ? kind : '';
  return SEARCH_KIND_TEXT[k] ?? k;
}
