import type { ReactNode } from 'react';
import { NavLink } from 'react-router-dom';
import type { V2ReportDimension } from '../../types/v2';
import {
  RADAR_SERIES,
  radarCoverage,
  radarPoint,
  radarSeriesPoints,
  radarValue,
  seriesIsPartial,
  wrapLabel,
} from '../../lib/growth-radar';

/**
 * 老 V2 五个独立页面已下线，模块切换统一由成长工作台内的 Segmented 承担。
 * 这里只保留深度下钻页（课题详情、家长分享页）的一个返回入口。
 */
function V2SubNav() {
  return (
    <nav className="v2-subnav" aria-label="成长工作台导航">
      <NavLink to={`${v2Base()}/v2/hub`} className="active">
        成长工作台
      </NavLink>
    </nav>
  );
}

/** V2 各页统一的页头与说明，保持与 V1.0 控制台同一套视觉语言。 */
export function V2Head(props: {
  eyebrow: string;
  title: string;
  desc: string;
  extra?: ReactNode;
}) {
  return (
    <>
      <div className="v2-head kc-fade-up">
        <div className="v2-head-main">
          <div className="v2-eyebrow">{props.eyebrow}</div>
          <h1>{props.title}</h1>
          <p>{props.desc}</p>
        </div>
        {props.extra ? <div className="v2-head-extra">{props.extra}</div> : null}
      </div>
      <V2SubNav />
    </>
  );
}

export function V2Notice(props: { children: ReactNode; tone?: 'blue' | 'amber' }) {
  return <div className={`v2-notice v2-notice--${props.tone ?? 'blue'}`}>{props.children}</div>;
}

/** V2 页面在三种角色下共用，导航前缀从当前路径推断。 */
export function v2Base(): string {
  const p = typeof window === 'undefined' ? '' : window.location.pathname;
  if (p.startsWith('/admin')) return '/admin';
  if (p.startsWith('/teacher')) return '/teacher';
  return '/student';
}

export const LEVELS = ['L1', 'L2', 'L3', 'L4'] as const;
export const LEVEL_TEXT: Record<string, string> = {
  L1: '起步',
  L2: '发展',
  L3: '熟练',
  L4: '拓展',
};
export const ROUND_TEXT: Record<string, string> = {
  pre: '前测',
  post: '后测',
  process: '过程性',
};
export const ROLE_TEXT: Record<string, string> = {
  teacher: '教师评价',
  self: '学生自评',
  peer: '同伴互评',
};



/**
 * 六维雷达：只画等级，不给总分、不排名。
 * 三个评价主体并列展示，避免把不同来源的分数简单平均成一个数。
 *
 * 修正点（V2.9.8）：
 *  · 未评价（null）不再被当作 0 画成「L0」贴中心的假多边形 —— 某主体全无评价时整条不画，
 *    只评价了部分维度时按 0 收口，并在图例标「已评 N/6」；
 *  · 维度标签原按 8 字硬截断（「问题提出与假设…」）丢掉关键信息，改为在网格外按两行换行；
 *  · 网格增加 L1–L4 刻度与 0–4 轴说明，读者能看出多边形代表几级；
 *  · 下方图例合并为「颜色 + 已评维度数」，模块截图里不再出现「三个评价主体并列展示」却图例全空的情况。
 */
export function V2Radar(props: { dimensions: V2ReportDimension[]; height?: number }) {
  const dims = (props.dimensions ?? []).slice(0, 6);
  const n = Math.max(dims.length, 3);
  const g = { cx: 165, cy: 146, r: 96, n };
  const point = (i: number, ratio: number) => radarPoint(i, ratio, g);
  const ring = (ratio: number) =>
    Array.from({ length: n }, (_, i) => point(i, ratio).join(',')).join(' ');
  const series = RADAR_SERIES.map((s) => ({
    ...s,
    label: ROLE_TEXT[s.key] ?? s.key,
    values: radarSeriesPoints(dims, s.key),
    partial: dims.length > 0 && seriesIsPartial(dims, s.key),
    rated: dims.filter((d) => radarValue(d, s.key) !== null).length,
  }));
  const hasAny = series.some((s) => s.values !== null);
  const coverage = dims.length > 0 ? radarCoverage(dims) : null;

  return (
    <div className="v2-radar-wrap">
      <svg viewBox="0 0 330 300" width="100%" height={props.height ?? 300} role="img" aria-label="六维创新思维成长雷达图：每个维度按 L1–L4 等级显示教师评价、学生自评、同伴互评三条轮廓">
        {[0.25, 0.5, 0.75, 1].map((ratio) => (
          <polygon key={ratio} points={ring(ratio)} fill="none" stroke="#dde7ef" strokeWidth="1" />
        ))}
        {[0.25, 0.5, 0.75, 1].map((ratio) => {
          const [tx, ty] = point(0, ratio);
          return (
            <text key={`tick-${ratio}`} x={tx + 4} y={ty} fontSize="9" fill="#8ea4b5" dominantBaseline="middle">
              L{Math.round(ratio * 4)}
            </text>
          );
        })}
        {Array.from({ length: n }, (_, i) => {
          const [x, y] = point(i, 1);
          return <line key={i} x1={g.cx} y1={g.cy} x2={x} y2={y} stroke="#e4ecf3" strokeWidth="1" />;
        })}
        {hasAny
          ? series.map((s) =>
              s.values === null ? null : (
                <g key={s.key}>
                  <polygon
                    points={s.values
                      .map((v, i) => point(i, (v ?? 0) / 4).join(','))
                      .join(' ')}
                    fill={s.fill}
                    stroke={s.color}
                    strokeWidth="2"
                    strokeLinejoin="round"
                  />
                  {s.values.map((v, i) => {
                    if (v === null) return null;
                    const [px, py] = point(i, v / 4);
                    return <circle key={i} cx={px} cy={py} r="2.6" fill={s.color} />;
                  })}
                </g>
              ),
            )
          : null}
        <circle cx={g.cx} cy={g.cy} r="2.5" fill="#8ea4b5" />
        {dims.map((d, i) => {
          const [x, y] = point(i, 1.33);
          const anchor = x > g.cx + 8 ? 'start' : x < g.cx - 8 ? 'end' : 'middle';
          const lines = wrapLabel(d.label ?? d.key, 7.5);
          return (
            <text
              key={d.key}
              x={x}
              y={y}
              fontSize="11"
              fill="#4a5b6b"
              textAnchor={anchor}
              dominantBaseline="middle"
            >
              {lines.map((ln, k) => (
                <tspan key={k} x={x} dy={k === 0 ? (lines.length === 2 ? -6 : 0) : 13}>
                  {ln}
                </tspan>
              ))}
            </text>
          );
        })}
      </svg>
      <div className="v2-radar-legend">
        {series.map((s) => (
          <span key={s.key} title={`已评 ${s.rated} / ${dims.length} 个维度`}>
            <i style={{ background: s.color }} />
            {s.label}
            {coverage ? `（已评 ${coverage[s.key].rated}/${coverage[s.key].total}）` : ''}
            {s.partial ? <em className="v2-radar-partial">部分维度未评</em> : null}
          </span>
        ))}
      </div>
      {!hasAny ? (
        <p className="v2-radar-empty">
          {dims.length === 0
            ? '该生还没有六维量规数据，先完成量规评价后这里会生成雷达轮廓。'
            : '六个维度的教师评价、学生自评、同伴互评均未录入，暂无可绘制的成长轮廓。'}
        </p>
      ) : (
        <p className="v2-radar-hint">网格由内到外为 L1–L4；折线只连已评等级，未评维度按 0 收口，不表示评了 L1。</p>
      )}
    </div>
  );
}
