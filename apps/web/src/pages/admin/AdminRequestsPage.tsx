import { Button, Modal, Select, Space, Table, message } from 'antd';
import { BatchBar } from '../../components/BatchBar';
import { batchDeleteRecords } from '../../services/recycle-bin';
import { useEffect, useState } from 'react';
import { EmptyState } from '../../components/EmptyState';
import { ApiError } from '../../lib/http';
import { RejectDrawer } from '../../components/RejectDrawer';
import { StatusBadge } from '../../components/StatusBadge';
import { MISSING_REASON, rejectReasonLabel } from '../../lib/status';
import { requestsApi } from '../../services/resources';
import type { ExperimentRequest, RejectReasonType } from '../../types/api';

const STATUS_OPTIONS = [
  { value: '', label: '全部状态' },
  { value: 'pending', label: '待审' },
  { value: 'approved', label: '已通过' },
  { value: 'rejected', label: '已驳回' },
  { value: 'withdrawn', label: '已撤回' },
];

/**
 * 管理员「学生申请」。
 *
 * V2.4.30：审核与删除都要能单独操作一条记录。
 * 之前「操作」列只在待审状态出现，已驳回 / 已撤回的记录只能靠批量勾选删除，
 * 后台清理历史申请时很不顺手；现在每一行都有「删除记录」，
 * 且申请单任意状态都可删（软删 + 快照，回收站可恢复）。
 */
export function AdminRequestsPage() {
  const [items, setItems] = useState<ExperimentRequest[]>([]);
  const [error, setError] = useState('');
  const [target, setTarget] = useState<ExperimentRequest | null>(null);
  const [selected, setSelected] = useState<string[]>([]);
  const [statusFilter, setStatusFilter] = useState('');

  async function load() {
    try {
      const page = await requestsApi.list({ page: 1, limit: 100 });
      const sorted = [...page.items].sort((a, b) => Number(b.sla_overdue) - Number(a.sla_overdue));
      setItems(sorted);
      setError('');
    } catch (e) {
      setError(e instanceof ApiError ? `列表加载失败：${e.message}` : '列表加载失败，请检查网络后重试');
    }
  }

  useEffect(() => {
    void load();
  }, []);

  async function reject(reason_code: RejectReasonType, reason_detail: string) {
    if (!target) return;
    try {
      await requestsApi.reject(target.id, reason_code, reason_detail);
      message.success('已驳回，申请人会收到通知');
      setTarget(null);
      await load();
    } catch (e) {
      message.error(e instanceof Error ? e.message : '驳回失败，请稍后重试');
    }
  }

  /** 单条删除：与批量删除走同一回收站入口，保证快照与审计一致。 */
  async function removeOne(r: ExperimentRequest) {
    const confirmed = await new Promise<boolean>((resolve) => {
      Modal.confirm({
        title: `删除申请「${r.title}」？`,
        content: '删除后移入回收站，管理员可随时恢复；已生成的预约与成长档案不受影响。',
        okText: '确认删除',
        okButtonProps: { danger: true },
        cancelText: '取消',
        onOk: () => resolve(true),
        onCancel: () => resolve(false),
      });
    });
    if (!confirmed) return;
    try {
      const res = await batchDeleteRecords('experiment_requests', [r.id]);
      const skipped = res.skipped ?? [];
      if (res.deleted) {
        message.success('申请记录已删除，可在「回收站」恢复');
      } else {
        message.warning(skipped[0]?.reason ?? '该记录暂时无法删除');
      }
      setSelected((prev) => prev.filter((x) => x !== r.id));
      await load();
    } catch (e) {
      message.error(e instanceof Error ? e.message : '删除失败');
    }
  }

  const shown = statusFilter ? items.filter((x) => x.status === statusFilter) : items;

  return (
    <div className="stack">
      <div className="row" style={{ alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
        <h1 className="page-title" style={{ margin: 0 }}>学生申请</h1>
        <Select
          value={statusFilter}
          style={{ width: 130 }}
          onChange={setStatusFilter}
          options={STATUS_OPTIONS}
        />
      </div>
      {error ? (
        <EmptyState text={error} action={{ label: '重新加载', onClick: () => void load() }} />
      ) : items.length === 0 ? (
        <EmptyState text="还没有学生申请记录。" />
      ) : (
        <>
          <BatchBar
            count={selected.length}
            actions={[{ key: 'delete', label: '批量删除', danger: true, confirm: '删除后可在「回收站」恢复；任意状态的申请都可删除。' }]}
            onRun={() => batchDeleteRecords('experiment_requests', selected)}
            onDone={() => { setSelected([]); void load(); }}
          />
          <Table
            scroll={{ x: 1020 }}
            rowKey="id"
            dataSource={shown}
            rowSelection={{ selectedRowKeys: selected, onChange: (k) => setSelected(k as string[]) }}
            pagination={false}
            columns={[
              { title: '申请人', dataIndex: 'user_name', width: 90, render: (v: string | null) => v || '—' },
              {
                title: '班级 / 教研组',
                dataIndex: 'class_or_group',
                width: 110,
                render: (v: string | null) => v || '—',
              },
              { title: '课题', dataIndex: 'title', width: 200 },
              {
                title: '截止',
                width: 200,
                render: (_, r) => (
                  <span>
                    {String(r.due_at).slice(0, 10)} 截止 · 2 个工作日内 {r.sla_overdue ? '（已超期）' : ''}
                  </span>
                ),
              },
              {
                title: '状态',
                render: (_, r) => <StatusBadge status={r.status} reasonType={r.reason_type} />,
              },
              {
                title: '原因',
                render: (_, r) =>
                  r.status === 'rejected'
                    ? [
                        rejectReasonLabel(r.reject_reason_code ?? r.reason_type),
                        r.reject_reason_detail,
                      ]
                        .filter(Boolean)
                        .join('：') || MISSING_REASON
                    : null,
              },
              {
                title: '操作',
                width: 240,
                render: (_, r) => (
                  <Space wrap>
                    {r.status === 'pending' ? (
                      <>
                        <Button
                          className="touch"
                          type="primary"
                          onClick={async () => {
                            try {
                              await requestsApi.approve(r.id);
                              message.success('已通过');
                              await load();
                            } catch (e) {
                              message.error(e instanceof Error ? e.message : '操作失败');
                            }
                          }}
                        >
                          通过
                        </Button>
                        <Button className="touch" danger onClick={() => setTarget(r)}>
                          驳回
                        </Button>
                      </>
                    ) : null}
                    <Button className="touch" danger onClick={() => void removeOne(r)}>
                      删除记录
                    </Button>
                  </Space>
                ),
              },
            ]}
          />
        </>
      )}
      <RejectDrawer
        open={!!target}
        onClose={() => setTarget(null)}
        onSubmit={({ reason_code, reason_detail }) => reject(reason_code, reason_detail)}
      />
    </div>
  );
}
