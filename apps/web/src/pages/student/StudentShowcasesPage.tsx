import { Alert, Button, Card, Input, Modal, Space, Tag, message } from 'antd';
import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { EmptyState } from '../../components/EmptyState';
import { ApiError } from '../../lib/http';
import {
  publicRequestColor,
  publicRequestLabel,
} from '../../lib/showcase-public';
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
 * 学生端「成果」：V2.6.8 口径（F 组 / 公开申请链路）
 *  - 学生不再自助发布成果，成果由教师 / 管理员在后台创建并指定归属；
 *  - 学生只能查看、申请公开、申请删除，旧 URL /student/showcases 继续可用；
 *  - 已产生的成果数据全部保留；
 *  - **成果发布后只在「我的成果」页可见**（/student/my-showcases），
 *    首页成果墙是另一批数据；想公开要在「我的成果」里勾选申请，等老师 / 管理员审核；
 *  - **只有删除要提交申请**，由老师 / 实验员 / 管理员审核通过后才真正删除；
 *  - V2 成长档案里的成果佐证链不受影响。
 */
export function StudentShowcasesPage() {
  const navigate = useNavigate();
  const [items, setItems] = useState<Showcase[]>([]);
  const [total, setTotal] = useState<number | null>(null);
  const [error, setError] = useState('');
  const [requests, setRequests] = useState<ShowcaseDeletionRequest[]>([]);
  const [target, setTarget] = useState<Showcase | null>(null);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [mine, setMine] = useState<Showcase[]>([]);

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

  if (error) return <EmptyState text={error} kind="image" />;

  return (
    <div className="stack">
      <h1 className="page-title">成果</h1>
      {total !== null ? <p className="meta">累计开展活动 {total} 次（系统统计，非展示数字墙）</p> : null}

      <Alert
        type="info"
        showIcon
        message="成果由老师或管理员发布，公开与删除都要走审核"
        description="你名下的成果由老师或管理员在后台创建；想公开到成果墙，请在「我的成果」里勾选申请公开，由老师或管理员审核。为避免误删已归档的实验成果，删除请先提交申请；老师、实验员或管理员审核通过后成果才会移入回收站（仍可恢复）。"
      />
      <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10 }}>
        <Button onClick={() => navigate('/student/my-showcases')}>去我的成果</Button>
      </div>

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

      {mine.length > 0 ? (
        <Card size="small" title="我发布的成果">
          <div className="stack">
            {mine.map((s) => (
              <div key={s.id} style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
                <strong>{s.title}</strong>
                <Tag color={s.status === 'published' ? 'green' : 'gold'}>
                  {s.status === 'published' ? '已公开' : s.status === 'rejected' ? '已驳回' : '未公开'}
                </Tag>
                <Tag color={publicRequestColor(s.public_request)}>
                  {publicRequestLabel(s.public_request)}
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

    </div>
  );
}
