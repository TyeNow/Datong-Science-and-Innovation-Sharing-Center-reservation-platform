/**
 * 六维成长雷达 / 报告维度的纯数据整理
 *
 * 抽成纯函数是为了能脱离浏览器做单测：雷达上「空值被画成 L1」「标签被截成乱码」
 * 这类问题出在数据归一和排版计算上，不依赖 React 也能复现。
 */

export const LEVEL_ORDER = ['L1', 'L2', 'L3', 'L4'] as const;
export const LEVEL_TEXT: Record<string, string> = {
  L1: '起步',
  L2: '发展',
  L3: '熟练',
  L4: '拓展',
};

/** 'L3' / 'l3' / 3 → 1..4；空值或非法值返回 null（未评价，不能在雷达上画成 L1）。 */
export function levelNo(v: unknown): number | null {
  if (v === null || v === undefined || v === '') return null;
  if (typeof v === 'number') return Number.isFinite(v) && v >= 1 && v <= 4 ? Math.round(v) : null;
  const m = /^L?\s*([1-4])$/i.exec(String(v).trim());
  return m ? Number(m[1]) : null;
}

/** 等级 → 展示文本：'L3 熟练'；空值返回 null 由调用方显示「未评价」。 */
export function levelLabel(v: unknown): string | null {
  const n = levelNo(v);
  if (n === null) return null;
  const key = `L${n}`;
  return `${key} ${LEVEL_TEXT[key] ?? ''}`.trim();
}

/**
 * SVG 文本宽度估算（全角按 1em，半角按 .56em），用于在 viewBox 内做标签换行，
 * 避免长维度名「问题提出与假设建构」被截成「问题提出与假设…」。
 */
export function textWidthEm(text: string): number {
  let w = 0;
  for (const ch of text) w += /[\u2E80-\u9FFF\uFF00-\uFFEF]/.test(ch) ? 1 : 0.56;
  return w;
}

/** 按最大宽度把标签拆成两行（优先在「与」「和」处断，否则按字数折行）。 */
export function wrapLabel(label: string, maxEm = 7.5): string[] {
  const s = label.trim();
  if (!s) return [''];
  if (textWidthEm(s) <= maxEm) return [s];
  const cut = /^(.*?[与和及·])/.exec(s);
  if (cut && textWidthEm(cut[1]) <= maxEm && s.length - cut[1].length <= maxEm) {
    return [cut[1], s.slice(cut[1].length)];
  }
  const chars = [...s];
  const mid = Math.ceil(chars.length / 2);
  return [chars.slice(0, mid).join(''), chars.slice(mid).join('')];
}

export type RadarRole = 'teacher' | 'self' | 'peer';

export const RADAR_SERIES: Array<{ key: RadarRole; color: string; fill: string }> = [
  { key: 'teacher', color: '#01507c', fill: 'rgba(1,80,124,.16)' },
  { key: 'self', color: '#c9922f', fill: 'rgba(201,146,47,.14)' },
  { key: 'peer', color: '#3a8f72', fill: 'rgba(58,143,114,.12)' },
];

export interface RadarDimension {
  key: string;
  label?: string | null;
  teacher?: string | null;
  self?: string | null;
  peer?: string | null;
}

export interface RadarGeometry {
  cx: number;
  cy: number;
  r: number;
  n: number;
}

/** 某维度某主体的等级（1..4）；未评价返回 null。 */
export function radarValue(d: RadarDimension, role: RadarRole): number | null {
  return levelNo(d[role]);
}

/**
 * 画一条主体折线需要的点。只要该主体在所有维度上都没有有效等级，就返回 null
 * —— 没有任何评价时不能画一个缩在原点的「L0」多边形（那是假数据）。
 * 只评价了部分维度时，未评价的维度按 0 处理不吃掉整条线，但提示用户看「已评维度」。
 */
export function radarSeriesPoints(
  dims: RadarDimension[],
  role: RadarRole,
): Array<number | null> | null {
  if (dims.length === 0) return null;
  const vals = dims.map((d) => radarValue(d, role));
  if (vals.every((v) => v === null)) return null;
  return vals;
}

export function seriesIsPartial(dims: RadarDimension[], role: RadarRole): boolean {
  const vals = dims.map((d) => radarValue(d, role));
  return vals.some((v) => v !== null) && vals.some((v) => v === null);
}

/** 雷达几何：按维度数算角度坐标，供组件与测试共用。 */
export function radarPoint(i: number, ratio: number, g: RadarGeometry): [number, number] {
  const angle = -Math.PI / 2 + (i * 2 * Math.PI) / Math.max(1, g.n);
  return [g.cx + Math.cos(angle) * g.r * ratio, g.cy + Math.sin(angle) * g.r * ratio];
}

/** 六个维度的等级分布摘要：每主体 已评维度数 / 各等级数量（只数有效评价）。 */
export function radarCoverage(dims: RadarDimension[]): Record<RadarRole, { total: number; rated: number }> {
  const out = { teacher: { total: 0, rated: 0 }, self: { total: 0, rated: 0 }, peer: { total: 0, rated: 0 } } as Record<RadarRole, { total: number; rated: number }>;
  for (const role of 'teacher,self,peer'.split(',') as RadarRole[]) {
    out[role].total = dims.length;
    out[role].rated = dims.filter((d) => radarValue(d, role) !== null).length;
  }
  return out;
}
