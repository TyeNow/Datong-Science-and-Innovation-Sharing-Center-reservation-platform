import { Badge, Button, Dropdown, Empty, Layout, Menu, Tag } from 'antd';
import { ConflictCalendarLauncher } from './ConflictCalendarLauncher';
import { GlobalSearchBox } from './GlobalSearchBox';
import { DeveloperCredit } from './DeveloperCredit';
import { HomeThemeToggle } from './HomeThemeToggle';
import type { MenuProps } from 'antd';
import type { ReactNode } from 'react';
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import {
  AuditOutlined,
  BellOutlined,
  BookOutlined,
  CalendarFilled,
  CalendarOutlined,
  DashboardFilled,
  DashboardOutlined,
  DeleteOutlined,
  ExperimentOutlined,
  FormOutlined,
  HomeOutlined,
  IdcardOutlined,
  LogoutOutlined,
  MenuOutlined,
  MessageOutlined,
  RiseOutlined,
  SettingOutlined,
  TeamOutlined,
  TrophyOutlined,
} from '../icons';
import { clearSession, getUser, homePath } from '../stores/session';
import { feedbackApi, notificationsApi } from '../services/resources';
import { useCallback, useEffect, useState } from 'react';
import { InstallPrompt } from './InstallPrompt';
import type { NotificationItem, Role } from '../types/api';

/** 通知点击后的落地页：只映射到确实存在的路由，避免跳到 404。 */
function noticeHref(n: NotificationItem, role: string): string | null {
  const t = n.resource_type;
  if (role === 'admin') {
    if (t === 'reservation') return '/admin/reservations';
    if (t === 'experiment_request') return '/admin/requests';
    if (t === 'course' || t === 'enrollment') return '/admin/courses';
    return '/admin/home';
  }
  if (role === 'teacher') return '/teacher/schedule';
  if (t === 'course' || t === 'enrollment') return '/student/courses';
  return '/student/home';
}

function fmtNoticeTime(v?: string): string {
  if (!v) return '';
  const d = new Date(v);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleString('zh-CN', { hour12: false, month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' });
}

type NavItem = {
  key: string;
  label: string;
  icon: ReactNode;
  filled: ReactNode;
  divider?: boolean;
  v2?: boolean;
  mobileV2?: boolean;
};

const ADMIN: NavItem[] = [
  { key: '/admin/home', label: '工作台', icon: <DashboardOutlined />, filled: <DashboardFilled /> },
  { key: '/admin/reservations', label: '预约审核', icon: <CalendarOutlined />, filled: <CalendarFilled /> },
  { key: '/admin/requests', label: '学生申请', icon: <FormOutlined />, filled: <FormOutlined /> },
  { key: '/admin/registrations', label: '注册审核', icon: <AuditOutlined />, filled: <AuditOutlined /> },
  { key: '/admin/users', label: '账号与权限', icon: <TeamOutlined />, filled: <TeamOutlined /> },
  { key: '/admin/labs', label: '实验室与节次', icon: <HomeOutlined />, filled: <HomeOutlined /> },
  { key: '/admin/lab-floor-plan', label: '占用平面图', icon: <HomeOutlined />, filled: <HomeOutlined /> },
  { key: '/admin/class-portrait', label: '班级画像', icon: <TeamOutlined />, filled: <TeamOutlined /> },
  { key: '/admin/courses', label: '开放课管理', icon: <ExperimentOutlined />, filled: <ExperimentOutlined /> },
  { key: '/admin/activities', label: '活动比赛管理', icon: <TrophyOutlined />, filled: <TrophyOutlined /> },
  { key: '/admin/showcases', label: '成果', icon: <TrophyOutlined />, filled: <TrophyOutlined /> },
  { key: '/admin/feedback', label: '意见反馈', icon: <MessageOutlined />, filled: <MessageOutlined /> },
  // V2.7.10：账号设置从右上角移到侧栏；数据导出/迁移/教程/AI/邮件/系统设置
  // 这些配置类入口全部收进设置中心，侧栏只留一个「设置」。
  { key: '/admin/settings', label: '设置', icon: <SettingOutlined />, filled: <SettingOutlined /> },
  { key: '/admin/recycle-bin', label: '回收站', icon: <DeleteOutlined />, filled: <DeleteOutlined /> },
  { key: '/admin/showcase-deletions', label: '成果删除审核', icon: <DeleteOutlined />, filled: <DeleteOutlined /> },
  { key: '__divider_v2', label: '', divider: true, icon: null, filled: null },
  { key: '/admin/v2/hub', label: '成长工作台', icon: <RiseOutlined />, filled: <RiseOutlined />, v2: true },
  { key: '/admin/v2/guide', label: '工作台教程', icon: <BookOutlined />, filled: <BookOutlined />, v2: true },
];

const TEACHER: NavItem[] = [
  { key: '/teacher/schedule', label: '我的课表', icon: <CalendarOutlined />, filled: <CalendarFilled /> },
  { key: '/teacher/reservations/new', label: '新建预约', icon: <FormOutlined />, filled: <FormOutlined /> },
  { key: '/teacher/requests/new', label: '代学生申请', icon: <FormOutlined />, filled: <FormOutlined /> },
  { key: '/teacher/lab-floor-plan', label: '占用平面图', icon: <HomeOutlined />, filled: <HomeOutlined /> },
  { key: '/teacher/class-portrait', label: '班级画像', icon: <TeamOutlined />, filled: <TeamOutlined /> },
  // V2.6.5：成果 —— 给本班学生记成果、审公开申请，都在这一页
  { key: '/teacher/showcases', label: '成果', icon: <TrophyOutlined />, filled: <TrophyOutlined /> },
  // V2.6.5：我教的班 —— 确认自己的任教班级归属
  { key: '/teacher/my-classes', label: '我教的班', icon: <TeamOutlined />, filled: <TeamOutlined /> },
  { key: '/teacher/activities', label: '活动与比赛', icon: <TrophyOutlined />, filled: <TrophyOutlined /> },
  { key: '/teacher/feedback', label: '意见反馈', icon: <MessageOutlined />, filled: <MessageOutlined /> },
  { key: '/teacher/settings', label: '设置', icon: <SettingOutlined />, filled: <SettingOutlined /> },
  { key: '/teacher/recycle-bin', label: '回收站', icon: <DeleteOutlined />, filled: <DeleteOutlined /> },
  { key: '/teacher/showcase-deletions', label: '成果删除审核', icon: <DeleteOutlined />, filled: <DeleteOutlined /> },
  { key: '__divider_v2', label: '', divider: true, icon: null, filled: null },
  { key: '/teacher/v2/hub', label: '成长工作台', icon: <RiseOutlined />, filled: <RiseOutlined />, v2: true },
  { key: '/teacher/v2/guide', label: '工作台教程', icon: <BookOutlined />, filled: <BookOutlined />, v2: true },
];

const STUDENT: NavItem[] = [
  { key: '/student/home', label: '首页', icon: <DashboardOutlined />, filled: <DashboardFilled /> },
  { key: '/student/requests/new', label: '申请', icon: <FormOutlined />, filled: <FormOutlined /> },
  { key: '/student/courses', label: '开放课报名', icon: <ExperimentOutlined />, filled: <ExperimentOutlined /> },
  { key: '/student/activities', label: '活动与比赛', icon: <TrophyOutlined />, filled: <TrophyOutlined /> },
  { key: '/student/lab-floor-plan', label: '实验室占用', icon: <HomeOutlined />, filled: <HomeOutlined /> },
  // V2.6.5：学生可以看自己班的成长画像
  { key: '/student/class-portrait', label: '班级画像', icon: <TeamOutlined />, filled: <TeamOutlined /> },
  { key: '/student/showcases', label: '成果', icon: <TrophyOutlined />, filled: <TrophyOutlined /> },
  // V2.6.4：学生专属成果页（申请公开、看审核状态与驳回原因）
  { key: '/student/my-showcases', label: '我的成果', icon: <IdcardOutlined />, filled: <IdcardOutlined /> },
  { key: '/student/feedback', label: '反馈', icon: <MessageOutlined />, filled: <MessageOutlined /> },
  { key: '/student/settings', label: '设置', icon: <SettingOutlined />, filled: <SettingOutlined /> },
  { key: '/student/recycle-bin', label: '我的回收站', icon: <DeleteOutlined />, filled: <DeleteOutlined /> },
  { key: '__divider_v2', label: '', divider: true, icon: null, filled: null },
  { key: '/student/v2/hub', label: '成长工作台', icon: <RiseOutlined />, filled: <RiseOutlined />, v2: true, mobileV2: true },
  { key: '/student/v2/guide', label: '工作台教程', icon: <BookOutlined />, filled: <BookOutlined />, v2: true },
];

/** 窄屏底部导航的短标签，避免长标题挤成一行。 */
const MOBILE_LABEL: Record<string, string> = {
  '/teacher/schedule': '课表',
  '/teacher/reservations/new': '预约',
  '/teacher/requests/new': '代申请',
  '/teacher/lab-floor-plan': '平面图',
  '/teacher/class-portrait': '画像',
  '/teacher/showcases': '成果',
  '/teacher/my-classes': '我教的班',
  '/teacher/activities': '活动比赛',
  '/teacher/feedback': '反馈',
  '/teacher/settings': '设置',
  '/teacher/recycle-bin': '回收站',
  '/admin/settings': '设置',
  '/student/home': '首页',
  '/student/requests/new': '申请',
  '/student/courses': '开放课',
  '/student/activities': '活动比赛',
  '/admin/activities': '活动比赛',
  '/student/lab-floor-plan': '占用',
  '/student/class-portrait': '画像',
  '/student/showcases': '成果',
  '/student/my-showcases': '我的成果',
  '/student/feedback': '反馈',
  '/student/settings': '设置',
  '/student/recycle-bin': '回收站',
  '/admin/v2/hub': '成长',
  '/student/v2/hub': '成长',
  '/teacher/v2/hub': '成长',
};

/** 窄屏底栏：保留 V1.0 全部入口，另加唯一一个成长工作台入口。 */
function mobileItems(role: Role) {
  const all = itemsFor(role);
  const v1 = all.filter((it) => !it.divider && !it.v2);
  const entry = all.find((it) => it.mobileV2) ?? all.find((it) => it.v2 && it.key.endsWith('/v2/hub'));
  return entry ? [...v1, entry] : v1;
}

function itemsFor(role: Role) {
  if (role === 'admin') return ADMIN;
  if (role === 'teacher') return TEACHER;
  return STUDENT;
}

function groupLabel(role: Role) {
  return role === 'admin' ? '管理控制台' : role === 'teacher' ? '教师工作台' : '学生空间';
}

/** 二十中校徽（白色版，含中英文校名与 1930），用于深蓝侧栏。 */
function BrandMark() {
  return (
    <img
      className="app-brand-logo"
      src="/brand/logo-white.webp"
      alt="成都市第二十中学校"
      width={184}
      height={60}
    />
  );
}

export function AppShell() {
  const user = getUser();
  const loc = useLocation();
  const nav = useNavigate();
  const [unread, setUnread] = useState(0);
  const [feedbackPending, setFeedbackPending] = useState(0);
  const [notes, setNotes] = useState<NotificationItem[]>([]);
  const [notesOpen, setNotesOpen] = useState(false);
  const [notesLoading, setNotesLoading] = useState(false);
  const [menuCollapsed, setMenuCollapsed] = useState(false);
  const role = user?.role ?? 'student';
  const items = itemsFor(role);
  const menuItems: MenuProps['items'] = [];
  for (const it of items) {
    if (it.divider) {
      menuItems.push({ type: 'divider', key: it.key });
      continue;
    }
    menuItems.push({
      key: it.key,
      icon: loc.pathname === it.key ? it.filled : it.icon,
      label: (
        <Link to={it.key} className="app-nav-link">
          <span>{it.label}</span>
          {it.key === '/admin/feedback' && feedbackPending > 0 ? (
            <span className="nav-count">{feedbackPending > 99 ? '99+' : feedbackPending}</span>
          ) : null}
        </Link>
      ),
    });
  }

  const refreshUnread = useCallback(() => {
    void notificationsApi.unread().then((d) => setUnread(d.count ?? 0)).catch(() => setUnread(0));
  }, []);

  const loadNotes = useCallback(() => {
    setNotesLoading(true);
    void notificationsApi.list()
      .then((p) => setNotes(p.items))
      .catch(() => setNotes([]))
      .finally(() => setNotesLoading(false));
  }, []);

  useEffect(() => {
    refreshUnread();
    if (role !== 'admin') {
      setFeedbackPending(0);
    } else {
      void feedbackApi.stats().then((d) => setFeedbackPending(d.unreplied ?? 0)).catch(() => setFeedbackPending(0));
    }
    // 审核可能发生在别的页面 / 别的标签，轻量轮询保证角标最终一致。
    const timer = window.setInterval(refreshUnread, 30_000);
    return () => window.clearInterval(timer);
  }, [loc.pathname, role, refreshUnread]);

  useEffect(() => {
    if (notesOpen) {
      refreshUnread();
      loadNotes();
    }
  }, [notesOpen, refreshUnread, loadNotes]);

  const roleLabel = role === 'admin' ? '实验员' : role === 'teacher' ? '教师' : '学生';
  // 课题详情、家长分享等深度下钻页没有独立菜单项，统一高亮「成长工作台」。
  const hubKey = `/${role}/v2/hub`;
  const activeKey = loc.pathname.includes('/v2/') ? hubKey : loc.pathname;
  const currentLabel = items.find((it) => it.key === activeKey)?.label ?? groupLabel(role);

  return (
    <Layout className="app-shell" style={{ minHeight: '100dvh' }}>
      <Layout.Sider
        width={220}
        className="app-sider"
        breakpoint="lg"
        collapsedWidth={0}
        collapsed={menuCollapsed}
        onCollapse={setMenuCollapsed}
        onBreakpoint={setMenuCollapsed}
      >
        <div className="app-brand">
          <div className="app-brand-mark"><BrandMark /></div>
          <span className="app-brand-sub">大同科创共享中心 · SINCE 1930</span>
        </div>
        <div className="app-brand-group">{groupLabel(role).toUpperCase()}</div>
        <Menu
          theme="dark"
          mode="inline"
          selectedKeys={[activeKey]}
          items={menuItems}
        />
      </Layout.Sider>
      <Layout>
        <Layout.Header className="row app-header" style={{ justifyContent: 'space-between' }}>
          <div className="row" style={{ minWidth: 0 }}>
            <Link to="/" className="app-header-title" style={{ color: 'inherit' }}>
              <img className="app-header-emblem" src="/brand/favicon.png" alt="" width={28} height={28} />
              <strong>大同科创共享中心预约平台</strong>
            </Link>
            <span className="app-header-greeting">/ {currentLabel}</span>
          </div>
          <div className="row app-header-actions">
            <Button
              type="text"
              className="touch app-menu-btn"
              icon={<MenuOutlined />}
              onClick={() => setMenuCollapsed((v) => !v)}
              aria-label="打开导航菜单"
            >
              菜单
            </Button>
            <GlobalSearchBox />
            <ConflictCalendarLauncher variant="text" />
            <span className="app-header-user">
              <span className="app-avatar">{(user?.name || roleLabel).slice(0, 1)}</span>
              <span className="app-header-user-name">
                {roleLabel}{user?.name ? ` ${user.name}` : ''}
              </span>
            </span>
            <Dropdown
              trigger={['click']}
              open={notesOpen}
              onOpenChange={(v) => setNotesOpen(v)}
              popupRender={() => (
                <div className="surface kc-notice-panel">
                  <div className="kc-notice-head">
                    <strong>通知</strong>
                    <span className="meta">未读 {unread}</span>
                    <Button
                      size="small"
                      type="link"
                      disabled={unread === 0}
                      onClick={() => void notificationsApi.readAll()
                        .then(() => { refreshUnread(); loadNotes(); })
                        .catch(() => undefined)}
                    >全部已读</Button>
                  </div>
                  {notesLoading ? (
                    <div className="kc-notice-empty">加载中…</div>
                  ) : notes.length === 0 ? (
                    <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="暂无通知" />
                  ) : (
                    <div className="kc-notice-list">
                      {notes.map((n) => {
                        const unreadItem = !n.read_at;
                        return (
                          <button
                            key={n.id}
                            className={`kc-notice-item ${unreadItem ? 'is-unread' : ''}`}
                            onClick={() => void (async () => {
                              if (unreadItem) {
                                try { await notificationsApi.read(n.id); } catch { /* 标记失败不阻断跳转 */ }
                              }
                              refreshUnread();
                              loadNotes();
                              const href = noticeHref(n, role);
                              if (href) { setNotesOpen(false); nav(href); }
                            })()}
                          >
                            <span className="kc-notice-dot" />
                            <span className="kc-notice-main">
                              <span className="kc-notice-title">{n.title ?? '通知'}</span>
                              {n.body ? <span className="kc-notice-body">{n.body}</span> : null}
                            </span>
                            <span className="kc-notice-meta">
                              {unreadItem ? <Tag color="orange">未读</Tag> : <Tag>已读</Tag>}
                              <span>{fmtNoticeTime(n.created_at)}</span>
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  )}
                  <div className="kc-notice-foot">已审核的待办通知会自动移出列表</div>
                </div>
              )}
            >
              <Button type="text" className="touch" aria-label="通知">
                <Badge count={unread > 99 ? '99+' : unread} size="small">
                  <BellOutlined />
                </Badge>
              </Button>
            </Dropdown>
            <Button
              type="text"
              className="touch"
              icon={<HomeOutlined />}
              onClick={() => nav('/')}
              aria-label="返回主页"
            >
              返回主页
            </Button>
            <Button
              type="text"
              className="touch"
              icon={<LogoutOutlined />}
              onClick={() => {
                clearSession();
                nav('/login', { replace: true });
              }}
              aria-label="退出登录"
            >
              退出登录
            </Button>
          </div>
        </Layout.Header>
        <Layout.Content className="app-content" style={{ padding: 24, maxWidth: 1280 }}>
          <InstallPrompt />
          <Outlet />
        </Layout.Content>
        <footer className="app-footer app-footer-card">
          <div className="app-footer-main">
            <div className="app-footer-brand-block">
              <div className="app-footer-brand">成都市第二十中学校 · 高中教育技术保障中心</div>
              <div className="app-footer-bottom">四川省成都市金牛区育英路6号 · 蜀ICP备15006431号-2</div>
            </div>
            <div className="app-footer-links">
              <Link to="/">公开首页</Link>
              <Link to={homePath(role, false)}>工作台</Link>
              <span>内网使用请遵守学校数据管理规定</span>
            </div>
          </div>
          <div className="app-footer-credits">
            <span>Copyright © 成都市第二十中学校</span>
            <div className="app-footer-credit-right">
              <HomeThemeToggle />
              <DeveloperCredit />
            </div>
          </div>
        </footer>
        {role !== 'admin' ? (
          <nav
            className="mobile-tab"
            style={{ gridTemplateColumns: `repeat(${mobileItems(role).length}, 1fr)` }}
          >
            {mobileItems(role).map((it) => (
              <NavLink
                key={it.key}
                to={it.key}
                className={({ isActive }) =>
                  isActive || (it.key.endsWith('/v2/hub') && loc.pathname.includes('/v2/')) ? 'active' : ''
                }
              >
                {loc.pathname === it.key ? it.filled : it.icon}
                {MOBILE_LABEL[it.key] ?? it.label}
              </NavLink>
            ))}
          </nav>
        ) : null}
      </Layout>
    </Layout>
  );
}
