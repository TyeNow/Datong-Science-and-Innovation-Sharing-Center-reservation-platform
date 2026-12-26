import { Button, Card, Input, Modal, Popconfirm, Segmented, Space, Table, Tag, message } from 'antd';
import { useCallback, useEffect, useState } from 'react';
import {
  showcaseDeletionApi,
  type ShowcaseDeletionRequest,
} from '../../services/showcase-deletions';
import { useNavigate } from 'react-router-dom';
import { getUser } from '../../stores/session';

const STATUS_META: Record<string, { text: string; color: string }> = {
  pending: { text: '待审核', color: 'gold' },
  approved: { text: '已通过', color: 'green' },
  rejected: { text: '已驳回', color: 'red' },
};

/** 成果删除申请审核：老师 / 实验员 / 管理员任一可审（F6）。 */
export function AdminShowcaseDeletionsPage() {
  const navigate = useNavigate();
  const [status, setStatus] = useState<string>('pending');
  const [items, setItems] = useState<ShowcaseDeletionRequest[]>([]);
  const [loading, setLoading] = useState(false);
  const [rejectTarget, setRejectTarget] = useState<ShowcaseDeletionRequest | null>(null);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await showcaseDeletionApi.list(status === 'all' ? {} : { status });
      setItems(res.items ?? []);
    } catch (e) {
      message.error(e instanceof Error ? e.message : '加载失败');
    } finally {
      setLoading(false);
    }
  }, [status]);

  useEffect(() => {
    void load();
  }, [load]);

  async function review(id: string, action: 'approve' | 'reject', reviewNote = '') {
    setBusy(true);
    try {
      const res = await showcaseDeletionApi.review(id, action, reviewNote);
      message.success(res.message || '审核完成');
      setRejectTarget(null);
      setNote('');
      await load();
    } catch (e) {
      message.error(e instanceof Error ? e.message : '审核失败');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="stack">
      <h1 className="page-title">成果删除审核</h1>
      <Card size="small">
        <Space wrap style={{ marginBottom: 12 }}>
          <Segmented
            value={status}
            onChange={(v) => setStatus(String(v))}
            options={[
              { label: '待审核', value: 'pending' },
              { label: '已通过', value: 'approved' },
              { label: '已驳回', value: 'rejected' },
              { label: '全部', value: 'all' },
            ]}
          />
          <Button size="small" onClick={() => void load()}>刷新</Button>
          <Button
            size="small"
            type="link"
            onClick={() => {
              // 这个页面教师和管理员共用：教师跳管理端回收站会被角色守卫挡到登录页。
              // 按当前登录角色落到各自的回收站。
              const role = getUser()?.role;
              navigate(role === 'teacher' ? '/teacher/recycle-bin' : '/admin/recycle-bin');
            }}
          >
            去回收站恢复
          </Button>
        </Space>
        <Table
          rowKey="id"
          size="small"
          loading={loading}
          dataSource={items}
          pagination={{ pageSize: 10, showSizeChanger: false }}
          columns={[
            { title: '成果', dataIndex: 'showcase_title', key: 'title', width: 220 },
            {
              title: '申请人', key: 'requester', width: 150,
              render: (_: unknown, r: ShowcaseDeletionRequest) =>
                `${r.requester_name}${r.requester_class ? ` · ${r.requester_class}` : ''}`,
            },
            { title: '删除理由', dataIndex: 'reason', key: 'reason', render: (v: string | null) => v || '—' },
            {
              title: '状态', dataIndex: 'status', key: 'status', width: 100,
              render: (v: string) => (
                <Tag color={STATUS_META[v]?.color ?? 'default'}>{STATUS_META[v]?.text ?? v}</Tag>
              ),
            },
            {
              title: '提交时间', dataIndex: 'created_at', key: 'created_at', width: 160,
              render: (v: string) => (v ? new Date(v).toLocaleString('zh-CN', { hour12: false }) : '—'),
            },
            {
              title: '审核', key: 'review', width: 180,
              render: (_: unknown, r: ShowcaseDeletionRequest) =>
                r.status === 'pending' ? (
                  <Space size={4}>
                    <Popconfirm
                      title="通过后将软删该成果"
                      description="成果会移入回收站，可随时恢复。删除前快照与审计日志会一并写入。"
                      okText="确认通过"
                      okButtonProps={{ danger: true }}
                      onConfirm={() => void review(r.id, 'approve')}
                    >
                      <Button size="small" type="link" danger loading={busy}>通过</Button>
                    </Popconfirm>
                    <Button
                      size="small"
                      type="link"
                      onClick={() => {
                        setRejectTarget(r);
                        setNote('');
                      }}
                    >
                      驳回
                    </Button>
                  </Space>
                ) : (
                  <span className="meta">
                    {r.reviewer_name || '—'}{r.review_note ? `：${r.review_note}` : ''}
                  </span>
                ),
            },
          ]}
        />
      </Card>

      <Modal
        title={`驳回删除申请：${rejectTarget?.showcase_title ?? ''}`}
        open={rejectTarget !== null}
        onCancel={() => setRejectTarget(null)}
        onOk={() => rejectTarget && void review(rejectTarget.id, 'reject', note)}
        okText="确认驳回"
        confirmLoading={busy}
        destroyOnClose
      >
        <p className="meta">驳回后成果继续正常展示，申请人会看到审核意见。</p>
        <Input.TextArea
          rows={3}
          maxLength={1000}
          placeholder="驳回理由，例如：内容无误、已获授权，不予删除"
          value={note}
          onChange={(e) => setNote(e.target.value)}
        />
      </Modal>
    </div>
  );
}
