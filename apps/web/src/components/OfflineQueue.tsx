import { Alert, Badge, Button, List, Popover, Space, Tag, message } from 'antd';
import { useEffect, useState } from 'react';
import { CloudUploadOutlined } from '../icons';
import {
  type FlushResult,
  useOfflineQueue,
} from '../services/offline-queue';

/** H4 · 工作台顶栏的待补传条数（无待补传时不占位）。 */
export function OfflineBadge() {
  const { items, count, photos, busy, flush } = useOfflineQueue();
  const total = count + photos;
  if (total === 0) return null;
  const content = (
    <div style={{ maxWidth: 320 }}>
      <p style={{ margin: '0 0 8px' }}>
        以下现场记录暂存于本机，联网后将自动补传{photos > 0 ? `（含 ${photos} 张现场照片）` : ''}：
      </p>
      <List
        size="small"
        dataSource={items.slice(0, 6)}
        renderItem={(it) => (
          <List.Item>
            <span>{it.label}</span>
            <span className="meta">{new Date(it.created_at).toLocaleString('zh-CN', { hour12: false })}</span>
          </List.Item>
        )}
      />
      <Button size="small" type="primary" loading={busy} onClick={() => void flush()}>
        立即补传
      </Button>
    </div>
  );
  return (
    <Popover content={content} title="弱网现场模式" trigger="click">
      <Badge count={total} size="small" offset={[2, -2]}>
        <Tag color="orange" style={{ cursor: 'pointer', margin: 0 }}>
          <CloudUploadOutlined /> 待补传 {total} 条
        </Tag>
      </Badge>
    </Popover>
  );
}

/** H4 · 实验会话面板里的完整待补传面板。 */
export function OfflineBar() {
  const { count, photos, busy, flush, clear } = useOfflineQueue();
  const [result, setResult] = useState<FlushResult | null>(null);
  const [online, setOnline] = useState(() => navigator.onLine);

  useEffect(() => {
    const on = () => setOnline(true);
    const off = () => setOnline(false);
    window.addEventListener('online', on);
    window.addEventListener('offline', off);
    return () => {
      window.removeEventListener('online', on);
      window.removeEventListener('offline', off);
    };
  }, []);

  async function doFlush() {
    const r = await flush();
    setResult(r);
    if (r.sent > 0) message.success(`已补传 ${r.sent} 条现场记录`);
    if (r.failed > 0) message.warning(`有 ${r.failed} 条补传失败，请查看说明`);
  }

  if (count === 0 && photos === 0 && !result) return null;

  return (
    <Alert
      type={online ? 'info' : 'warning'}
      showIcon
      style={{ marginBottom: 12 }}
      message={
        <Space wrap>
          <strong>弱网现场模式</strong>
          <Tag color={online ? 'green' : 'red'}>{online ? '网络已恢复' : '当前离线'}</Tag>
          <span>待补传 {count} 条记录 / {photos} 张照片</span>
        </Space>
      }
      description={
        <div>
          <p className="meta" style={{ margin: '2px 0 6px' }}>
            签到码、文字记录与现场照片都会先存在本机（照片存 IndexedDB，刷新不丢）。
            恢复网络后先上传照片拿到 key，再把 keys 一起随签到提交入档；照片不会在没签到的情况下单独上传。
          </p>
          {result?.messages.length ? (
            <ul className="meta" style={{ margin: '2px 0 6px', paddingLeft: 18 }}>
              {result.messages.slice(0, 6).map((m) => <li key={m}>{m}</li>)}
            </ul>
          ) : null}
          <Space wrap>
            <Button size="small" type="primary" loading={busy} onClick={() => void doFlush()}>
              立即补传
            </Button>
            {count > 0 || photos > 0 ? (
              <Button size="small" danger onClick={clear}>清空暂存</Button>
            ) : null}
          </Space>
        </div>
      }
    />
  );
}
