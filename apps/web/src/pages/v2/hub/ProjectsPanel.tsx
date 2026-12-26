import { Button, Drawer, Input, Modal, Popconfirm, Progress, Select, Slider, Space, Tag } from 'antd';
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { v2Api } from '../../../services/v2';
import { v2extApi, type V2Row } from '../../../services/v2ext';
import { v2Base } from '../V2Kit';
import { LoadBox, Panel, asList, asText, fmtDay, notifyErr, notifyOk, useLoader } from './HubCommon';

const COLORS: Record<string, string> = {
  blue: 'blue', green: 'green', gold: 'gold', red: 'red', purple: 'purple', cyan: 'cyan',
};

function downloadMarkdown(title: string, markdown: string) {
  const blob = new Blob([markdown], { type: 'text/markdown;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${title.replace(/[\\/:*?"<>|]/g, '_')}.md`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

export function ProjectsPanel() {
  const [keyword, setKeyword] = useState('');
  const [applied, setApplied] = useState('');
  const [tag, setTag] = useState<string | undefined>();
  const [status, setStatus] = useState('all');
  const [sort, setSort] = useState('updated');
  const [active, setActive] = useState<V2Row | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [creating, setCreating] = useState(false);
  const [form, setForm] = useState({ title: '', summary: '', class_name: '', school_year: '' });

  const { data, loading, error, reload } = useLoader(
    () => v2extApi.projects({ keyword: applied, tag, status, sort, limit: 60 }),
    [applied, tag, status, sort],
  );

  const items = data?.items ?? [];
  const tags = data?.tags ?? [];
  const board = data?.board ?? {};

  async function createProject() {
    if (form.title.trim().length < 2) {
      notifyErr('课题名称至少 2 个字');
      return;
    }
    setCreating(true);
    try {
      await v2Api.createProject({
        title: form.title.trim(),
        summary: form.summary.trim() || undefined,
        class_name: form.class_name.trim() || undefined,
        school_year: form.school_year.trim() || undefined,
      });
      notifyOk('课题已创建');
      setCreateOpen(false);
      setForm({ title: '', summary: '', class_name: '', school_year: '' });
      reload();
    } catch (e) {
      notifyErr(e instanceof Error ? e.message : '创建失败');
    } finally {
      setCreating(false);
    }
  }

  return (
    <div className="v2hub-stack">
      <Panel
        title="课题看板"
        extra={<span className="meta">共 {items.length} 个课题 · 标签、里程碑、进度、评论</span>}
      >
        <Space wrap size={8} style={{ marginBottom: 12 }}>
          <Input
            placeholder="标题 / 摘要 / 关键词"
            style={{ width: 210 }}
            value={keyword}
            allowClear
            onChange={(e) => setKeyword(e.target.value)}
            onPressEnter={() => setApplied(keyword.trim())}
          />
          <Select
            allowClear
            placeholder="按标签"
            style={{ width: 150 }}
            value={tag}
            onChange={setTag}
            options={tags.map((t) => ({ value: t.tag, label: `${t.tag}（${t.count}）` }))}
          />
          <Select
            value={status}
            onChange={setStatus}
            style={{ width: 120 }}
            options={[
              { value: 'all', label: '全部状态' },
              { value: 'active', label: '进行中' },
              { value: 'archived', label: '已归档' },
              { value: 'closed', label: '已结题' },
            ]}
          />
          <Select
            value={sort}
            onChange={setSort}
            style={{ width: 130 }}
            options={[
              { value: 'updated', label: '最近更新' },
              { value: 'progress', label: '进度优先' },
              { value: 'oldest', label: '最早创建' },
              { value: 'title', label: '按标题' },
            ]}
          />
          <Button type="primary" onClick={() => setApplied(keyword.trim())}>筛选</Button>
          <Button onClick={reload}>刷新</Button>
          <Button type="primary" onClick={() => setCreateOpen(true)}>新建课题</Button>
        </Space>

        <LoadBox loading={loading} error={error} empty={items.length === 0} emptyText="还没有课题，去「课题档案」新建一个" onRetry={reload}>
          <div className="v2hub-cards">
            {items.map((p) => {
              const progress = Number(p.progress ?? 0);
              return (
                <div
                  className="v2hub-project"
                  key={asText(p.id)}
                  role="button"
                  tabIndex={0}
                  onClick={() => setActive(p)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      setActive(p);
                    }
                  }}
                >
                  <div className="v2hub-project-top">
                    <Tag color={COLORS[asText(p.cover_color)] ?? 'blue'}>{asText(p.status) === 'active' ? '进行中' : asText(p.status) === 'archived' ? '已归档' : '已结题'}</Tag>
                    <span className="meta">{asText(p.school_year)}</span>
                  </div>
                  <h4>{asText(p.title, '未命名课题')}</h4>
                  <p>{asText(p.summary).slice(0, 60) || '暂无摘要'}</p>
                  <Progress percent={progress} size="small" />
                  <div className="v2hub-project-foot">
                    <span className="meta">{asText(p.owner_name)} · {Number(p.record_count ?? 0)} 份档案 · {Number(p.milestone_done ?? 0)}/{Number(p.milestone_total ?? 0)} 里程碑</span>
                  </div>
                  <div className="v2hub-tags">
                    {asList<string>(p.tags).slice(0, 4).map((t) => <Tag key={t}>{t}</Tag>)}
                  </div>
                  <div className="v2hub-project-ops" onClick={(e) => e.stopPropagation()}>
                    <Popconfirm
                      title="删除该课题？"
                      description="课题及其档案会从列表移除，删除记录会留痕。"
                      okText="删除"
                      okButtonProps={{ danger: true }}
                      onConfirm={() => void v2extApi.deleteProject(asText(p.id)).then(() => {
                        notifyOk('课题已删除');
                        reload();
                      }).catch(() => notifyErr('删除失败'))}
                    >
                      <Button size="small" type="link" danger>删除课题</Button>
                    </Popconfirm>
                  </div>
                </div>
              );
            })}
          </div>
          <div className="meta" style={{ marginTop: 12 }}>
            看板：进行中 {asList(board.active).length} · 已归档 {asList(board.archived).length} · 已结题 {asList(board.closed).length}
          </div>
        </LoadBox>
      </Panel>

      <Modal
        title="新建课题"
        open={createOpen}
        onCancel={() => setCreateOpen(false)}
        onOk={() => void createProject()}
        okText="创建"
        confirmLoading={creating}
        destroyOnClose
      >
        <div className="v2hub-form">
          <label>课题名称 *</label>
          <Input
            value={form.title}
            maxLength={160}
            placeholder="例如：不同光照对绿豆幼苗生长的影响"
            onChange={(e) => setForm({ ...form, title: e.target.value })}
          />
          <label>课题简介</label>
          <Input.TextArea
            rows={3}
            maxLength={2000}
            placeholder="想解决什么问题，打算怎么做"
            value={form.summary}
            onChange={(e) => setForm({ ...form, summary: e.target.value })}
          />
          <label>班级</label>
          <Input
            value={form.class_name}
            placeholder="留空取账号班级"
            onChange={(e) => setForm({ ...form, class_name: e.target.value })}
          />
          <label>学年</label>
          <Input
            value={form.school_year}
            placeholder="留空取当前学年"
            onChange={(e) => setForm({ ...form, school_year: e.target.value })}
          />
        </div>
      </Modal>

      <ProjectDrawer row={active} onClose={() => setActive(null)} onChanged={() => { reload(); }} />
    </div>
  );
}

function ProjectDrawer(props: { row: V2Row | null; onClose: () => void; onChanged: () => void }) {
  const nav = useNavigate();
  const row = props.row;
  const id = asText(row?.id);
  const [tags, setTags] = useState<string[]>([]);
  const [progress, setProgress] = useState(0);
  const [msTitle, setMsTitle] = useState('');
  const [comment, setComment] = useState('');
  const [busy, setBusy] = useState(false);

  const ms = useLoader(() => (id ? v2extApi.milestones(id) : Promise.resolve({ items: [] })), [id]);
  const cm = useLoader(() => (id ? v2extApi.comments('project', id) : Promise.resolve({ items: [], mine_id: '' })), [id]);

  const syncForm = (r: V2Row | null) => {
    setTags(asList<string>(r?.tags));
    setProgress(Number(r?.progress ?? 0));
  };

  async function save(patch: V2Row, okText: string) {
    if (!id) return;
    setBusy(true);
    try {
      await v2extApi.patchProject(id, patch);
      notifyOk(okText);
      props.onChanged();
    } catch (e) {
      notifyErr(e instanceof Error ? e.message : '保存失败');
    } finally {
      setBusy(false);
    }
  }

  async function addMilestone() {
    if (!id || !msTitle.trim()) return;
    setBusy(true);
    try {
      await v2extApi.addMilestone(id, { title: msTitle.trim(), status: 'todo' });
      setMsTitle('');
      notifyOk('里程碑已添加');
      ms.reload();
    } catch (e) {
      notifyErr(e instanceof Error ? e.message : '添加失败');
    } finally {
      setBusy(false);
    }
  }

  async function addComment() {
    if (!id || !comment.trim()) return;
    setBusy(true);
    try {
      await v2extApi.addComment({ target_type: 'project', target_id: id, body: comment.trim() });
      setComment('');
      notifyOk('评论已发表');
      cm.reload();
    } catch (e) {
      notifyErr(e instanceof Error ? e.message : '发表失败');
    } finally {
      setBusy(false);
    }
  }

  async function relay() {
    if (!id) return;
    setBusy(true);
    try {
      await v2Api.relayProject(id, {});
      notifyOk('已接力为新课题');
      props.onChanged();
    } catch (e) {
      notifyErr(e instanceof Error ? e.message : '接力失败');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Drawer
      title={asText(row?.title, '课题详情')}
      open={!!row}
      onClose={props.onClose}
      width={560}
      afterOpenChange={(open) => {
        if (open) syncForm(row);
      }}
      extra={
        <Space wrap>
          <Button size="small" onClick={() => nav(`${v2Base()}/v2/projects/${id}`)}>打开完整档案</Button>
          <Button size="small" loading={busy} onClick={() => void relay()}>接力课题</Button>
          <Button
            size="small"
            onClick={() => void v2extApi.exportProject(id).then((r) => downloadMarkdown(r.title, r.markdown)).catch(() => notifyErr('导出失败'))}
          >
            导出档案
          </Button>
          <Button
            size="small"
            onClick={() => void v2extApi.duplicateProject(id).then(() => {
              notifyOk('已复制为新课题');
              props.onChanged();
              props.onClose();
            }).catch(() => notifyErr('复制失败'))}
          >
            复制课题
          </Button>
          <Popconfirm
            title="删除该课题？"
            description="课题及其档案会从列表移除，删除记录会留痕。"
            okText="删除"
            okButtonProps={{ danger: true }}
            onConfirm={() => void v2extApi.deleteProject(id).then(() => {
              notifyOk('课题已删除');
              props.onChanged();
              props.onClose();
            }).catch(() => notifyErr('删除失败'))}
          >
            <Button size="small" danger>删除课题</Button>
          </Popconfirm>
        </Space>
      }
    >
      {!row ? null : (
        <div className="v2hub-stack">
          <Panel title="基本信息">
            <div className="v2hub-kv">
              <span>负责人</span><strong>{asText(row.owner_name)}</strong>
              <span>班级</span><strong>{asText(row.class_name) || '—'}</strong>
              <span>指导教师</span><strong>{asText(row.advisor_name) || '—'}</strong>
              <span>档案 / 成员</span><strong>{Number(row.record_count ?? 0)} 份 / {Number(row.member_count ?? 0)} 人</strong>
              <span>创建时间</span><strong>{fmtDay(row.created_at)}</strong>
            </div>
            <p className="meta" style={{ marginTop: 8 }}>{asText(row.summary) || '暂无摘要'}</p>
          </Panel>

          <Panel title="进度与标签" extra={<Button size="small" type="link" disabled={busy} onClick={() => void save({ progress }, '进度已保存')}>保存进度</Button>}>
            <Slider value={progress} onChange={setProgress} min={0} max={100} marks={{ 0: '0', 50: '50', 100: '100' }} />
            <Select
              mode="tags"
              style={{ width: '100%', marginTop: 10 }}
              placeholder="输入后回车添加标签"
              value={tags}
              onChange={(v) => setTags(v.slice(0, 12))}
            />
            <Button
              size="small"
              style={{ marginTop: 8 }}
              disabled={busy}
              onClick={() => void v2extApi.setTags(id, tags).then(() => notifyOk('标签已保存')).catch(() => notifyErr('保存失败'))}
            >
              保存标签
            </Button>
          </Panel>

          <Panel title="里程碑" extra={<span className="meta">{asList(ms.data?.items).length} 项</span>}>
            <LoadBox loading={ms.loading} error={ms.error} empty={asList(ms.data?.items).length === 0} emptyText="还没有里程碑" onRetry={ms.reload}>
              <div className="v2hub-list">
                {asList(ms.data?.items).map((m, i) => (
                  <div className="v2hub-list-row" key={i}>
                    <Tag color={m.status === 'done' ? 'green' : m.status === 'doing' ? 'gold' : 'default'}>
                      {m.status === 'done' ? '已完成' : m.status === 'doing' ? '进行中' : '待开始'}
                    </Tag>
                    <span>{asText(m.title)}</span>
                    <Space size={2}>
                      <Button
                        size="small"
                        type="link"
                        onClick={() => void v2extApi.patchMilestone(id, asText(m.id), {
                          status: m.status === 'done' ? 'todo' : 'done',
                        }).then(() => ms.reload()).catch(() => notifyErr('更新失败'))}
                      >
                        {m.status === 'done' ? '重开' : '完成'}
                      </Button>
                      <Popconfirm title="删除该里程碑？" onConfirm={() => void v2extApi.deleteMilestone(id, asText(m.id)).then(() => ms.reload()).catch(() => notifyErr('删除失败'))}>
                        <Button size="small" type="link" danger>删除</Button>
                      </Popconfirm>
                    </Space>
                  </div>
                ))}
              </div>
            </LoadBox>
            <Space.Compact style={{ width: '100%', marginTop: 10 }}>
              <Input placeholder="新增里程碑，如：完成第二版原型" value={msTitle} onChange={(e) => setMsTitle(e.target.value)} onPressEnter={() => void addMilestone()} />
              <Button type="primary" loading={busy} onClick={() => void addMilestone()}>添加</Button>
            </Space.Compact>
          </Panel>

          <Panel title="协作评论" extra={<span className="meta">{asList(cm.data?.items).length} 条</span>}>
            <LoadBox loading={cm.loading} error={cm.error} empty={asList(cm.data?.items).length === 0} emptyText="还没有评论" onRetry={cm.reload}>
              <div className="v2hub-list">
                {asList(cm.data?.items).map((c, i) => (
                  <div className="v2hub-comment" key={i}>
                    <strong>{asText(c.author_name)}</strong>
                    <span className="meta">{fmtDay(c.created_at)}</span>
                    <p>{asText(c.body)}</p>
                  </div>
                ))}
              </div>
            </LoadBox>
            <Input.TextArea
              rows={2}
              maxLength={500}
              style={{ marginTop: 10 }}
              placeholder="写下你的想法，课题成员都能看到"
              value={comment}
              onChange={(e) => setComment(e.target.value)}
            />
            <Button size="small" type="primary" style={{ marginTop: 8 }} loading={busy} onClick={() => void addComment()}>发表评论</Button>
          </Panel>
        </div>
      )}
    </Drawer>
  );
}
