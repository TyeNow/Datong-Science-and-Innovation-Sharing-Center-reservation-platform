import { Button, Checkbox, Empty, Input, Modal, Pagination, Select, Tabs, message } from 'antd';
import { useEffect, useState } from 'react';
import {
  CheckCircleOutlined,
  CommentOutlined,
  InboxOutlined,
  MessageOutlined,
  SendOutlined,
} from '../../icons';
import { formatDateTime } from '../../lib/format';
import { feedbackApi } from '../../services/resources';
import { batchDeleteRecords } from '../../services/recycle-bin';
import type {
  FeedbackCategoryPreset,
  FeedbackItem,
  FeedbackStats,
  FeedbackStatusPreset,
} from '../../types/api';

const STATUS_CLASS: Record<string, string> = {
  pending: 'fb-status--pending',
  processing: 'fb-status--processing',
  resolved: 'fb-status--resolved',
  closed: 'fb-status--closed',
};

const EMPTY_STATS: FeedbackStats = {
  total: 0,
  pending: 0,
  processing: 0,
  resolved: 0,
  closed: 0,
  unreplied: 0,
};

/** 管理员「意见反馈」：接收全部师生反馈，筛选、回复、流转状态。 */
export function AdminFeedbackPage() {
  const [categories, setCategories] = useState<FeedbackCategoryPreset[]>([]);
  const [statuses, setStatuses] = useState<FeedbackStatusPreset[]>([]);
  const [stats, setStats] = useState<FeedbackStats>(EMPTY_STATS);
  const [items, setItems] = useState<FeedbackItem[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [status, setStatus] = useState('pending');
  const [category, setCategory] = useState<string | undefined>();
  const [keyword, setKeyword] = useState('');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [target, setTarget] = useState<FeedbackItem | null>(null);
  const [replyText, setReplyText] = useState('');
  const [replyStatus, setReplyStatus] = useState('resolved');
  const [saving, setSaving] = useState(false);
  // V2.2 · 批量删除：仅未处理（待处理 / 处理中）的反馈可被选择
  const [selected, setSelected] = useState<string[]>([]);

  const limit = 10;

  useEffect(() => {
    feedbackApi
      .categories()
      .then((d) => {
        setCategories(d.items ?? []);
        setStatuses(d.statuses ?? []);
      })
      .catch(() => undefined);
  }, []);

  async function load() {
    setLoading(true);
    try {
      const [pageData, count] = await Promise.all([
        feedbackApi.list({
          page,
          limit,
          status: status || undefined,
          category,
          q: search || undefined,
        }),
        feedbackApi.stats(),
      ]);
      setItems(pageData.items);
      setTotal(pageData.total);
      setStats(count);
      setError('');
    } catch (e) {
      setError(e instanceof Error ? e.message : '反馈列表加载失败');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [page, status, category, search]);

  function openReply(it: FeedbackItem) {
    setTarget(it);
    setReplyText(it.reply ?? '');
    setReplyStatus(it.status === 'closed' ? 'closed' : 'resolved');
  }

  async function submitReply() {
    if (!target) return;
    if (!replyText.trim()) {
      message.warning('请先填写回复内容');
      return;
    }
    setSaving(true);
    try {
      await feedbackApi.reply(target.id, { reply: replyText.trim(), status: replyStatus });
      message.success('回复已发送给提交人');
      setTarget(null);
      await load();
    } catch (e) {
      message.error(e instanceof Error ? e.message : '回复失败，请稍后重试');
    } finally {
      setSaving(false);
    }
  }

  async function changeStatus(it: FeedbackItem, next: string) {
    try {
      await feedbackApi.setStatus(it.id, next);
      message.success('状态已更新');
      await load();
    } catch (e) {
      message.error(e instanceof Error ? e.message : '操作失败');
    }
  }

  function toggleSelect(id: string, checked: boolean) {
    setSelected((prev) => (checked ? [...new Set([...prev, id])] : prev.filter((x) => x !== id)));
  }

  async function removeSelected() {
    const ids = [...selected];
    if (!ids.length) return;
    const confirm = await new Promise<boolean>((resolve) => {
      Modal.confirm({
        title: `删除选中的 ${ids.length} 条反馈？`,
        content: '删除后会移入回收站（管理员可恢复），任意状态的反馈都可删除。',
        okText: '确认删除',
        okButtonProps: { danger: true },
        cancelText: '取消',
        onOk: () => resolve(true),
        onCancel: () => resolve(false),
      });
    });
    if (!confirm) return;
    try {
      const res = await batchDeleteRecords('feedback', ids);
      const skipped = res.skipped ?? [];
      message.success(
        skipped.length
          ? `已删除 ${res.deleted} 条，${skipped.length} 条被跳过（${skipped[0]?.reason ?? '状态不允许'}）`
          : `已删除 ${res.deleted} 条反馈`,
      );
      setSelected([]);
      await load();
    } catch (e) {
      message.error(e instanceof Error ? e.message : '删除失败');
    }
  }

  /** V2.4.30 · 单条删除：任意状态都可删，不必先勾选批量条。 */
  async function removeOne(it: FeedbackItem) {
    const confirmed = await new Promise<boolean>((resolve) => {
      Modal.confirm({
        title: `删除反馈「${it.title}」？`,
        content: '删除后移入回收站，管理员可随时恢复；已回复与已关闭的反馈同样可以删除。',
        okText: '确认删除',
        okButtonProps: { danger: true },
        cancelText: '取消',
        onOk: () => resolve(true),
        onCancel: () => resolve(false),
      });
    });
    if (!confirmed) return;
    try {
      const res = await batchDeleteRecords('feedback', [it.id]);
      const skipped = res.skipped ?? [];
      if (res.deleted) {
        message.success('反馈已删除，可在「回收站」恢复');
      } else {
        message.warning(skipped[0]?.reason ?? '该记录暂时无法删除');
      }
      setSelected((prev) => prev.filter((x) => x !== it.id));
      await load();
    } catch (e) {
      message.error(e instanceof Error ? e.message : '删除失败');
    }
  }

  const statCards = [
    { label: '全部反馈', value: stats.total, tone: 'all' },
    { label: '待处理', value: stats.pending, tone: 'pending' },
    { label: '处理中', value: stats.processing, tone: 'processing' },
    { label: '已回复', value: stats.resolved, tone: 'resolved' },
    { label: '已关闭', value: stats.closed, tone: 'closed' },
  ];

  return (
    <div className="stack feedback-page kc-enter">
      <div className="feedback-head">
        <div>
          <h1 className="page-title">意见反馈</h1>
          <p className="muted">接收教师与学生的使用反馈，回复后会同步显示到提交人的反馈页。</p>
        </div>
        <div className="feedback-head-mark" aria-hidden="true">
          <img src="/brand/emblem.png" alt="" />
          <span>天下大同 · 人人为公</span>
        </div>
      </div>

      <div className="fb-stats">
        {statCards.map((s) => (
          <button
            type="button"
            key={s.tone}
            className={`surface fb-stat fb-stat--${s.tone} ${status === (s.tone === 'all' ? '' : s.tone) ? 'is-active' : ''}`}
            onClick={() => {
              setStatus(s.tone === 'all' ? '' : s.tone);
              setPage(1);
            }}
          >
            <strong>{s.value}</strong>
            <span>{s.label}</span>
          </button>
        ))}
      </div>

      <div className="surface fb-toolbar">
        <Tabs
          className="fb-tabs"
          activeKey={status}
          onChange={(k) => {
            setStatus(k);
            setPage(1);
          }}
          items={[{ key: '', label: '全部' }, ...statuses.map((s) => ({ key: s.key, label: s.label }))]}
        />
        <div className="fb-filters">
          <Select
            allowClear
            value={category}
            placeholder="全部类型"
            style={{ width: 160 }}
            onChange={(v) => {
              setCategory(v);
              setPage(1);
            }}
            options={categories.map((c) => ({ value: c.key, label: c.label }))}
          />
          <Input.Search
            allowClear
            value={keyword}
            placeholder="搜索标题 / 内容 / 提交人"
            style={{ width: 260 }}
            onChange={(e) => setKeyword(e.target.value)}
            onSearch={(v) => {
              setSearch(v.trim());
              setPage(1);
            }}
          />
          <Button onClick={() => void load()}>刷新</Button>
          <Button
            danger
            disabled={selected.length === 0}
            onClick={() => void removeSelected()}
          >
            批量删除（{selected.length}）
          </Button>
        </div>
      </div>

      {error ? (
        <div className="surface fb-error">
          {error}
          <Button size="small" onClick={() => void load()}>
            重新加载
          </Button>
        </div>
      ) : loading && items.length === 0 ? (
        <div className="surface fb-loading">正在加载…</div>
      ) : items.length === 0 ? (
        <div className="surface fb-empty-wrap">
          <Empty description="这个筛选条件下还没有反馈" />
          <p className="meta">
            <InboxOutlined /> 师生提交的意见会第一时间出现在这里。
          </p>
        </div>
      ) : (
        <div className="feedback-cards">
          {items.map((it, idx) => (
            <article
              className="surface fb-card kc-enter"
              key={it.id}
              style={{ animationDelay: `${Math.min(idx, 8) * 55}ms` }}
            >
              <div className="fb-card-top">
                <Checkbox
                  checked={selected.includes(it.id)}
                  onChange={(e) => toggleSelect(it.id, e.target.checked)}
                  style={{ marginRight: 8 }}
                />
                <h3>{it.title}</h3>
                <span className={`fb-status ${STATUS_CLASS[it.status] ?? ''}`}>
                  {it.status_label}
                </span>
              </div>
              <div className="fb-card-meta">
                <span className="fb-chip">{it.category_label}</span>
                <span>
                  {it.user.name} · {it.user.role === 'teacher' ? '教师' : '学生'}
                  {it.user.class_or_group ? ` · ${it.user.class_or_group}` : ''}
                </span>
                <span>{formatDateTime(it.created_at)}</span>
                {it.contact ? <span>联系方式：{it.contact}</span> : null}
              </div>
              <p className="fb-content">{it.content}</p>
              {it.reply ? (
                <div className="fb-reply">
                  <div className="fb-reply-head">
                    <CheckCircleOutlined />
                    <strong>{it.replied_by_name || '实验员'} 回复</strong>
                    {it.replied_at ? <span>{formatDateTime(it.replied_at)}</span> : null}
                  </div>
                  <p>{it.reply}</p>
                </div>
              ) : null}
              <div className="fb-actions">
                <Button type="primary" className="touch" icon={<MessageOutlined />} onClick={() => openReply(it)}>
                  {it.reply ? '修改回复' : '回复'}
                </Button>
                {it.status === 'pending' ? (
                  <Button className="touch" onClick={() => void changeStatus(it, 'processing')}>
                    标记处理中
                  </Button>
                ) : null}
                {it.status !== 'closed' ? (
                  <Button className="touch" onClick={() => void changeStatus(it, 'closed')}>
                    关闭
                  </Button>
                ) : (
                  <Button className="touch" onClick={() => void changeStatus(it, 'pending')}>
                    重新打开
                  </Button>
                )}
                <Button className="touch" danger onClick={() => void removeOne(it)}>
                  删除记录
                </Button>
              </div>
            </article>
          ))}
          {total > limit ? (
            <div className="fb-pager">
              <Pagination
                current={page}
                pageSize={limit}
                total={total}
                showSizeChanger={false}
                onChange={(p) => setPage(p)}
                showTotal={(t) => `共 ${t} 条`}
              />
            </div>
          ) : null}
        </div>
      )}

      <Modal
        title={
          <span className="fb-modal-title">
            <CommentOutlined /> 回复反馈
          </span>
        }
        open={!!target}
        onCancel={() => setTarget(null)}
        onOk={() => void submitReply()}
        okText="发送回复"
        cancelText="取消"
        confirmLoading={saving}
        width={560}
      >
        {target ? (
          <div className="fb-modal-body">
            <div className="fb-modal-origin">
              <strong>{target.title}</strong>
              <span className="meta">
                {target.user.name} · {target.category_label} · {formatDateTime(target.created_at)}
              </span>
              <p>{target.content}</p>
            </div>
            <label className="fb-field">
              <span>回复内容</span>
              <Input.TextArea
                value={replyText}
                rows={5}
                maxLength={4000}
                showCount
                autoFocus
                placeholder="说明处理结果或后续安排，提交人会在自己的反馈页看到。"
                onChange={(e) => setReplyText(e.target.value)}
              />
            </label>
            <label className="fb-field">
              <span>回复后状态</span>
              <Select
                value={replyStatus}
                style={{ width: '100%' }}
                onChange={setReplyStatus}
                options={[
                  { value: 'resolved', label: '已回复' },
                  { value: 'processing', label: '处理中（仍需跟进）' },
                  { value: 'closed', label: '已关闭' },
                ]}
              />
            </label>
            <p className="fb-note">
              <SendOutlined /> 回复即时生效，无需提交人刷新之外的额外操作。
            </p>
          </div>
        ) : null}
      </Modal>
    </div>
  );
}
