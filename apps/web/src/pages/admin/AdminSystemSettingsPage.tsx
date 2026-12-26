import { Alert, Button, Card, Descriptions, Input, Modal, Space, Switch, Tag, Typography, message } from 'antd';
import { useEffect, useState } from 'react';
import { systemSettingsApi } from '../../services/resources';
import type { SystemSettingsOverview } from '../../types/api';

/**
 * 管理员「系统设置」。
 *
 * 三块内容，对应三类运维动作：
 *   1) 维护模式 —— 开关一开，普通用户访问任何接口都被挡在门外（503 + 公告），
 *      管理员不受影响（否则开了就关不掉）。
 *   2) 重启服务 —— 只重启 web 与 api 两个容器，数据库在 1Panel 托管的另一个容器里，
 *      不动它。点击后不是立刻生效：API 在容器内没有 docker 客户端，
 *      只把请求写进 system_settings，由宿主上的守护脚本轮询执行。
 *      所以界面要如实显示「等待执行 → 已完成」，不能假装点完就好了。
 *   3) 运行状态 —— 版本、运行时长、内存、磁盘。只读，给管理员一个"现在什么情况"的地板。
 *
 * 所有动作都写审计日志（后端 audit-logs），谁在什么时候动了什么可以回溯。
 */

const fmtBytes = (n?: number) => {
  if (!n || n <= 0) return '—';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let v = n;
  let i = 0;
  while (v >= 1024 && i < units.length - 1) {
    v /= 1024;
    i += 1;
  }
  return `${v.toFixed(i === 0 ? 0 : 1)} ${units[i]}`;
};

const fmtUptime = (s?: number) => {
  if (!s || s < 0) return '—';
  const d = Math.floor(s / 86400);
  const h = Math.floor((s % 86400) / 3600);
  const m = Math.floor((s % 3600) / 60);
  if (d > 0) return `${d} 天 ${h} 小时`;
  if (h > 0) return `${h} 小时 ${m} 分`;
  return `${m} 分`;
};

/**
 * embedded=true 时由设置中心内联渲染：去掉页面级大标题与段前说明，
 * 只保留三块运维卡片，避免设置页里出现两个「设置」标题层级。
 */
export function AdminSystemSettingsPage({ embedded = false }: { embedded?: boolean }) {
  const [data, setData] = useState<SystemSettingsOverview | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [messageText, setMessageText] = useState('');
  const [restartOpen, setRestartOpen] = useState(false);

  const load = () => {
    setLoading(true);
    systemSettingsApi
      .overview()
      .then((d) => {
        setData(d);
        setMessageText(d.maintenance.message || '');
      })
      .catch((e) => message.error(e instanceof Error ? e.message : '系统设置加载失败'))
      .finally(() => setLoading(false));
  };

  useEffect(load, []);

  async function toggleMaintenance(enabled: boolean) {
    setSaving(true);
    try {
      await systemSettingsApi.setMaintenance({ enabled, message: messageText });
      message.success(enabled ? '已进入维护模式，普通用户将暂时无法访问' : '已退出维护模式');
      load();
    } catch (e) {
      message.error(e instanceof Error ? e.message : '切换失败');
      // 开关拨动失败要弹回去，否则界面显示的状态与实际不一致
      load();
    } finally {
      setSaving(false);
    }
  }

  async function saveMessage() {
    setSaving(true);
    try {
      await systemSettingsApi.setMaintenance({
        enabled: data?.maintenance.enabled ?? false,
        message: messageText,
      });
      message.success('公告文案已保存');
      load();
    } catch (e) {
      message.error(e instanceof Error ? e.message : '保存失败');
    } finally {
      setSaving(false);
    }
  }

  async function doRestart() {
    setSaving(true);
    try {
      const r = await systemSettingsApi.requestRestart({ confirm: 'restart' });
      setRestartOpen(false);
      message.success(`重启请求已提交（${r.nonce.slice(0, 8)}），稍后自动执行`);
      load();
    } catch (e) {
      message.error(e instanceof Error ? e.message : '重启请求提交失败');
    } finally {
      setSaving(false);
    }
  }

  const maintenance = data?.maintenance;
  const restart = data?.restart;
  const runtime = data?.runtime;
  /** 请求已提交但守护脚本还没执行完 */
  const restartPending = Boolean(restart?.nonce) && !restart?.handled_at;

  return (
    <div className={embedded ? 'stack' : 'page'}>
      {embedded ? null : (
        <>
          <h1 className="page-title">系统设置</h1>
          <p className="page-sub">
            影响全站可用性的开关都在这里。每次改动都会记入审计日志，可回溯是谁在什么时候动的。
          </p>
        </>
      )}

      <Card title="维护模式" className="v2-card" loading={loading}>
        <Space direction="vertical" size="middle" style={{ width: '100%' }}>
          <Space size="middle">
            <Switch
              checked={maintenance?.enabled ?? false}
              disabled={saving}
              onChange={(v) => void toggleMaintenance(v)}
            />
            <span>{maintenance?.enabled ? '维护模式已开启' : '维护模式已关闭'}</span>
            {maintenance?.enabled ? <Tag color="warning">普通用户被拦截</Tag> : <Tag>全站正常</Tag>}
          </Space>

          <Alert
            type={maintenance?.enabled ? 'warning' : 'info'}
            showIcon
            message="维护模式开启后，教师与学生的所有请求都会收到「系统正在维护」的提示（HTTP 503），管理员账号不受影响 —— 否则开启后就没人能把它关掉了。"
          />

          <Space style={{ width: '100%' }}>
            <Input
              value={messageText}
              maxLength={200}
              placeholder="维护公告文案，留空则用默认文案"
              onChange={(e) => setMessageText(e.target.value)}
              style={{ flex: 1 }}
            />
            <Button onClick={() => void saveMessage()} loading={saving}>
              保存文案
            </Button>
          </Space>
        </Space>
      </Card>

      <Card title="服务重启" className="v2-card" loading={loading}>
        <Space direction="vertical" size="middle" style={{ width: '100%' }}>
          <Alert
            type="info"
            showIcon
            message="重启会让所有在线用户短暂断线几秒。只重启网页与接口两个容器，数据库在 1Panel 托管的独立容器里，不受影响。"
          />
          <Descriptions column={1} size="small" bordered>
            <Descriptions.Item label="当前状态">
              {restart?.nonce ? (
                restartPending ? (
                  <Tag color="processing">等待执行中</Tag>
                ) : (
                  <Tag color="success">已完成</Tag>
                )
              ) : (
                <Tag>无待执行请求</Tag>
              )}
            </Descriptions.Item>
            {restart?.requested_by_name ? (
              <Descriptions.Item label="发起人">{restart.requested_by_name}</Descriptions.Item>
            ) : null}
            {restart?.requested_at ? (
              <Descriptions.Item label="发起时间">
                {new Date(restart.requested_at).toLocaleString('zh-CN')}
              </Descriptions.Item>
            ) : null}
          </Descriptions>
          <Button danger disabled={restartPending} onClick={() => setRestartOpen(true)}>
            重启服务
          </Button>
        </Space>
      </Card>

      <Card title="运行状态" className="v2-card" loading={loading}>
        <Descriptions column={2} size="small" bordered>
          <Descriptions.Item label="接口版本">{runtime?.api_version ?? '—'}</Descriptions.Item>
          <Descriptions.Item label="运行环境">{runtime?.platform ?? '—'}</Descriptions.Item>
          <Descriptions.Item label="Node 版本">{runtime?.node_version ?? '—'}</Descriptions.Item>
          <Descriptions.Item label="已运行">{fmtUptime(runtime?.uptime_seconds)}</Descriptions.Item>
          <Descriptions.Item label="启动于">
            {runtime?.started_at ? new Date(runtime.started_at).toLocaleString('zh-CN') : '—'}
          </Descriptions.Item>
          <Descriptions.Item label="磁盘占用">
            {runtime?.disk?.total
              ? `${fmtBytes(runtime.disk.total - runtime.disk.free)} / ${fmtBytes(runtime.disk.total)}（${runtime.disk.usedPercent}%）`
              : '—'}
          </Descriptions.Item>
          <Descriptions.Item label="进程内存">{fmtBytes(runtime?.memory?.rss)}</Descriptions.Item>
          <Descriptions.Item label="堆内存">
            {fmtBytes(runtime?.memory?.heap_used)} / {fmtBytes(runtime?.memory?.heap_total)}
          </Descriptions.Item>
        </Descriptions>
        <Typography.Paragraph type="secondary" style={{ marginTop: 12, marginBottom: 0 }}>
          重启的执行方是宿主机上的守护脚本（每 15 秒轮询一次请求队列）。
          接口只负责登记请求，不直接执行重启 —— 容器里没有 docker 客户端，
          也不该把宿主权限挂进容器。
        </Typography.Paragraph>
      </Card>

      <Modal
        open={restartOpen}
        title="确认重启服务"
        okText="确认重启"
        okButtonProps={{ danger: true }}
        cancelText="取消"
        confirmLoading={saving}
        onOk={() => void doRestart()}
        onCancel={() => setRestartOpen(false)}
      >
        <Typography.Paragraph>
          重启会让所有在线用户短暂断线几秒，期间的提交可能丢失。确定要现在重启吗？
        </Typography.Paragraph>
        <Typography.Paragraph type="secondary">
          提示：服务器上只部署了这一个平台，重启不会影响其它服务。
        </Typography.Paragraph>
      </Modal>
    </div>
  );
}
