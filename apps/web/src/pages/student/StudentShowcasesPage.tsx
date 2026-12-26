import { Alert, Button, Card, Input, Modal, Space, Tag, message } from 'antd';
import { useCallback, useEffect, useState } from 'react';
import { EmptyState } from '../../components/EmptyState';
import { ApiError } from '../../lib/http';
import { publicApi, showcasesApi, studentShowcasesApi } from '../../services/resources';
import {
  showcaseDeletionApi,
  type ShowcaseDeletionRequest,
} from '../../services/showcase-deletions';
import type { Showcase } from '../../types/api';

const STATUS_META: Record<string, { text: string; color: string }> = {
  pending: { text: '待审核', color: 'gold' },
  approved: { text: '已通过（成果已移入回收站）', color: 'green' },
  rejected: { text: '已驳回（成果保留）', color: 'red' },
};

/**
 * 学生端「成果」：V2.2 口径（F 组）
 *  - 入口保留、发布免审，旧 URL /student/showcases 继续可用；
 *  - 已产生的成果数据全部保留；
 *  - **只有删除要提交申请**，由老师 / 实验员 / 管理员审核通过后才真正删除；
 *  - V2 成长档案里的成果佐证链不受影响。
 */
export function StudentShowcasesPage() {
  const [items, setItems] = useState<Showcase[]>([]);
  const [total, setTotal] = useState<number | null>(null);
  const [error, setError] = useState('');
  const [requests, setRequests] = useState<ShowcaseDeletionRequest[]>([]);
  const [target, setTarget] = useState<Showcase | null>(null);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [mine, setMine] = useState<Showcase[]>([]);
  const [publishOpen, setPublishOpen] = useState(false);
  const [publishTitle, setPublishTitle] = useState('');
  const [publishSummary, setPublishSummary] = useState('');
  const [publishContent, setPublishContent] = useState('');

  const load = useCallback(async () => {
    try {
      const [s, o, r, m] = await Promise.all([
        showcasesApi.list({ page: 1, limit: 20, status: 'published' }),
        publicApi.overview().catch(() => null),
        showcaseDeletionApi.list().catch(() => ({ items: [], total: 0 })),
        studentShowcasesApi.mine({ page: 1, limit: 50 }).catch(() => ({ items: [], total: 0 })),
      ]);
      setItems(s.items);
      setTotal(o?.activity_total ?? null);
      setRequests(r.items ?? []);
      setMine(m.items ?? []);
      setError('');
    } catch (e) {
      setError(e instanceof ApiError ? `成果列表失败：${e.message}` : '成果列表失败');
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const pendingIds = new Set(
    requests.filter((r) => r.status === 'pending').map((r) => r.showcase_id),
  );

  async function submitDeletion() {
    if (!target) return;
    setBusy(true);
    try {
      const res = await showcaseDeletionApi.submit(target.id, reason.trim());
      message.success(res.message || '删除申请已提交');
      setTarget(null);
      setReason('');
      await load();
    } catch (e) {
      message.error(e instanceof Error ? e.message : '提交失败');
    } finally {
      setBusy(false);
    }
  }

  async function submitPublish() {
    if (!publishTitle.trim()) return;
    setBusy(true);
    try {
      await studentShowcasesApi.publish({
        title: publishTitle.trim(),
        summary: publishSummary.trim() || undefined,
        content: publishContent.trim() || undefined,
      });
      message.success('成果已发布（免审生效，校内可见）');
      setPublishOpen(false);
      setPublishTitle('');
      setPublishSummary('');
      setPublishContent('');
      await load();
    } catch (e) {
      message.error(e instanceof Error ? e.message : '发布失败');
    } finally {
      setBusy(false);
    }
  }

  if (error) return <EmptyState text={error} kind="image" />;

  return (
    <div className="stack">
      <h1 className="page-title">成果</h1>
      {total !== null ? <p className="meta">累计开展活动 {total} 次（系统统计，非展示数字墙）</p> : null}

      <Alert
        type="info"
        showIcon
        message="成果可以直接发布，删除需要审核"
        description="为避免误删已归档的实验成果，删除请先提交申请；老师、实验员或管理员审核通过后成果才会移入回收站（仍可恢复）。"
      />

      {requests.length > 0 ? (
        <Card size="small" title="我的删除申请">
          <div className="stack">
            {requests.map((r) => (
              <div key={r.id} style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
                <strong>{r.showcase_title || '（成果已删除）'}</strong>
                <Tag color={STATUS_META[r.status]?.color ?? 'default'}>
                  {STATUS_META[r.status]?.text ?? r.status}
                </Tag>
                {r.review_note ? <span className="meta">审核意见：{r.review_note}</span> : null}
                <span className="meta">{new Date(r.created_at).toLocaleString('zh-CN', { hour12: false })}</span>
              </div>
            ))}
          </div>
        </Card>
      ) : null}

      <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
        <Button type="primary" onClick={() => setPublishOpen(true)}>
          发布我的成果
        </Button>
      </div>

      {mine.length > 0 ? (
        <Card size="small" title="我发布的成果">
          <div className="stack">
            {mine.map((s) => (
              <div key={s.id} style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
                <strong>{s.title}</strong>
                <Tag color={s.status === 'published' ? 'green' : 'gold'}>
                  {s.status === 'published' ? '已发布' : s.status === 'rejected' ? '已驳回' : '待生效'}
                </Tag>
                <Tag>{s.visibility === 'school_only' ? '校内可见' : s.visibility}</Tag>
                <span className="meta">
                  {s.published_at
                    ? new Date(s.published_at).toLocaleString('zh-CN', { hour12: false })
                    : '—'}
                </span>
              </div>
            ))}
          </div>
        </Card>
      ) : null}

      {items.length === 0 ? <EmptyState text="暂无已发布成果。" kind="image" /> : null}
      {items.map((s) => (
        <Card
          key={s.id}
          title={s.title}
          extra={
            <Space>
              {pendingIds.has(s.id) ? <Tag color="gold">删除申请待审核</Tag> : null}
              <Button
                size="small"
                danger
                disabled={pendingIds.has(s.id)}
                onClick={() => {
                  setTarget(s);
                  setReason('');
                }}
              >
                申请删除
              </Button>
            </Space>
          }
        >
          <p>{s.summary}</p>
        </Card>
      ))}

      <Modal
        title={`申请删除成果：${target?.title ?? ''}`}
        open={target !== null}
        onCancel={() => setTarget(null)}
        onOk={() => void submitDeletion()}
        okText="提交删除申请"
        okButtonProps={{ danger: true, loading: busy }}
        destroyOnClose
      >
        <p className="meta">提交后成果仍会正常展示，直到老师 / 实验员 / 管理员审核通过。</p>
        <Input.TextArea
          rows={4}
          maxLength={1000}
          showCount
          placeholder="请说明删除原因，例如：内容有误、涉及未授权肖像、重复发布等"
          value={reason}
          onChange={(e) => setReason(e.target.value)}
        />
      </Modal>

      <Modal
        title="发布我的成果"
        open={publishOpen}
        onCancel={() => setPublishOpen(false)}
        onOk={() => void submitPublish()}
        okText="发布"
        okButtonProps={{ loading: busy, disabled: !publishTitle.trim() }}
        destroyOnClose
      >
        <p className="meta">
          发布免审，提交后立即生效；成果默认仅校内可见，如需公开展示由老师在后台调整。
          如需删除已发布的成果，请在卡片上提交删除申请。
        </p>
        <div className="stack">
          <Input
            maxLength={120}
            showCount
            placeholder="成果标题，例如：自制简易光谱仪与色散实验"
            value={publishTitle}
            onChange={(e) => setPublishTitle(e.target.value)}
          />
          <Input
            maxLength={2000}
            showCount
            placeholder="一句话摘要（选填）"
            value={publishSummary}
            onChange={(e) => setPublishSummary(e.target.value)}
          />
          <Input.TextArea
            rows={5}
            maxLength={20000}
            showCount
            placeholder="成果正文：做了什么、用了什么器材、得到了什么结论"
            value={publishContent}
            onChange={(e) => setPublishContent(e.target.value)}
          />
        </div>
      </Modal>
    </div>
  );
}
