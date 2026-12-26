import { Button, Card, Popconfirm, Segmented, Space, Table, Tag, message } from 'antd';
import { useCallback, useEffect, useState } from 'react';
import { recycleBinApi, type RecycleItem, type RecycleModule } from '../../services/recycle-bin';

/**
 * V2.6.8 · 教师回收站
 *
 * 教师只处理自己删除的记录；完整保留期内都可恢复。
 * 管理员仍看全量，学生仍只处理自己删除且 7 天内的记录。
 */
export function TeacherRecycleBinPage() {
  const [items, setItems] = useState<RecycleItem[]>([]);
  const [modules, setModules] = useState<RecycleModule[]>([]);
  const [module, setModule] = useState<string>('');
  const [loading, setLoading] = useState(false);
  const [retentionDays, setRetentionDays] = useState<number | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await recycleBinApi.list(module || undefined);
      setItems(res.items ?? []);
      setModules(res.modules ?? []);
      if (typeof res.retention_days === 'number') setRetentionDays(res.retention_days);
    } catch (e) {
      message.error(e instanceof Error ? e.message : '加载失败');
    } finally {
      setLoading(false);
    }
  }, [module]);

  useEffect(() => {
    void load();
  }, [load]);

  async function restore(id: string) {
    try {
      await recycleBinApi.restore(id);
      message.success('已恢复，记录回到原列表');
      await load();
    } catch (e) {
      message.error(e instanceof Error ? e.message : '恢复失败');
    }
  }

  return (
    <div className="stack">
      <h1 className="page-title">回收站</h1>
      <Card size="small">
        <p className="meta" style={{ marginTop: 0 }}>
          这里只显示你自己删除过的记录，可以在快照保留期内恢复。
          {retentionDays ? `快照保留 ${retentionDays} 天，到期后由定时任务清理，届时无法再恢复。` : ''}
        </p>
        <Space wrap style={{ marginBottom: 12 }}>
          <Segmented
            className="recycle-module-segmented"
            value={module || 'all'}
            onChange={(v) => setModule(String(v) === 'all' ? '' : String(v))}
            options={[
              { label: '全部', value: 'all' },
              ...modules.map((m) => ({ label: m.label, value: m.key })),
            ]}
          />
          <Button size="small" onClick={() => void load()}>刷新</Button>
        </Space>
        <Table
          rowKey="id"
          size="small"
          loading={loading}
          dataSource={items}
          pagination={{ pageSize: 10, showSizeChanger: false }}
          locale={{ emptyText: '你还没有删除过记录' }}
          columns={[
            {
              title: '类型', dataIndex: 'module', key: 'module', width: 140,
              render: (v: string) => (
                <Tag color="blue">{modules.find((m) => m.key === v)?.label ?? v}</Tag>
              ),
            },
            { title: '内容', dataIndex: 'title', key: 'title' },
            {
              title: '删除时间', dataIndex: 'deleted_at', key: 'deleted_at', width: 180,
              render: (v: string) => (v ? new Date(v).toLocaleString('zh-CN', { hour12: false }) : '—'),
            },
            {
              title: '可恢复至', dataIndex: 'expires_at', key: 'expires_at', width: 150,
              render: (v: string | null | undefined) =>
                v ? new Date(v).toLocaleDateString('zh-CN') : '—',
            },
            {
              title: '操作', key: 'op', width: 110,
              render: (_: unknown, r: RecycleItem) => (
                <Popconfirm
                  title="恢复这条记录？"
                  description="恢复后它会回到原来的列表，状态保持删除前的状态。"
                  okText="确认恢复"
                  onConfirm={() => void restore(r.id)}
                >
                  <Button size="small" type="link">恢复</Button>
                </Popconfirm>
              ),
            },
          ]}
        />
      </Card>
    </div>
  );
}
