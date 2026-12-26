import { Button, Empty, Input, Select, message } from 'antd';
import { useEffect, useState } from 'react';
import {
  CommentOutlined,
  MessageOutlined,
  SendOutlined,
  StarOutlined,
} from '../icons';
import { formatDateTime } from '../lib/format';
import { feedbackApi } from '../services/resources';
import type {
  FeedbackCategoryPreset,
  FeedbackItem,
  FeedbackStatusPreset,
} from '../types/api';

const STATUS_CLASS: Record<string, string> = {
  pending: 'fb-status--pending',
  processing: 'fb-status--processing',
  resolved: 'fb-status--resolved',
  closed: 'fb-status--closed',
};

/** 教师 / 学生共用的「意见反馈」页：提交 + 查看自己的反馈与管理员回复。 */
export function FeedbackPage() {
  const [categories, setCategories] = useState<FeedbackCategoryPreset[]>([]);
  const [statuses, setStatuses] = useState<FeedbackStatusPreset[]>([]);
  const [items, setItems] = useState<FeedbackItem[]>([]);
  const [status, setStatus] = useState<string>('');
  const [loading, setLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [form, setForm] = useState({ category: 'other', title: '', content: '', contact: '' });

  useEffect(() => {
    feedbackApi
      .categories()
      .then((d) => {
        setCategories(d.items ?? []);
        setStatuses(d.statuses ?? []);
      })
      .catch(() => {
        setCategories([]);
        setStatuses([]);
      });
  }, []);

  async function load() {
    setLoading(true);
    try {
      const page = await feedbackApi.mine({ page: 1, limit: 50, status: status || undefined });
      setItems(page.items);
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
  }, [status]);

  async function submit() {
    const title = form.title.trim();
    const content = form.content.trim();
    if (title.length < 2) {
      message.warning('请填写至少 2 个字的标题');
      return;
    }
    if (content.length < 5) {
      message.warning('请把问题描述得再具体一些（至少 5 个字）');
      return;
    }
    setSubmitting(true);
    try {
      await feedbackApi.create({
        category: form.category as FeedbackItem['category'],
        title,
        content,
        contact: form.contact.trim() || undefined,
      });
      setForm({ category: 'other', title: '', content: '', contact: '' });
      message.success('反馈已提交，实验员会尽快查看并回复');
      await load();
    } catch (e) {
      message.error(e instanceof Error ? e.message : '提交失败，请稍后重试');
    } finally {
      setSubmitting(false);
    }
  }

  const hint = categories.find((c) => c.key === form.category)?.note;

  return (
    <div className="stack feedback-page kc-enter">
      <div className="feedback-head">
        <div>
          <h1 className="page-title">意见反馈</h1>
          <p className="muted">
            实验室、预约、开放课、账号……使用中遇到问题或有建议，都可以在这里告诉实验员。
          </p>
        </div>
        <div className="feedback-head-mark" aria-hidden="true">
          <img src="/brand/emblem.png" alt="" />
          <span>天下大同 · 人人为公</span>
        </div>
      </div>

      <div className="feedback-layout">
        <section className="surface feedback-form-card">
          <div className="feedback-card-head">
            <span className="feedback-head-icon">
              <MessageOutlined />
            </span>
            <div>
              <h2>提交新反馈</h2>
              <p className="meta">提交后可在右侧随时查看处理进度与回复</p>
            </div>
          </div>

          <label className="fb-field">
            <span>问题类型</span>
            <Select
              value={form.category}
              onChange={(v) => setForm((f) => ({ ...f, category: v }))}
              options={categories.map((c) => ({ value: c.key, label: c.label }))}
              style={{ width: '100%' }}
              placeholder="请选择"
            />
            {hint ? <em className="fb-field-hint">{hint}</em> : null}
          </label>

          <label className="fb-field">
            <span>一句话标题</span>
            <Input
              value={form.title}
              maxLength={120}
              showCount
              placeholder="例如：三楼物理实验室投影仪无法开机"
              onChange={(e) => setForm((f) => ({ ...f, title: e.target.value }))}
            />
          </label>

          <label className="fb-field">
            <span>详细描述</span>
            <Input.TextArea
              value={form.content}
              maxLength={4000}
              showCount
              rows={6}
              placeholder="请说明发生在哪间实验室 / 哪个环节、当时的操作与看到的现象，便于我们定位问题。"
              onChange={(e) => setForm((f) => ({ ...f, content: e.target.value }))}
            />
          </label>

          <label className="fb-field">
            <span>联系方式 <em className="fb-optional">选填</em></span>
            <Input
              value={form.contact}
              maxLength={120}
              placeholder="企业微信 / 电话 / 邮箱，方便线下回访"
              onChange={(e) => setForm((f) => ({ ...f, contact: e.target.value }))}
            />
          </label>

          <Button
            type="primary"
            className="touch fb-submit"
            icon={<SendOutlined />}
            loading={submitting}
            onClick={() => void submit()}
          >
            提交反馈
          </Button>
          <p className="fb-note">
            反馈仅校内可见，由实验员统一处理；请勿填写与实验无关的敏感个人信息。
          </p>
        </section>

        <section className="feedback-list">
          <header className="feedback-list-head">
            <div>
              <h2>
                <CommentOutlined /> 我的反馈
              </h2>
              <span className="meta">共 {items.length} 条</span>
            </div>
            <Select
              allowClear
              value={status || undefined}
              placeholder="全部状态"
              style={{ width: 140 }}
              onChange={(v) => setStatus(v ?? '')}
              options={statuses.map((s) => ({ value: s.key, label: s.label }))}
            />
          </header>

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
              <Empty description="还没有提交过反馈" />
              <p className="meta">遇到问题时，用左边的表单告诉我们吧。</p>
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
                    <h3>{it.title}</h3>
                    <span className={`fb-status ${STATUS_CLASS[it.status] ?? ''}`}>
                      {it.status_label}
                    </span>
                  </div>
                  <div className="fb-card-meta">
                    <span className="fb-chip">{it.category_label}</span>
                    <span>{formatDateTime(it.created_at)}</span>
                    {it.contact ? <span>联系方式：{it.contact}</span> : null}
                  </div>
                  <p className="fb-content">{it.content}</p>
                  {it.reply ? (
                    <div className="fb-reply">
                      <div className="fb-reply-head">
                        <StarOutlined />
                        <strong>{it.replied_by_name || '实验员'} 回复</strong>
                        {it.replied_at ? <span>{formatDateTime(it.replied_at)}</span> : null}
                      </div>
                      <p>{it.reply}</p>
                    </div>
                  ) : it.status === 'closed' ? null : (
                    <div className="fb-waiting">实验员正在查看，回复会显示在这里。</div>
                  )}
                </article>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
