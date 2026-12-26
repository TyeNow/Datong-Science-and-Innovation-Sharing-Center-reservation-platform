import { Alert, Button, Card, Input, Modal, Tag, message } from 'antd';
import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { EmptyState } from '../../components/EmptyState';
import { ApiError } from '../../lib/http';
import {
  publicRequestColor,
  publicRequestLabel,
} from '../../lib/showcase-public';
import { showcaseStatusText, visibilityText } from '../../lib/showcase-scope';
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
 *
 * V2.9.9 · 按角色收敛浏览层级：
 *  - 学生只看得到「我的成果」（本人），自己的成果可点进详情；
 *  - 下方「公开成果」是首页成果墙那一批（管理员发布、已公开）的只读浏览，
 *    学生不能在此查看别人的非公开成果，也不能在此对别人的成果做任何操作；
 *  - 删除申请仍走审核流，入口保持原样。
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
        message="学生的成果只在这里看得到：本人可查看全部，公开与删除都要走审核"
        description="你名下的成果由老师或管理员在后台创建，与首页成果墙是两份数据；想公开到成果墙，请在「我的成果」里点「申请公开」，由老师或管理员审核。为避免误删已归档的实验成果，删除请先提交申请；老师、实验员或管理员审核通过后成果才会移入回收站（仍可恢复）。"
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
        <Card size="small" title="我的成果（只看自己）">
          <div className="stack">
            {mine.map((s) => (
              <div key={s.id} style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
                <Button
                  type="link"
                  size="small"
                  style={{ padding: 0, height: 'auto' }}
                  onClick={() => navigate(`/showcase/${s.id}`)}
                >
                  {s.title}
                </Button>
                <Tag color={s.status === 'published' ? 'green' : 'gold'}>
                  {showcaseStatusText(s.status)}
                </Tag>
                <Tag color={publicRequestColor(s.public_request)}>
                  {publicRequestLabel(s.public_request)}
                </Tag>
                <Tag>{visibilityText(s.visibility)}</Tag>
                <span className="meta">
                  {s.published_at
                    ? new Date(s.published_at).toLocaleString('zh-CN', { hour12: false })
                    : '—'}
                </span>
                {pendingIds.has(s.id) ? (
                  <Tag color="gold">删除申请待审核</Tag>
                ) : (
                  <Button
                    size="small"
                    danger
                    style={{ marginLeft: 'auto' }}
                    onClick={() => {
                      setTarget(s);
                      setReason('');
                    }}
                  >
                    申请删除
                  </Button>
                )}
              </div>
            ))}
          </div>
        </Card>
      ) : null}

      <h2 className="section-title" style={{ fontSize: 16, margin: '8px 0' }}>
        公开成果墙
      </h2>
      <p className="meta" style={{ marginTop: 0 }}>
        这一块是首页成果墙的公开成果（管理员发布、已公开），所有人都能看，只能浏览，不能在这里操作。
      </p>
      {items.length === 0 ? <EmptyState text="暂无已发布成果。" kind="image" /> : null}
      {items.map((s) => {
        // V2.9.9：公开成果墙是别人的（管理员发布）成果，学生只能浏览。
        // 只有本人名下的成果（作者是自己）才给「申请删除」入口 —— 别人的成果
        // 连申请都不该提，后端也不会允许（删除申请只接受本人成果）。
        const isMine = mine.some((m) => m.id === s.id);
        return (
          <Card
            key={s.id}
            data-mine={isMine ? '1' : undefined}
            title={
              <Button
                type="link"
                size="small"
                style={{ padding: 0, height: 'auto', fontWeight: 600 }}
                onClick={() => navigate(`/showcase/${s.id}`)}
              >
                {s.title}
              </Button>
            }
            extra={
              isMine ? (
                pendingIds.has(s.id) ? (
                  <Tag color="gold">删除申请待审核</Tag>
                ) : (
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
                )
              ) : (
                <Tag>仅浏览</Tag>
              )
            }
          >
            <p>{s.summary}</p>
          </Card>
        );
      })}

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
