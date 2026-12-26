import { Button, Input, Modal, Popconfirm, Select, Space, Table, Tag } from 'antd';
import { RichTextEditor } from '../../../components/RichTextEditor';
import { RichTextView } from '../../../components/RichTextView';
import { sectionPreview } from '../../../lib/report-section';
import { useState } from 'react';
import { useStudentOptions } from '../../../hooks/useStudentOptions';
import { v2Api } from '../../../services/v2';
import { v2extApi, type V2Row } from '../../../services/v2ext';
import { getUser } from '../../../stores/session';
import type { V2Report, V2Share } from '../../../types/v2';
import { ReportView } from '../ReportView';
import { LoadBox, Panel, StatCard, asList, asText, fmtDay, notifyErr, notifyOk, useLoader } from './HubCommon';

const SECTION_PRESETS = [
  { key: 'teacher_comment', label: '教师评语' },
  { key: 'self_review', label: '学生自评' },
  { key: 'parent_note', label: '家长寄语' },
  { key: 'next_plan', label: '下阶段计划' },
];

function LevelCell(props: { v: string | null }) {
  const v = props.v;
  if (!v) return <span className="meta">未评</span>;
  const color = v.startsWith('L4') ? 'green' : v.startsWith('L3') ? 'blue' : v.startsWith('L2') ? 'gold' : 'default';
  return <Tag color={color}>{v}</Tag>;
}

export function ReportPanel() {
  const role = getUser()?.role ?? 'student';
  const isStudent = role === 'student';
  // 教师 / 管理员需要先选定学生，否则报告章节接口只会查自己（教师）的记录。
  const [studentId, setStudentId] = useState<string>('');
  const { options: studentOptions, loading: studentsLoading, search: searchStudents, ensureLoaded: ensureStudents } =
    useStudentOptions(!isStudent);
  const report = useLoader(() => v2extApi.fullReport(studentId ? { student_id: studentId } : {}), [studentId]);
  const sections = useLoader(() => v2extApi.reportSections(studentId ? { student_id: studentId } : {}), [studentId]);
  const shares = useLoader(() => v2extApi.shares(studentId ? { student_id: studentId } : {}), [studentId]);
  const [editing, setEditing] = useState<{ key: string; title: string; body: string; isHtml: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  // 老「成长报告」页下线后迁入：生成家长链接、查看完整报告、打印
  const [shareOpen, setShareOpen] = useState(false);
  const [share, setShare] = useState<V2Share | null>(null);
  const [sharing, setSharing] = useState(false);
  const [viewOpen, setViewOpen] = useState(false);
  const [fullReport, setFullReport] = useState<V2Report | null>(null);
  const [viewBusy, setViewBusy] = useState(false);

  async function saveSection() {
    if (!editing) return;
    setBusy(true);
    try {
      await v2extApi.saveSection({
        section_key: editing.key,
        title: editing.title,
        body: editing.body,
        // 富文本标记：历史章节是纯文本，没有它会被当 HTML 渲染
        is_html: editing.isHtml,
        student_id: studentId || undefined,
      } as V2Row);
      notifyOk('章节已保存');
      setEditing(null);
      sections.reload();
      report.reload();
    } catch (e) {
      notifyErr(e instanceof Error ? e.message : '保存失败');
    } finally {
      setBusy(false);
    }
  }

  async function shareAction(id: string, action: string, days = 14) {
    try {
      await v2extApi.shareAction(id, { action, days });
      notifyOk(action === 'revoke' ? '链接已吊销' : '链接已续期');
      shares.reload();
    } catch (e) {
      notifyErr(e instanceof Error ? e.message : '操作失败');
    }
  }

  async function createShare() {
    setSharing(true);
    try {
      const d = await v2Api.createShare({
        student_id: studentId || undefined,
        expires_in_days: 14,
      });
      setShare(d);
      setShareOpen(true);
      shares.reload();
    } catch (e) {
      notifyErr(e instanceof Error ? e.message : '生成失败');
    } finally {
      setSharing(false);
    }
  }

  async function openFullReport() {
    setViewBusy(true);
    try {
      setFullReport(await v2Api.report(studentId ? { student_id: studentId } : {}));
      setViewOpen(true);
    } catch (e) {
      notifyErr(e instanceof Error ? e.message : '报告加载失败');
    } finally {
      setViewBusy(false);
    }
  }

  async function copyShare() {
    const url = share ? `${window.location.origin}${share.url}` : '';
    try {
      await navigator.clipboard.writeText(url);
      notifyOk('链接已复制');
    } catch {
      notifyErr('请手动复制下方链接');
    }
  }

  const shareUrl = share ? `${window.location.origin}${share.url}` : '';
  const cards = report.data?.cards ?? {};
  const radar = report.data?.radar ?? [];

  return (
    <div className="v2hub-stack">
      <Space wrap>
        {!isStudent ? (
          <Select
            showSearch
            allowClear
            placeholder="选择学生以查看其报告（可搜索姓名 / 学号）"
            style={{ width: 280 }}
            value={studentId || undefined}
            options={studentOptions}
            loading={studentsLoading}
            onFocus={ensureStudents}
            onSearch={searchStudents}
            // 服务端搜索，学生是接口返回的，本地再过滤一遍会筛没了
            filterOption={false}
            onChange={(v) => setStudentId(v ?? '')}
          />
        ) : null}
        <Button type="primary" loading={sharing} onClick={() => void createShare()} disabled={!isStudent && !studentId}>
          生成家长链接
        </Button>
        <Button loading={viewBusy} onClick={() => void openFullReport()}>查看完整报告</Button>
        <Button onClick={() => window.print()}>打印 / 存 PDF</Button>
      </Space>
      {!isStudent && !studentId ? (
        <div className="meta">先在上方选择学生，才能查看与维护其报告章节、家长链接；不选则只显示全校汇总。</div>
      ) : null}
      <LoadBox loading={report.loading} error={report.error} onRetry={report.reload}>
        <div className="v2hub-stats v2hub-stats--5">
          <StatCard label="参与课题" value={cards.projects ?? 0} hint="本学年" tone="blue" />
          <StatCard label="实验档案" value={cards.records ?? 0} hint="版本化" tone="green" />
          <StatCard label="量表样本" value={cards.scales ?? 0} hint="前后测" tone="purple" />
          <StatCard label="报告章节" value={cards.sections ?? 0} hint="自定义" tone="gold" />
          <StatCard label="平均进度" value={`${cards.avg_progress ?? 0}%`} hint="课题完成度" tone="cyan" />
        </div>
      </LoadBox>

      <div className="v2hub-two-col">
        <Panel title="六维成长雷达（等级对照）" extra={<span className="meta">{report.data?.student.name ?? ''} · {report.data?.school_year ?? ''}</span>}>
          {radar.length === 0 ? (
            <div className="meta">还没有三方评分数据，录入评价后自动生成。</div>
          ) : (
            <Table
              size="small"
              rowKey="key"
              pagination={false}
              dataSource={radar}
              columns={[
                { title: '维度', dataIndex: 'label', width: 120 },
                { title: '教师评价', dataIndex: 'teacher', render: (v: string | null) => <LevelCell v={v} /> },
                { title: '学生自评', dataIndex: 'self', render: (v: string | null) => <LevelCell v={v} /> },
                { title: '同伴互评', dataIndex: 'peer', render: (v: string | null) => <LevelCell v={v} /> },
              ]}
            />
          )}
          <p className="meta" style={{ marginTop: 8 }}>按参考口径只给等级、不给总分、不排名。</p>
        </Panel>

        <Panel
          title="报告章节"
          extra={
            <span className="meta">
              {!isStudent && !studentId ? '先选择学生才能撰写章节' : '点击章节撰写或修订'}
            </span>
          }
        >
          <div className="v2hub-chips">
            {SECTION_PRESETS.map((s) => {
              const hit = asList(sections.data?.items).find((x) => asText(x.section_key) === s.key);
              // 教师未选学生时不能写章节：后端在缺少 student_id 时会把章节落到
              // 「当前操作者自己」名下，写出来的评语学生永远看不到。
              const blocked = !isStudent && !studentId;
              return (
                <button
                  key={s.key}
                  className={`v2hub-chip ${hit ? 'filled' : ''}`}
                  disabled={blocked}
                  title={blocked ? '先在上方选择学生，再撰写该生的报告章节' : undefined}
                  onClick={() =>
                    setEditing({
                      key: s.key,
                      title: hit ? asText(hit.title) : s.label,
                      body: hit ? asText(hit.body) : '',
                      isHtml: hit ? hit.is_html === true : true,
                    })
                  }
                >
                  {s.label}{hit ? ' · 已写' : ' · 待写'}
                </button>
              );
            })}
          </div>
          <LoadBox loading={sections.loading} error={sections.error} empty={asList(sections.data?.items).length === 0} emptyText="还没有自定义章节" onRetry={sections.reload}>
            <div className="v2hub-list" style={{ marginTop: 10 }}>
              {asList(sections.data?.items).map((s, i) => (
                <div className="v2hub-list-row" key={i}>
                  <strong>{asText(s.title)}</strong>
                  <span className="meta">{sectionPreview(s)}</span>
                  <span className="meta">{asText(s.author_name)} · {fmtDay(s.updated_at)}</span>
                  {s.is_html ? (
                    <div style={{ width: '100%' }}>
                      <RichTextView html={asText(s.body)} />
                    </div>
                  ) : null}
                  <Popconfirm
                    title="删除该章节？"
                    description="删除后可重新撰写同名章节。"
                    okText="删除"
                    okButtonProps={{ danger: true }}
                    onConfirm={() => void v2extApi.deleteSection(asText(s.id)).then(() => {
                      notifyOk('章节已删除');
                      sections.reload();
                      report.reload();
                    }).catch(() => notifyErr('删除失败'))}
                  >
                    <Button size="small" type="link" danger>删除</Button>
                  </Popconfirm>
                </div>
              ))}
            </div>
          </LoadBox>
        </Panel>
      </div>

      <div className="v2hub-two-col">
        <Panel title="成长时间线" extra={<span className="meta">最近 {asList(report.data?.timeline).length} 条档案</span>}>
          <LoadBox loading={report.loading} error={report.error} empty={asList(report.data?.timeline).length === 0} emptyText="暂无实验档案" onRetry={report.reload}>
            <div className="v2hub-list" style={{ maxHeight: 260, overflow: 'auto' }}>
              {asList(report.data?.timeline).map((t, i) => (
                <div className="v2hub-list-row" key={i}>
                  <Tag color="blue">v{asText(t.version_no, '1')}</Tag>
                  <span>{asText(t.project_title)}</span>
                  <span className="meta">{asText(t.reflection).slice(0, 50) || '—'}</span>
                </div>
              ))}
            </div>
          </LoadBox>
        </Panel>

        <Panel
          title="家长分享链接"
          extra={<Button size="small" type="link" onClick={() => window.print()}>打印 / 存 PDF</Button>}
        >
          <LoadBox loading={shares.loading} error={shares.error} empty={asList(shares.data?.items).length === 0} emptyText="还没有分享链接，可在「成长报告」页生成" onRetry={shares.reload}>
            <div className="v2hub-list">
              {asList(shares.data?.items).map((s, i) => (
                <div className="v2hub-list-row" key={i}>
                  <Tag color={s.active ? 'green' : 'default'}>{s.active ? '有效' : '已失效'}</Tag>
                  <span>{asText(s.student_name) || '学生'} · {asText(s.school_year)}</span>
                  <span className="meta">浏览 {Number(s.view_count ?? 0)} 次 · {asText(s.expires_at).slice(0, 10)}</span>
                  <Space size={2}>
                    <Button size="small" type="link" onClick={() => void shareAction(asText(s.id), 'extend', 14)}>续期</Button>
                    {s.active ? <Button size="small" type="link" danger onClick={() => void shareAction(asText(s.id), 'revoke')}>吊销</Button> : null}
                    <Popconfirm
                      title="删除该分享链接？"
                      description="链接与访问记录会一并移除，且不可恢复。"
                      okText="删除"
                      okButtonProps={{ danger: true }}
                      onConfirm={() => void v2extApi.deleteShare(asText(s.id)).then(() => {
                        notifyOk('分享链接已删除');
                        shares.reload();
                      }).catch(() => notifyErr('删除失败'))}
                    >
                      <Button size="small" type="link" danger>删除</Button>
                    </Popconfirm>
                  </Space>
                </div>
              ))}
            </div>
          </LoadBox>
        </Panel>
      </div>

      <Modal
        title={`编辑章节 · ${editing?.title ?? ''}`}
        open={!!editing}
        onCancel={() => setEditing(null)}
        onOk={() => void saveSection()}
        confirmLoading={busy}
        okText="保存章节"
        destroyOnClose
      >
        <div className="v2hub-form">
          <label>标题</label>
          <Input value={editing?.title ?? ''} onChange={(e) => setEditing((s) => (s ? { ...s, title: e.target.value } : s))} />
          <div className="row" style={{ alignItems: 'center', gap: 10, marginTop: 12 }}>
            <label style={{ margin: 0 }}>正文</label>
            <Select
              size="small"
              value={editing?.isHtml ? 'rich' : 'plain'}
              onChange={(v) => setEditing((s) => (s ? { ...s, isHtml: v === 'rich' } : s))}
              options={[
                { value: 'rich', label: '富文本' },
                { value: 'plain', label: '纯文本' },
              ]}
              style={{ width: 110 }}
            />
          </div>
          {editing?.isHtml ? (
            <div style={{ marginTop: 8 }}>
              <RichTextEditor
                initialHtml={editing.body}
                onChange={(html) => setEditing((s) => (s ? { ...s, body: html } : s))}
              />
            </div>
          ) : (
            <Input.TextArea
              rows={8}
              maxLength={8000}
              value={editing?.body ?? ''}
              onChange={(e) => setEditing((s) => (s ? { ...s, body: e.target.value } : s))}
              style={{ marginTop: 8 }}
            />
          )}
        </div>
      </Modal>

      <Modal title="家长只读链接" open={shareOpen} onCancel={() => setShareOpen(false)} footer={null} destroyOnClose>
        <div className="v2hub-form">
          <p>把下面链接发给家长即可查看，无需登录。链接默认 14 天后失效，可随时吊销或重新生成。</p>
          <Input.TextArea rows={3} readOnly value={shareUrl} />
          <Space wrap>
            <Button type="primary" onClick={() => void copyShare()}>复制链接</Button>
            <Button onClick={() => window.open(shareUrl, '_blank')}>预览</Button>
          </Space>
          {share ? <small>过期时间：{new Date(share.expires_at).toLocaleString('zh-CN')}</small> : null}
        </div>
      </Modal>

      <Modal title="创新思维成长报告" open={viewOpen} onCancel={() => setViewOpen(false)} footer={null} width={900} destroyOnClose>
        {fullReport ? <ReportView report={fullReport} /> : null}
      </Modal>
    </div>
  );
}
