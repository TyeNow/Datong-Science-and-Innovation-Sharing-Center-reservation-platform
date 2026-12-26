import { useCallback, useEffect, useState } from 'react';
import { Alert, Button, Card, Input, Space, Switch, Tag, Typography, message } from 'antd';
import { MailOutlined, ReloadOutlined } from '../icons';
import { mailApi, type MailAccount, type MailStatus } from '../services/mail';

/**
 * V2.1 · 邮箱通知设置
 *
 * 设计上刻意做成"两步确认"：
 *   填邮箱 → 收到验证码 → 填验证码 → 绑定成功
 *
 * 之所以不能"填了就算"，是因为一个未经验证的邮箱可以被任何人随意填入，
 * 系统会拿它发通知——那等于把系统变成骚扰工具，也可能被用来发垃圾邮件。
 */
export function MailSettingsPage() {
  const [status, setStatus] = useState<MailStatus | null>(null);
  const [account, setAccount] = useState<MailAccount | null>(null);
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [step, setStep] = useState<'idle' | 'code-sent'>('idle');
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  // 重发倒计时（秒）。后端限制 20 秒一次，前端同步显示，避免用户狂点。
  const [cooldown, setCooldown] = useState(0);

  useEffect(() => {
    if (cooldown <= 0) return;
    const t = window.setTimeout(() => setCooldown((c) => Math.max(0, c - 1)), 1000);
    return () => window.clearTimeout(t);
  }, [cooldown]);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [s, a] = await Promise.all([mailApi.status(), mailApi.account()]);
      setStatus(s);
      setAccount(a);
      if (a.email) setEmail(a.email);
    } catch {
      /* 加载失败不阻塞页面，下面的操作仍会给出错误提示 */
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const sendCode = async () => {
    if (!email.trim()) {
      message.warning('请先填写邮箱');
      return;
    }
    setBusy(true);
    try {
      const r = await mailApi.sendCode(email.trim());
      // r 由 apiFetch 解包后直接返回，正常应为 { ok, sent, expiresInSec }。
      // 这里做一次兜底，避免后端临时改结构又让页面白屏。
      if (r?.sent) {
        setStep('code-sent');
        setCooldown(20);
        message.success('验证码已发送，请查收邮件');
      } else {
        message.warning('验证码未发送成功，请稍后再试');
      }
    } catch (e) {
      message.error(e instanceof Error ? e.message : '验证码发送失败');
    } finally {
      setBusy(false);
    }
  };

  const doVerify = async () => {
    if (!code.trim()) {
      message.warning('请输入验证码');
      return;
    }
    setBusy(true);
    try {
      await mailApi.verify(email.trim(), code.trim());
      message.success('邮箱绑定成功，已开启邮件通知');
      setCode('');
      setStep('idle');
      await load();
    } catch (e) {
      message.error(e instanceof Error ? e.message : '验证码校验失败');
    } finally {
      setBusy(false);
    }
  };

  const disable = async () => {
    setBusy(true);
    try {
      await mailApi.disable();
      message.success('已关闭邮件通知');
      await load();
    } catch (e) {
      message.error(e instanceof Error ? e.message : '操作失败');
    } finally {
      setBusy(false);
    }
  };

  if (loading) {
    return <div className="page-placeholder">加载中…</div>;
  }

  const channelOff = status ? !status.enabled : false;

  return (
    <div className="page-stack">
      <div className="page-head">
        <h1 className="page-title">
          <MailOutlined /> 邮箱通知设置
        </h1>
        <Button icon={<ReloadOutlined />} onClick={() => void load()}>
          刷新
        </Button>
      </div>

      {channelOff ? (
        <Alert
          type="info"
          showIcon
          message="邮件通道未启用"
          description={
            <>
              {status?.hint}
              <br />
              需要管理员在服务端配置 <code>SMTP_HOST</code> / <code>SMTP_USER</code> /{' '}
              <code>SMTP_PASSWORD</code> / <code>SMTP_FROM</code> 后重启服务。
            </>
          }
        />
      ) : null}

      <Card title="我的邮箱" className="surface">
        <div className="mail-settings-body">
          <div className="mail-settings-row">
            <div>
              <div className="mail-settings-label">通知开关</div>
              <div className="meta">
                {(account?.notifyEnabled ?? false)
                  ? '已开启：审核结果、实验提醒等关键事件会发邮件给你。'
                  : '已关闭：站内通知仍然正常，不会收到邮件。'}
              </div>
            </div>
            <Switch
              checked={account?.notifyEnabled ?? false}
              disabled={!(account?.verified ?? false) || busy || channelOff}
              onChange={(v) => {
                if (v) {
                  message.info('请先完成邮箱验证');
                  return;
                }
                void disable();
              }}
            />
          </div>

          <div className="mail-settings-row">
            <div style={{ flex: 1 }}>
              <div className="mail-settings-label">
                邮箱地址{' '}
                {account?.verified ? <Tag color="green">已验证</Tag> : <Tag>未验证</Tag>}
              </div>
              <Input
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="请输入常用邮箱，如 name@school.edu.cn"
                disabled={busy || channelOff}
                style={{ maxWidth: 420 }}
              />
            </div>
            <Button
              onClick={() => void sendCode()}
              loading={busy}
              disabled={channelOff || cooldown > 0}
            >
              {cooldown > 0
                ? `${cooldown} 秒后重发`
                : step === 'code-sent'
                  ? '重新发送验证码'
                  : '发送验证码'}
            </Button>
          </div>

          {step === 'code-sent' ? (
            <div className="mail-settings-row">
              <div style={{ flex: 1 }}>
                <div className="mail-settings-label">验证码</div>
                <Input
                  value={code}
                  onChange={(e) => setCode(e.target.value)}
                  placeholder="6 位数字验证码"
                  maxLength={6}
                  disabled={busy}
                  style={{ maxWidth: 220 }}
                  onPressEnter={() => void doVerify()}
                />
              </div>
              <Button type="primary" onClick={() => void doVerify()} loading={busy}>
                完成绑定
              </Button>
            </div>
          ) : null}

          <Typography.Paragraph type="secondary" className="meta" style={{ marginBottom: 0 }}>
            绑定需要先收一封验证码邮件，确认这个邮箱确实归你所有。
            验证码 10 分钟内有效，重发间隔 20 秒。
          </Typography.Paragraph>
        </div>
      </Card>

      <Card title="会收到哪些邮件" className="surface">
        <Space direction="vertical" size={4}>
          <div>· 管理员有待审预约 / 自主实验时，提醒老师去后台处理</div>
          <div>· 自己的预约审核结果（通过或驳回，驳回会写明原因）</div>
          <div>· 实验当天的会话提醒</div>
          <div>· 家长订阅的成长简报</div>
        </Space>
      </Card>
    </div>
  );
}
