import { Alert, Button, Card, Input, Space, Tag, Typography, message } from 'antd';
import { useCallback, useEffect, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import {
  BookOutlined,
  DownloadOutlined,
  ExperimentOutlined,
  MailOutlined,
  ReloadOutlined,
  SafetyCertificateOutlined,
  IdcardOutlined,
  SettingOutlined,
  TeamOutlined,
} from '../icons';
import { changePassword, me, submitNickname } from '../services/auth';
import { usersApi } from '../services/resources';
import { clearSession } from '../stores/session';
import { AdminSystemSettingsPage } from './admin/AdminSystemSettingsPage';
import type { NicknameRequest, Role } from '../types/api';

/**
 * V2.6.9 · 分角色设置中心
 *
 * 之前三种角色共用一个「账号设置」按钮，点进去其实只有邮箱通知，
 * 管理员的系统配置又散在侧栏里。这里按角色把「与自己有关的设置」收拢到一处：
 *  - 学生：账户安全、昵称（需审核）、邮箱通知
 *  - 教师：账户安全、邮箱通知、任教班级
 *  - 管理员：账户安全、邮箱通知、昵称审核 + 系统配置入口 + 系统运维（融合内联）
 *
 * 各功能页仍保留独立路由，设置中心只做「入口 + 账户级表单」，不搬业务实现。
 */
function roleFromPath(pathname: string): Role {
  if (pathname.startsWith('/admin')) return 'admin';
  if (pathname.startsWith('/teacher')) return 'teacher';
  return 'student';
}

type Profile = Awaited<ReturnType<typeof me>>;

export function SettingsPage() {
  const loc = useLocation();
  const nav = useNavigate();
  const role = roleFromPath(loc.pathname);
  const base = role === 'admin' ? '/admin' : role === 'teacher' ? '/teacher' : '/student';

  const [profile, setProfile] = useState<Profile | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setProfile(await me());
    } catch (e) {
      message.error(e instanceof Error ? e.message : '资料加载失败');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <div className="stack settings-center">
      <h1 className="page-title" style={{ margin: 0 }}>
        <SettingOutlined /> 设置
      </h1>
      <p className="muted" style={{ marginTop: 4 }}>
        这里集中管理你的账号与偏好。不同身份能设置的内容不同。
      </p>

      <PasswordCard />

      {role === 'student' ? <NicknameCard profile={profile} loading={loading} onChanged={() => void load()} /> : null}
      {role === 'admin' ? <NicknameReviewCard /> : null}

      <Card size="small" title={<span><MailOutlined /> 邮箱通知</span>} className="surface">
        <Typography.Paragraph type="secondary">
          绑定邮箱后，审核结果、实验提醒等关键事件会发邮件通知你。绑定需先验证邮箱归属。
        </Typography.Paragraph>
        <Button onClick={() => nav(`${base}/settings/mail`)}>前往邮箱设置</Button>
      </Card>

      {role === 'teacher' ? (
        <Card size="small" title={<span><TeamOutlined /> 任教班级</span>} className="surface">
          <Typography.Paragraph type="secondary">
            带哪些班决定你在成长工作台能看到哪些班的画像与共建，随时可改、保存即生效。
          </Typography.Paragraph>
          <Button onClick={() => nav('/teacher/my-classes')}>管理我教的班</Button>
        </Card>
      ) : null}

      {role === 'admin' ? <AdminToolsCard base={base} /> : null}
      {/* V2.7.10：系统设置与设置中心融合，运维开关直接内联在本页，
          不再单独占一个侧栏入口。embedded 模式去掉重复的大标题。 */}
      {role === 'admin' ? <AdminSystemSettingsPage embedded /> : null}
    </div>
  );
}

/** 账户安全：修改密码。改完按后端口径要求重新登录。 */
function PasswordCard() {
  const [oldPwd, setOld] = useState('');
  const [newPwd, setNew] = useState('');
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false);

  async function save() {
    if (newPwd.length < 6) {
      message.warning('新密码至少 6 位');
      return;
    }
    if (newPwd !== confirm) {
      message.warning('两次输入的新密码不一致');
      return;
    }
    setBusy(true);
    try {
      await changePassword(oldPwd, newPwd);
      message.success('密码已修改，请用新密码重新登录');
      setOld('');
      setNew('');
      setConfirm('');
      clearSession();
      window.location.assign('/login');
    } catch (e) {
      message.error(e instanceof Error ? e.message : '修改失败');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card size="small" title={<span><SafetyCertificateOutlined /> 账户安全</span>} className="surface">
      <div className="settings-form">
        <div className="settings-form-row">
          <span className="settings-form-label">原密码</span>
          <Input.Password value={oldPwd} onChange={(e) => setOld(e.target.value)} placeholder="当前密码" style={{ maxWidth: 280 }} />
        </div>
        <div className="settings-form-row">
          <span className="settings-form-label">新密码</span>
          <Input.Password value={newPwd} onChange={(e) => setNew(e.target.value)} placeholder="至少 6 位" style={{ maxWidth: 280 }} />
        </div>
        <div className="settings-form-row">
          <span className="settings-form-label">确认新密码</span>
          <Input.Password value={confirm} onChange={(e) => setConfirm(e.target.value)} placeholder="再输入一次新密码" style={{ maxWidth: 280 }} />
        </div>
        <Button type="primary" loading={busy} onClick={() => void save()} disabled={!oldPwd || !newPwd}>
          修改密码
        </Button>
      </div>
    </Card>
  );
}

/** 学生昵称：提交进待审，审核通过才生效；驳回原因直接展示。 */
function NicknameCard({
  profile,
  loading,
  onChanged,
}: {
  profile: Profile | null;
  loading: boolean;
  onChanged: () => void;
}) {
  const [value, setValue] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setValue(profile?.nickname_pending ?? profile?.nickname ?? '');
  }, [profile]);

  const status = profile?.nickname_status ?? 'none';
  const statusTag =
    status === 'pending' ? <Tag color="gold">审核中</Tag>
      : status === 'rejected' ? <Tag color="red">已驳回</Tag>
        : status === 'approved' ? <Tag color="green">已通过</Tag>
          : null;

  async function submit() {
    const nickname = value.trim();
    if (nickname.length < 2 || nickname.length > 16) {
      message.warning('昵称需为 2–16 个字');
      return;
    }
    setBusy(true);
    try {
      const res = await submitNickname(nickname);
      message.success(res.message || '已提交，等待审核');
      onChanged();
    } catch (e) {
      message.error(e instanceof Error ? e.message : '提交失败');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card
      size="small"
      loading={loading}
      title={<span><IdcardOutlined /> 昵称</span>}
      className="surface"
    >
      <Typography.Paragraph type="secondary">
        昵称会展示在成果署名等位置，改动需要管理员审核通过后才会生效。
      </Typography.Paragraph>
      <div className="settings-form-row">
        <span className="settings-form-label">当前昵称</span>
        <Space wrap>
          <strong>{profile?.nickname ?? '—'}</strong>
          {statusTag}
        </Space>
      </div>
      {status === 'rejected' && profile?.nickname_reject_reason ? (
        <Alert
          type="warning"
          showIcon
          message="上次修改未通过"
          description={profile.nickname_reject_reason}
          style={{ marginBottom: 12 }}
        />
      ) : null}
      <div className="settings-form-row">
        <span className="settings-form-label">新昵称</span>
        <Input
          value={value}
          onChange={(e) => setValue(e.target.value)}
          placeholder="2–16 个字"
          maxLength={16}
          style={{ maxWidth: 280 }}
        />
      </div>
      <Button type="primary" loading={busy} onClick={() => void submit()}>
        提交审核
      </Button>
    </Card>
  );
}

/** 管理员：审核学生昵称申请。 */
function NicknameReviewCard() {
  const [items, setItems] = useState<NicknameRequest[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [rejectId, setRejectId] = useState<string | null>(null);
  const [reason, setReason] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await usersApi.nicknameRequests('pending');
      setItems(res.items ?? []);
    } catch (e) {
      message.error(e instanceof Error ? e.message : '加载失败');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function approve(id: string) {
    setBusyId(id);
    try {
      await usersApi.approveNickname(id);
      message.success('已通过，昵称已更新');
      await load();
    } catch (e) {
      message.error(e instanceof Error ? e.message : '操作失败');
    } finally {
      setBusyId(null);
    }
  }

  async function reject() {
    if (!rejectId) return;
    if (!reason.trim()) {
      message.warning('请填写驳回原因');
      return;
    }
    setBusyId(rejectId);
    try {
      await usersApi.rejectNickname(rejectId, reason.trim());
      message.success('已驳回');
      setRejectId(null);
      setReason('');
      await load();
    } catch (e) {
      message.error(e instanceof Error ? e.message : '操作失败');
    } finally {
      setBusyId(null);
    }
  }

  return (
    <Card
      size="small"
      loading={loading}
      title={<span><IdcardOutlined /> 昵称审核</span>}
      extra={<Button size="small" icon={<ReloadOutlined />} onClick={() => void load()}>刷新</Button>}
      className="surface"
    >
      {items.length === 0 ? (
        <Typography.Text type="secondary">暂无待审的昵称申请。</Typography.Text>
      ) : (
        <div className="settings-review-list">
          {items.map((it) => (
            <div className="settings-review-row" key={it.id}>
              <div className="settings-review-main">
                <strong>{it.current_name}</strong>
                <span className="muted"> → {it.requested_nickname}</span>
                {it.class_name ? <Tag>{it.class_name}</Tag> : null}
              </div>
              <Space wrap>
                <Button size="small" type="primary" loading={busyId === it.id} onClick={() => void approve(it.id)}>
                  通过
                </Button>
                <Button size="small" danger onClick={() => { setRejectId(it.id); setReason(''); }}>
                  驳回
                </Button>
              </Space>
            </div>
          ))}
        </div>
      )}
      {rejectId ? (
        <div className="settings-form" style={{ marginTop: 12 }}>
          <Input.TextArea
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="驳回原因（会展示给学生）"
            maxLength={200}
            rows={2}
          />
          <Space>
            <Button danger loading={busyId === rejectId} onClick={() => void reject()}>确认驳回</Button>
            <Button onClick={() => { setRejectId(null); setReason(''); }}>取消</Button>
          </Space>
        </div>
      ) : null}
    </Card>
  );
}

/** 管理员：把原先散在侧栏的系统配置入口聚合进来。 */
function AdminToolsCard({ base }: { base: string }) {
  const nav = useNavigate();
  const tools = [
    { label: '邮件投递', desc: '查看发信记录与投递状态', icon: <MailOutlined />, to: `${base}/mail` },
    { label: 'AI 助手设置', desc: '模型、提示词与快捷提问', icon: <ExperimentOutlined />, to: `${base}/ai` },
    { label: '教程文案', desc: '维护各角色的使用教程', icon: <BookOutlined />, to: `${base}/guide` },
    { label: '迁移核对', desc: '核对历史数据迁移结果', icon: <ReloadOutlined />, to: `${base}/migration` },
    { label: '数据导出', desc: '导出业务数据存档', icon: <DownloadOutlined />, to: `${base}/export` },
  ];
  return (
    <Card size="small" title={<span><SettingOutlined /> 系统配置</span>} className="surface">
      <div className="settings-tools">
        {tools.map((t) => (
          <button className="settings-tool" key={t.label} onClick={() => nav(t.to)} type="button">
            <span className="settings-tool-icon">{t.icon}</span>
            <span>
              <strong>{t.label}</strong>
              <small>{t.desc}</small>
            </span>
          </button>
        ))}
      </div>
    </Card>
  );
}
