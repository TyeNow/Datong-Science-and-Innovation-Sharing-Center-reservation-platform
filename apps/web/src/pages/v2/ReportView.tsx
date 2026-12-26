import { Tag } from 'antd';
import { RiseOutlined, SafetyCertificateOutlined } from '../../icons';
import { RichTextView } from '../../components/RichTextView';
import type { V2Report } from '../../types/v2';
import { LEVEL_TEXT, ROLE_TEXT, V2Notice, V2Radar } from './V2Kit';

function levelTag(v: string | null | undefined) {
  if (!v) return <span className="v2-level v2-level--none">未评价</span>;
  return <span className="v2-level">{v} {LEVEL_TEXT[v] ?? ''}</span>;
}

/** 成长报告正文：Web 登录态与家长只读链接共用，确保两端口径完全一致。 */
export function ReportView(props: { report: V2Report; shared?: boolean }) {
  const r = props.report;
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
          <div><strong>{r.dimensions.filter((d) => d.teacher).length}</strong><span>已评维度</span></div>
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
          <p className="v2-report-hint">三个评价主体并列展示，不合并成单一分数。</p>
        </div>
        <div className="v2-card v2-narrative-card">
          <h3>本学年描述</h3>
          <p>{r.narrative}</p>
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

      <h3 className="v2-section-title">维度观察与行为锚点</h3>      <div className="v2-dim-list">
        {r.dimensions.map((d) => {
          const strongest = d.teacher ?? d.self ?? d.peer;
          return (
            <div key={d.key} className="v2-card v2-dim-card">
              <div className="v2-dim-head">
                <span className="v2-dim-key">{d.key}</span>
                <strong>{d.label}</strong>
                <small>{d.source}</small>
              </div>
              <div className="v2-dim-scores">
                <span>{ROLE_TEXT.teacher} {levelTag(d.teacher)}</span>
                <span>{ROLE_TEXT.self} {levelTag(d.self)}</span>
                <span>{ROLE_TEXT.peer} {levelTag(d.peer)}</span>
              </div>
              {strongest ? (
                <p className="v2-dim-anchor"><strong>{strongest} {LEVEL_TEXT[strongest]}：</strong>{d.levels[strongest]}</p>
              ) : (
                <p className="v2-dim-anchor v2-dim-anchor--empty">该维度还没有评价，完成实验档案后由指导教师按量规给出。</p>
              )}
              {d.evidence ? <p className="v2-dim-evidence">证据：{d.evidence}</p> : null}
            </div>
          );
        })}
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
