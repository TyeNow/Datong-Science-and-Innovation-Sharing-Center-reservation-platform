import { Button, Checkbox, Drawer, Empty, Input, Modal, Popconfirm, Select, Space, Tag, message } from 'antd';
import { useState } from 'react';
import { v2Api } from '../../../services/v2';
import { v2extApi, type V2Row } from '../../../services/v2ext';
import { getUser } from '../../../stores/session';
import { LoadBox, Panel, asList, asText, fmtDay, notifyErr, notifyOk, useLoader } from './HubCommon';

const TYPE_TEXT: Record<string, string> = {
  topic: '课题库', plan: '实验方案', failure_note: '失败笔记', knowledge: '知识卡',
};

const TYPE_GUIDE = [
  { key: 'topic', label: '课题库', note: '值得继续做的选题与背景资料' },
  { key: 'plan', label: '实验方案', note: '可复用的方案、步骤与器材清单' },
  { key: 'failure_note', label: '失败笔记', note: '此路不通的做法与原因，往往最有价值' },
  { key: 'knowledge', label: '知识库', note: '原理、公式、操作要点与常见误区' },
];

type Editor = {
  mode: 'create' | 'edit';
  id?: string;
  post_type: string;
  title: string;
  body: string;
  display_name: string;
};

const EMPTY_EDITOR: Editor = {
  mode: 'create', post_type: 'topic', title: '', body: '', display_name: '',
};

export function CobuildPanel(props: { role: string }) {
  const [keyword, setKeyword] = useState('');
  const [applied, setApplied] = useState('');
  const [postType, setPostType] = useState<string | undefined>();
  const [status, setStatus] = useState('all');
  const [sort, setSort] = useState('new');
  const [mine, setMine] = useState(false);
  const [selected, setSelected] = useState<string[]>([]);
  const [commentFor, setCommentFor] = useState<V2Row | null>(null);
  const [editor, setEditor] = useState<Editor | null>(null);
  const [saving, setSaving] = useState(false);
  const [busy, setBusy] = useState(false);
  const canReview = props.role === 'admin' || props.role === 'teacher';
  const me = getUser();

  const list = useLoader(
    () => v2extApi.cobuild({ keyword: applied, post_type: postType, status, sort, mine: mine ? 1 : undefined, limit: 60 }),
    [applied, postType, status, sort, mine],
  );
  const items = list.data?.items ?? [];

  function openCreate() {
    setEditor({ ...EMPTY_EDITOR });
  }

  function openEdit(r: V2Row) {
    setEditor({
      mode: 'edit',
      id: asText(r.id),
      post_type: asText(r.post_type, 'topic'),
      title: asText(r.title),
      body: asText(r.body),
      display_name: asText(r.display_name),
    });
  }

  async function submitEditor() {
    if (!editor) return;
    const title = editor.title.trim();
    if (!title) {
      notifyErr('请填写标题');
      return;
    }
    setSaving(true);
    try {
      if (editor.mode === 'create') {
        await v2Api.createCobuild({
          post_type: editor.post_type,
          title,
          body: editor.body.trim(),
          display_name: editor.display_name.trim() || undefined,
        });
        notifyOk(canReview ? '已发布，直接生效' : '已提交，等待教师审核');
      } else if (editor.id) {
        await v2extApi.updateCobuild(editor.id, {
          post_type: editor.post_type,
          title,
          body: editor.body.trim(),
          display_name: editor.display_name.trim(),
        });
        notifyOk(canReview ? '内容已更新' : '已保存，修改后需重新审核');
      }
      setEditor(null);
      list.reload();
    } catch (e) {
      notifyErr(e instanceof Error ? e.message : '保存失败');
    } finally {
      setSaving(false);
    }
  }

  async function remove(r: V2Row) {
    try {
      await v2extApi.deleteCobuild(asText(r.id));
      notifyOk('共建内容已删除');
      setSelected((s) => s.filter((x) => x !== asText(r.id)));
      list.reload();
    } catch (e) {
      notifyErr(e instanceof Error ? e.message : '删除失败');
    }
  }

  async function like(r: V2Row) {
    try {
      const out = await v2extApi.toggleLike('cobuild', asText(r.id));
      message.success(out.liked ? '已点赞' : '已取消点赞');
      list.reload();
    } catch (e) {
      notifyErr(e instanceof Error ? e.message : '操作失败');
    }
  }

  async function flag(r: V2Row, body: V2Row) {
    try {
      await v2extApi.cobuildFlag(asText(r.id), body);
      notifyOk('已更新');
      list.reload();
    } catch (e) {
      notifyErr(e instanceof Error ? e.message : '操作失败');
    }
  }

  async function batch(action: 'approve' | 'reject') {
    if (selected.length === 0) return;
    setBusy(true);
    try {
      await v2extApi.cobuildBatch({ ids: selected, action, note: action === 'reject' ? '请补充材料后重新提交' : '' });
      notifyOk(`已${action === 'approve' ? '通过' : '驳回'} ${selected.length} 条`);
      setSelected([]);
      list.reload();
    } catch (e) {
      notifyErr(e instanceof Error ? e.message : '批量操作失败');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="v2hub-stack">
      <Panel
        title="班级共建社区"
        extra={<Button type="primary" size="small" onClick={openCreate}>发布共建</Button>}
      >
        <div className="kc-cobuild-intro">
          <strong>这里是班级共享的科创知识库，不是展示橱窗</strong>
          <p>把做课题过程中真正有用、能被下一届复用的东西沉淀下来，四类内容：</p>
          <div className="kc-cobuild-types">
            {TYPE_GUIDE.map((t) => (
              <span className="kc-cobuild-type" key={t.key}>
                <b>{t.label}</b><span>{t.note}</span>
              </span>
            ))}
          </div>
          <p className="meta" style={{ marginBottom: 0 }}>
            只在本班可见，同校实名加昵称；学生发布需教师审核，教师 / 管理员发布直接生效。
            支持评论、点赞、置顶精华与批量审核，自己的内容可随时编辑或删除。
          </p>
        </div>

        <Space wrap size={8} style={{ marginBottom: 12 }}>
          <Input
            placeholder="搜索标题 / 正文"
            style={{ width: 200 }}
            value={keyword}
            allowClear
            onChange={(e) => setKeyword(e.target.value)}
            onPressEnter={() => setApplied(keyword.trim())}
          />
          <Select
            allowClear
            placeholder="类型"
            style={{ width: 130 }}
            value={postType}
            onChange={setPostType}
            options={TYPE_GUIDE.map((t) => ({ value: t.key, label: t.label }))}
          />
          <Select
            style={{ width: 120 }}
            value={status}
            onChange={setStatus}
            options={[
              { value: 'all', label: '全部状态' },
              { value: 'pending', label: '待审核' },
              { value: 'approved', label: '已通过' },
              { value: 'rejected', label: '已驳回' },
            ]}
          />
          <Select
            style={{ width: 120 }}
            value={sort}
            onChange={setSort}
            options={[{ value: 'new', label: '最新' }, { value: 'hot', label: '最热' }]}
          />
          <Checkbox checked={mine} onChange={(e) => setMine(e.target.checked)}>只看我的</Checkbox>
          <Button type="primary" onClick={() => setApplied(keyword.trim())}>筛选</Button>
          <Button onClick={list.reload}>刷新</Button>
        </Space>

        {canReview && selected.length > 0 ? (
          <div className="v2hub-batch">
            已选 {selected.length} 条
            <Button size="small" loading={busy} onClick={() => void batch('approve')}>批量通过</Button>
            <Button size="small" danger loading={busy} onClick={() => void batch('reject')}>批量驳回</Button>
            <Button size="small" type="link" onClick={() => setSelected([])}>取消选择</Button>
          </div>
        ) : null}

        <LoadBox loading={list.loading} error={list.error} empty={items.length === 0} emptyText="暂无共建内容，点「发布共建」写下第一条" onRetry={list.reload}>
          <div className="v2hub-list">
            {items.map((r) => {
              const id = asText(r.id);
              const isMine = !!me?.id && asText(r.author_id) === me.id;
              const canManage = canReview || isMine;
              return (
                <div className="v2hub-post" key={id}>
                  {canReview ? (
                    <Checkbox
                      checked={selected.includes(id)}
                      onChange={(e) => setSelected((s) => (e.target.checked ? [...s, id] : s.filter((x) => x !== id)))}
                    />
                  ) : null}
                  <div className="v2hub-post-body">
                    <div className="v2hub-post-head">
                      {r.is_pinned ? <Tag color="red">置顶</Tag> : null}
                      {r.is_featured ? <Tag color="gold">精华</Tag> : null}
                      <Tag color="blue">{TYPE_TEXT[asText(r.post_type)] ?? asText(r.post_type)}</Tag>
                      <strong>{asText(r.title)}</strong>
                      <Tag color={r.review_status === 'approved' ? 'green' : r.review_status === 'rejected' ? 'red' : 'gold'}>
                        {r.review_status === 'approved' ? '已通过' : r.review_status === 'rejected' ? '已驳回' : '待审核'}
                      </Tag>
                      {isMine ? <Tag>我的</Tag> : null}
                    </div>
                    <p>{asText(r.body).slice(0, 200) || '（无正文）'}</p>
                    {r.reject_note ? <p className="meta">驳回说明：{asText(r.reject_note)}</p> : null}
                    <div className="meta">
                      {asText(r.display_name)} · {asText(r.class_name)} · {fmtDay(r.created_at)}
                    </div>
                    <Space size={4} wrap style={{ marginTop: 8 }}>
                      <Button size="small" onClick={() => void like(r)}>{r.liked ? '取消赞' : '点赞'} {Number(r.likes_count ?? 0)}</Button>
                      <Button size="small" onClick={() => setCommentFor(r)}>评论 {Number(r.comments_count ?? 0)}</Button>
                      {canReview ? (
                        <>
                          <Button size="small" onClick={() => void flag(r, { is_pinned: !r.is_pinned })}>{r.is_pinned ? '取消置顶' : '置顶'}</Button>
                          <Button size="small" onClick={() => void flag(r, { is_featured: !r.is_featured })}>{r.is_featured ? '取消精华' : '设精华'}</Button>
                        </>
                      ) : null}
                      {canManage ? <Button size="small" onClick={() => openEdit(r)}>编辑</Button> : null}
                      {canManage ? (
                        <Popconfirm
                          title="删除这条共建内容？"
                          description="将从列表移除，删除记录会留痕。"
                          okText="删除"
                          okButtonProps={{ danger: true }}
                          onConfirm={() => void remove(r)}
                        >
                          <Button size="small" type="link" danger>删除</Button>
                        </Popconfirm>
                      ) : null}
                    </Space>
                  </div>
                </div>
              );
            })}
          </div>
        </LoadBox>
      </Panel>

      <CommentDrawer row={commentFor} onClose={() => setCommentFor(null)} />

      <Modal
        title={editor?.mode === 'edit' ? '编辑共建内容' : '发布共建'}
        open={!!editor}
        onCancel={() => setEditor(null)}
        onOk={() => void submitEditor()}
        okText={editor?.mode === 'edit' ? '保存' : '提交'}
        confirmLoading={saving}
        destroyOnClose
      >
        <div className="v2hub-form">
          <label>内容类型</label>
          <Select
            style={{ width: '100%' }}
            value={editor?.post_type ?? 'topic'}
            onChange={(v) => setEditor((e) => (e ? { ...e, post_type: v } : e))}
            options={TYPE_GUIDE.map((t) => ({ value: t.key, label: `${t.label} · ${t.note}` }))}
          />
          <label>标题</label>
          <Input
            maxLength={160}
            placeholder="一句话说清这条内容"
            value={editor?.title ?? ''}
            onChange={(e) => setEditor((s) => (s ? { ...s, title: e.target.value } : s))}
          />
          <label>正文</label>
          <Input.TextArea
            rows={6}
            maxLength={8000}
            placeholder="选题背景 / 方案步骤 / 失败原因 / 原理要点"
            value={editor?.body ?? ''}
            onChange={(e) => setEditor((s) => (s ? { ...s, body: e.target.value } : s))}
          />
          <label>展示昵称（留空用账号姓名）</label>
          <Input
            maxLength={64}
            value={editor?.display_name ?? ''}
            onChange={(e) => setEditor((s) => (s ? { ...s, display_name: e.target.value } : s))}
          />
        </div>
      </Modal>
    </div>
  );
}

function CommentDrawer(props: { row: V2Row | null; onClose: () => void }) {
  const id = asText(props.row?.id);
  const cm = useLoader(
    () => (id ? v2extApi.comments('cobuild', id) : Promise.resolve({ items: [], mine_id: '' })),
    [id],
  );
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit() {
    if (!id || !text.trim()) return;
    setBusy(true);
    try {
      await v2extApi.addComment({ target_type: 'cobuild', target_id: id, body: text.trim() });
      setText('');
      notifyOk('评论已发表');
      cm.reload();
    } catch (e) {
      notifyErr(e instanceof Error ? e.message : '发表失败');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Drawer title={`评论 · ${asText(props.row?.title)}`} open={!!props.row} onClose={props.onClose} width={460}>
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
      {asList(cm.data?.items).length === 0 && !cm.loading ? <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="来写第一条评论" /> : null}
      <Input.TextArea rows={3} maxLength={500} value={text} onChange={(e) => setText(e.target.value)} placeholder="友善交流，共同建设班级知识库" style={{ marginTop: 12 }} />
      <Button type="primary" size="small" style={{ marginTop: 8 }} loading={busy} onClick={() => void submit()}>发表评论</Button>
    </Drawer>
  );
}
