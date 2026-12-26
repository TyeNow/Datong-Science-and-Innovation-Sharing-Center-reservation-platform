import { Tag } from 'antd';
import { RiseOutlined, SafetyCertificateOutlined } from '../../icons';
import { RichTextView } from '../../components/RichTextView';
import type { V2Report } from '../../types/v2';
import { LEVEL_TEXT, ROLE_TEXT, V2Notice, V2Radar } from './V2Kit';
import { radarCoverage, levelNo } from '../../lib/growth-radar';
import { useState } from 'react';

function levelTag(v: string | null | undefined) {
  if (!v) return <span className="v2-level v2-level--none">未评价</span>;
  return <span className="v2-level">{v} {LEVEL_TEXT[v] ?? ''}</span>;
}

/** 成长报告正文：Web 登录态与家长只读链接共用，确保两端口径完全一致。 */
export function ReportView(props: { report: V2Report; shared?: boolean }) {
  const r = props.report;
  const dims = r.dimensions ?? [];
  const cov = dims.length ? radarCoverage(dims) : null;
  const anyRated = Boolean(cov && (cov.teacher.rated + cov.self.rated + cov.peer.rated > 0));
  return (
    <div className="v2-report-body">
      {props.shared ? (
        <div className="v2-shared-banner">
          <img src="/brand/favicon.png" alt="" width={36} height={36} />
          <div>
            <strong>成都市第二十中学校 · 大同科创共享中心</strong>
            <span>学生创新思维成长报告（限时只读分享）</span>
          </div>
        </div>
      ) : null}

      <div className="v2-report-student">
        <div>
          <span className="v2-eyebrow">FORMATION REPORT · {r.school_year}</span>
          <h2>{r.student.name} 的成长报告</h2>
          <p>{r.student.class_name ?? '未分班'} {r.student.grade ? `· ${r.student.grade}` : ''} · 量规 {r.rubric_version}</p>
        </div>
        <div className="v2-report-nums">
          <div><strong>{r.project_count}</strong><span>参与课题</span></div>
          <div><strong>{r.record_count}</strong><span>实验档案</span></div>
          <div><strong>{cov?.teacher.rated ?? 0}<small>/{cov?.teacher.total ?? r.dimensions.length}</small></strong><span>教师已评维度</span></div>
        </div>
      </div>

      <V2Notice>
        <SafetyCertificateOutlined /> 本报告只呈现<strong>维度等级与描述性文字</strong>，不计算总分、不排名、不跨学生比较，
        也不进入综合素质评价、评优或升学材料。
      </V2Notice>

      <div className="v2-report-grid">
        <div className="v2-card v2-radar-card">
          <h3><RiseOutlined /> 六维成长雷达</h3>
          <V2Radar dimensions={r.dimensions} />
          <details className="v2-radar-table">
            <summary>查看等级明细表（打印 / 无障碍可用）</summary>
            <table>
              <thead>
                <tr><th>维度</th><th>教师评价</th><th>学生自评</th><th>同伴互评</th></tr>
              </thead>
              <tbody>
                {dims.map((d) => (
                  <tr key={d.key}>
                    <th scope="row">{d.label}</th>
                    <td>{levelTag(d.teacher)}</td>
                    <td>{levelTag(d.self)}</td>
                    <td>{levelTag(d.peer)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </details>
          <p className="v2-report-hint">
            三个评价主体并列展示，不合并成单一分数；未评维度在轮廓上按 0 收口，并不代表评了 L1。
            当前教师已评 {cov?.teacher.rated ?? 0}/{dims.length}、学生自评 {cov?.self.rated ?? 0}/{dims.length}、同伴互评 {cov?.peer.rated ?? 0}/{dims.length}。
          </p>
        </div>
        <div className="v2-card v2-narrative-card">
          <h3>本学年描述</h3>
          {!anyRated ? (
            <div className="v2-report-empty">
              <strong>还没有可描述的评价证据</strong>
              <p>本学年已提交 {r.record_count} 份实验档案、{r.project_count} 个课题，但量规评价为 0 条。完成档案并请指导教师按量规评价后，这里会给出维度描述与成长轨迹。</p>
              <p className="v2-report-hint">在「课题档案」打开一份实验记录，按六维量规逐项勾选 L1–L4 即可生成本学年的雷达与描述。</p>
            </div>
          ) : (
            <p>{r.narrative}</p>
          )}
          <div className="v2-baseline">
            <Tag color={r.has_baseline ? 'green' : 'default'}>{r.has_baseline ? '已有前测基线' : '暂无前测基线'}</Tag>
            <Tag color={r.has_post ? 'green' : 'default'}>{r.has_post ? '已有后测' : '暂无后测'}</Tag>
          </div>
          <p className="v2-report-hint">
            一学年为一个观察周期，前后测由教师统一施测；平台只保存结果，不含量表题目、不自动计分。
          </p>
          {r.scale.pre || r.scale.post ? (
            <div className="v2-scale-brief">
              <strong>量表记录</strong>
              {r.scale.pre ? <span>前测：{r.scale.pre.instrument}</span> : null}
              {r.scale.post ? <span>后测：{r.scale.post.instrument}</span> : null}
              <small>原始分数仅教师与管理员可见，此页不展示。</small>
            </div>
          ) : null}
        </div>
      </div>

      {r.failure_timeline && r.failure_timeline.length > 0 ? (
        <>
          <h3 className="v2-section-title">迭代过程 · 我试了几次才成功</h3>
          <div className="v2-report-fail">
            <div className="v2-report-fail-head">
              <span>
                共记录 <strong>{r.failure_count}</strong> 次失败与尝试
                {r.resolved_failure_count > 0 ? `，其中 ${r.resolved_failure_count} 次已解决` : ''}
              </span>
              {r.attempts_by_project.length > 0 ? (
                <span className="v2-report-fail-projects">
                  {r.attempts_by_project.map((p) => (
                    <Tag key={p.project_id}>{p.title} · 试 {p.attempts} 次</Tag>
                  ))}
                </span>
              ) : null}
            </div>
            <div className="v2-report-fail-list">
              {r.failure_timeline.map((f) => (
                <div key={f.id} className="v2-report-fail-item">
                  <div className="v2-report-fail-item-head">
                    <Tag color={f.status === 'resolved' ? 'green' : 'orange'}>
                      {f.status === 'resolved' ? '已解决' : '待复盘'}
                    </Tag>
                    <strong>{f.project_title}</strong>
                    <span className="meta">第 {f.attempt_no} 次尝试</span>
                    {f.occurred_on ? <span className="meta">{f.occurred_on}</span> : null}
                  </div>
                  <p className="v2-report-fail-symptom">{f.symptom}</p>
                  {f.cause ? <p className="v2-report-fail-note">原因：{f.cause}</p> : null}
                  {f.change ? <p className="v2-report-fail-note">改进：{f.change}</p> : null}
                </div>
              ))}
            </div>
            <p className="v2-report-hint">
              这一节记录的是「没做成什么」以及后来怎么改的。它不参与评分、不排名，只说明过程。
            </p>
          </div>
        </>
      ) : null}

      <h3 className="v2-section-title">维度观察与行为锚点</h3>
      <p className="v2-report-hint" style={{ marginTop: 0, marginBottom: 10 }}>
        每条卡片展示该维度最强的已有评价等级及其行为锚点描述（量规原文）；点击展开可查看教师、学生、同伴三方的等级与完整锚点。
      </p>
      <div className="v2-dim-list">
        {dims.map((d) => (
          <DimCard key={d.key} d={d} />
        ))}
      </div>
      {r.sections && r.sections.length > 0 ? (
        <div className="v2-report-sections">
          {r.sections.map((sec) => (
            <div className="v2-card v2-section-card" key={sec.section_key}>
              <h3 className="v2-section-title">{sec.title}</h3>
              {sec.is_html ? (
                <RichTextView html={sec.body} />
              ) : (
                <p className="v2-section-body">{sec.body}</p>
              )}
              {sec.author_name ? (
                <p className="v2-report-hint">撰写：{sec.author_name}</p>
              ) : null}
            </div>
          ))}
        </div>
      ) : null}

      <p className="v2-report-foot">
        生成时间 {new Date(r.generated_at).toLocaleString('zh-CN')} · 成都市第二十中学校 高中教育技术保障中心
      </p>
    </div>
  );
}

const ROLE_KEYS = ['teacher', 'self', 'peer'] as const;

/**
 * 单个维度的卡片：展示三方等级、已评者的最强等级行为锚点。
 * 默认收起，避免「三条主体都是 L2」时重复渲染三段相同锚点（旧版最直接的问题——
 * 卡片里出现三段一字不差的量规描述，看不出任何个体差异）。
 */
function DimCard(props: { d: V2Report['dimensions'][number] }) {
  const d = props.d;
  const [open, setOpen] = useState(false);
  const scoreOf = (role: (typeof ROLE_KEYS)[number]) => d[role] ?? null;
  const rated = ROLE_KEYS.filter((k) => scoreOf(k));
  // 取等级最高的一位作为「行为锚点」示例；同级优先教师 → 学生 → 同伴
  // 用 levelNo 统一解析（兼容 'L3' / '3' / 非法值），不再靠 slice(1) 假定形状
  const best = [...rated].sort((a, b) => {
    const na = levelNo(scoreOf(a)) ?? 0;
    const nb = levelNo(scoreOf(b)) ?? 0;
    return nb - na || ROLE_KEYS.indexOf(a) - ROLE_KEYS.indexOf(b);
  })[0];
  const bestLevel = best ? scoreOf(best) : null;
  return (
    <div className="v2-card v2-dim-card">
      <div className="v2-dim-head">
        <span className="v2-dim-key">{d.key}</span>
        <strong>{d.label}</strong>
        <small>{d.source}</small>
        {rated.length === 0 ? <span className="v2-dim-none">未评</span> : null}
      </div>
      <div className="v2-dim-scores">
        {ROLE_KEYS.map((k) => (
          <span key={k} className={scoreOf(k) ? '' : 'v2-dim-score--empty'}>
            {ROLE_TEXT[k]} {levelTag(scoreOf(k))}
          </span>
        ))}
      </div>
      {best ? (
        <>
          <p className="v2-dim-anchor">
            <strong>{ROLE_TEXT[best]} {bestLevel} {LEVEL_TEXT[bestLevel ?? ''] ?? ''}：</strong>
            {d.levels?.[bestLevel ?? ''] ?? ''}
          </p>
          {open ? (
            <div className="v2-dim-anchor-list">
              {rated.map((k) => (
                <p key={k} className="v2-dim-anchor v2-dim-anchor--sub">
                  <strong>{ROLE_TEXT[k]} {scoreOf(k)} {LEVEL_TEXT[scoreOf(k) ?? ''] ?? ''}：</strong>
                  {d.levels?.[scoreOf(k) ?? ''] ?? ''}
                </p>
              ))}
              {d.evidence ? <p className="v2-dim-evidence">证据：{d.evidence}</p> : null}
            </div>
          ) : null}
          <button type="button" className="v2-dim-toggle" onClick={() => setOpen((x) => !x)} aria-expanded={open}>
            {open ? '收起三方锚点' : `展开三方锚点（已评 ${rated.length}/3）`}
          </button>
        </>
      ) : (
        <p className="v2-dim-anchor v2-dim-anchor--empty">该维度还没有评价，完成实验档案后由指导教师按量规给出。</p>
      )}
    </div>
  );
}
