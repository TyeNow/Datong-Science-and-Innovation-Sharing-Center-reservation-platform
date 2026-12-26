import { Button, Modal, Select, Table, Tag, message } from 'antd';
import { useEffect, useMemo, useState } from 'react';
import { EmptyState } from '../../components/EmptyState';
import { recycleBinApi, type RecycleItem } from '../../services/recycle-bin';

/**
 * V2.2 · 回收站（C4）
 * 所有 V1 记录的软删都会带整行快照进这里，管理员可一键恢复。
 * 学生不可见（角色由接口约束）。
 */
export function AdminRecycleBinPage() {
  const [items, setItems] = useState<RecycleItem[]>([]);
  const [modules, setModules] = useState<Array<{ key: string; label: string }>>([]);
  const [module, setModule] = useState<string>();
  const [loading, setLoading] = useState(false);
  const [retentionDays, setRetentionDays] = useState<number | null>(null);

  async function load() {
    setLoading(true);
    try {
      const r = await recycleBinApi.list(module);
      setItems(r.items);
      setModules(r.modules);
      if (typeof r.retention_days === 'number') setRetentionDays(r.retention_days);
    } catch {
      message.error('回收站加载失败');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [module]);

  const labels = useMemo(() => new Map(modules.map((m) => [m.key, m.label])), [modules]);

  return (
    <div className="stack">
      <h1 className="page-title">回收站</h1>
      <p className="meta">
        删除的记录会先保留整行快照，可在此一键恢复。已审核通过的记录需先撤销审核才能删除。
        {retentionDays ? `快照保留 ${retentionDays} 天，超期后由定时任务清理，届时不再可恢复。` : ''}
      </p>
      <div className="row" style={{ gap: 8, marginBottom: 12 }}>
        <Select
          allowClear
          style={{ width: 200 }}
          placeholder="按记录类型筛选"
          value={module}
          onChange={setModule}
          options={modules.map((m) => ({ value: m.key, label: m.label }))}
        />
        <Button onClick={() => void load()}>刷新</Button>
      </div>
      {items.length === 0 ? (
        <EmptyState text="回收站是空的。" />
      ) : (
        <Table
          rowKey="id"
          loading={loading}
          dataSource={items}
          scroll={{ x: 720 }}
          pagination={{ pageSize: 20, showSizeChanger: false }}
          columns={[
            {
              title: '类型',
              dataIndex: 'module',
              width: 130,
              render: (v: string) => <Tag color="blue">{labels.get(v) ?? v}</Tag>,
            },
            { title: '标题', dataIndex: 'title', ellipsis: true },
            {
              title: '删除人',
              dataIndex: 'actor_name',
              width: 120,
              render: (v: string) => v || '—',
            },
            {
              title: '删除时间',
              dataIndex: 'deleted_at',
              width: 180,
              render: (v: string) => (v ? new Date(v).toLocaleString('zh-CN') : '—'),
            },
            {
              title: '可恢复至',
              dataIndex: 'expires_at',
              width: 150,
              render: (v: string | null | undefined) =>
                v ? new Date(v).toLocaleDateString('zh-CN') : '—',
            },
            {
              title: '操作',
              width: 110,
              render: (_, r) => (
                <Button
                  size="small"
                  onClick={() =>
                    Modal.confirm({
                      title: '恢复这条记录？',
                      content: '恢复后该记录会重新出现在原列表中。',
                      okText: '恢复',
                      cancelText: '取消',
                      onOk: async () => {
                        try {
                          await recycleBinApi.restore(r.id);
                          message.success('已恢复');
                          await load();
                        } catch (e) {
                          message.error(e instanceof Error ? e.message : '恢复失败');
                        }
                      },
                    })
                  }
                >
                  恢复
                </Button>
              ),
            },
          ]}
        />
      )}
    </div>
  );
}
