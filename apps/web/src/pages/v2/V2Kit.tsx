import type { ReactNode } from 'react';
import { NavLink } from 'react-router-dom';
import type { V2ReportDimension } from '../../types/v2';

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

const SERIES = [
  { key: 'teacher', color: '#01507c', fill: 'rgba(1,80,124,.16)' },
  { key: 'self', color: '#c9922f', fill: 'rgba(201,146,47,.14)' },
  { key: 'peer', color: '#3a8f72', fill: 'rgba(58,143,114,.12)' },
] as const;

function levelNo(v: string | null | undefined) {
  if (!v) return 0;
  const n = Number(String(v).replace(/^L/i, ''));
  return Number.isFinite(n) ? Math.max(0, Math.min(4, n)) : 0;
}

/**
 * 六维雷达：只画等级，不给总分、不排名。
 * 三个评价主体并列展示，避免把不同来源的分数简单平均成一个数。
 */
export function V2Radar(props: { dimensions: V2ReportDimension[]; height?: number }) {
  const dims = props.dimensions ?? [];
  const cx = 165;
  const cy = 152;
  const r = 104;
  const n = Math.max(dims.length, 3);
  const point = (i: number, ratio: number) => {
    const angle = -Math.PI / 2 + (i * 2 * Math.PI) / n;
    return [cx + Math.cos(angle) * r * ratio, cy + Math.sin(angle) * r * ratio] as const;
  };
  const ring = (ratio: number) =>
    Array.from({ length: n }, (_, i) => point(i, ratio).join(',')).join(' ');
  const shape = (key: 'teacher' | 'self' | 'peer') =>
    dims.map((d, i) => point(i, levelNo(d[key]) / 4).join(',')).join(' ');

  return (
    <div className="v2-radar-wrap">
      <svg viewBox="0 0 330 306" width="100%" height={props.height ?? 306} role="img" aria-label="六维创新思维成长雷达图">
        {[0.25, 0.5, 0.75, 1].map((ratio) => (
          <polygon key={ratio} points={ring(ratio)} fill="none" stroke="#dde7ef" strokeWidth="1" />
        ))}
        {Array.from({ length: n }, (_, i) => {
          const [x, y] = point(i, 1);
          return <line key={i} x1={cx} y1={cy} x2={x} y2={y} stroke="#e4ecf3" strokeWidth="1" />;
        })}
        {SERIES.map((s) => (
          <polygon
            key={s.key}
            points={shape(s.key)}
            fill={s.fill}
            stroke={s.color}
            strokeWidth="2"
            strokeLinejoin="round"
          />
        ))}
        {dims.map((d, i) => {
          const [x, y] = point(i, 1.2);
          return (
            <text
              key={d.key}
              x={x}
              y={y}
              fontSize="11"
              fill="#4a5b6b"
              textAnchor={x > cx + 8 ? 'start' : x < cx - 8 ? 'end' : 'middle'}
              dominantBaseline="middle"
            >
              {d.label.length > 8 ? `${d.label.slice(0, 7)}…` : d.label}
            </text>
          );
        })}
        <circle cx={cx} cy={cy} r="2.5" fill="#8ea4b5" />
      </svg>
      <div className="v2-radar-legend">
        {SERIES.map((s) => (
          <span key={s.key}>
            <i style={{ background: s.color }} />
            {ROLE_TEXT[s.key]}
          </span>
        ))}
      </div>
    </div>
  );
}
