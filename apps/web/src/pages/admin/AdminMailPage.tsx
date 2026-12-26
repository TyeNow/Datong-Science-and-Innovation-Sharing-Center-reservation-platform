import { useCallback, useEffect, useState } from 'react';
import { Button, Card, Empty, Space, Table, Tag, Typography, message } from 'antd';
import { ReloadOutlined, SendOutlined } from '../../icons';
import { mailApi, type EmailDeliveryRow } from '../../services/mail';

/**
 * V2.1 · 邮件投递记录（管理员）
 *
 * 回答一个具体问题："这封通知到底发出去了没有？"
 * 站内信看不到送达情况，管理员必须能查邮件侧的投递留痕。
 */
export function AdminMailPage() {
  const [rows, setRows] = useState<EmailDeliveryRow[]>([]);
  const [summary, setSummary] = useState<{ status: string; count: number }[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const d = await mailApi.deliveries();
      setRows(d.items);
      setSummary(d.summary);
    } catch {
      /* 保持空列表 */
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const retry = async (id: string) => {
    setBusyId(id);
    try {
      const r = await mailApi.retry(id);
      if (r.ok) message.success('已重新发送');
      else message.warning(r.message || '重发未成功');
      await load();
    } catch (e) {
      message.error(e instanceof Error ? e.message : '重发失败');
    } finally {
      setBusyId('');
    }
  };

  const statusTag = (s: string) => {
    if (s === 'sent') return <Tag color="green">已发送</Tag>;
    if (s === 'failed') return <Tag color="red">发送失败</Tag>;
    return <Tag>已跳过</Tag>;
  };

  const columns = [
    {
      title: '收件人',
      dataIndex: 'recipient',
      key: 'recipient',
      render: (v: string, r: EmailDeliveryRow) => (
        <div>
          <div>{v}</div>
          {r.user ? (
            <div className="meta">
              {r.user.name} · {r.user.principal}
            </div>
          ) : (
            <div className="meta">（非系统账号）</div>
          )}
        </div>
      ),
    },
    {
      title: '主题',
      dataIndex: 'subject',
      key: 'subject',
      render: (v: string, r: EmailDeliveryRow) => (
        <div>
          <div>{v}</div>
          {r.error ? (
            <div className="meta" style={{ color: 'var(--rp-danger)' }}>
              {r.error.slice(0, 120)}
            </div>
          ) : null}
        </div>
      ),
    },
    {
      title: '状态',
      dataIndex: 'status',
      key: 'status',
      width: 110,
      render: (v: string) => statusTag(v),
    },
    {
      title: '时间',
      dataIndex: 'sent_at',
      key: 'sent_at',
      width: 170,
      render: (v: string) => new Date(v).toLocaleString('zh-CN'),
    },
    {
      title: '操作',
      key: 'op',
      width: 100,
      render: (_: unknown, r: EmailDeliveryRow) =>
        r.status === 'failed' ? (
          <Button
            size="small"
            icon={<SendOutlined />}
            loading={busyId === r.id}
            onClick={() => void retry(r.id)}
          >
            重发
          </Button>
        ) : (
          <span className="meta">—</span>
        ),
    },
  ];

  return (
    <div className="page-stack">
      <div className="page-head">
        <h1 className="page-title">邮件投递记录</h1>
        <Button icon={<ReloadOutlined />} onClick={() => void load()}>
          刷新
        </Button>
      </div>

      <Space wrap>
        {summary.length === 0 ? (
          <Tag>暂无投递记录</Tag>
        ) : (
          summary.map((s) => (
            <Tag key={s.status} color={s.status === 'sent' ? 'green' : s.status === 'failed' ? 'red' : 'default'}>
              {s.status === 'sent' ? '已发送' : s.status === 'failed' ? '发送失败' : '已跳过'} {s.count}
            </Tag>
          ))
        )}
      </Space>

      <Card className="surface">
        <Table
          rowKey="id"
          size="small"
          loading={loading}
          columns={columns}
          dataSource={rows}
          pagination={{ pageSize: 20, showSizeChanger: false }}
          locale={{
            emptyText: (
              <Empty image={Empty.PRESENTED_IMAGE_SIMPLE}>
                <Typography.Text type="secondary">
                  还没有邮件投递记录。用户在「账号设置」里绑定邮箱并开启通知后，这里会出现记录。
                </Typography.Text>
              </Empty>
            ),
          }}
        />
      </Card>
    </div>
  );
}
