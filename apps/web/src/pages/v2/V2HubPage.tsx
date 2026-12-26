import { Button, Segmented, Space, Tag } from 'antd';
import { useEffect, useState } from 'react';
import { Navigate, useNavigate, useSearchParams } from 'react-router-dom';
import { getUser } from '../../stores/session';
import { OfflineBadge } from '../../components/OfflineQueue';
import { V2Head } from './V2Kit';
import { PanelHelp, V2GuideTour } from './V2Guide';
import { useGuideContents } from './useGuideContents';
import {
  ALL_TABS,
  BASIC_TABS,
  RECORD_TABS,
  SUPPORT_TABS,
  getViewMode,
  hasSeenGuide,
  markGuideSeen,
  setViewMode,
  type GuideRole,
} from './guide';
import { OverviewPanel } from './hub/OverviewPanel';
import { ProjectsPanel } from './hub/ProjectsPanel';
import { QuickPanel } from './hub/QuickPanel';
import { CobuildPanel } from './hub/CobuildPanel';
import { DataPanel } from './hub/DataPanel';
import { ReportPanel } from './hub/ReportPanel';
import { SessionPanel } from './hub/SessionPanel';
import { TimelinePanel } from './hub/TimelinePanel';
import { StagePanel } from './hub/StagePanel';
import { TeachingPanel } from './hub/TeachingPanel';
import { FamilyPanel } from './hub/FamilyPanel';
import { LabTwinPanel } from './hub/LabTwinPanel';
import { GovernancePanel } from './hub/GovernancePanel';
import { FunnelPanel } from './hub/FunnelPanel';
import { FailureArchivePanel } from './hub/FailureArchivePanel';
import { ConsentPanel } from './hub/ConsentPanel';
import { ProjectLifecyclePanel } from './hub/ProjectLifecyclePanel';

/**
 * V2.2 · 成长工作台
 *
 * G 组改造：
 *  - 基础 / 进阶两视图，默认基础，选择记在 localStorage；
 *  - 首次进入自动弹引导 Tour（可跳过、可重播），三套角色文案；
 *  - 每个面板顶部有说明卡，另有独立教程页；
 *  - 学生仍按角色过滤支撑线面板。
 *
 * V2.4.30：占用平面图与班级画像从这里拆出去了。
 * 前者是「实验室此刻的资源现状」，后者是「班主任看到的群体分布」，
 * 都不是某个学生的成长证据；混在记录线 / 支撑线里既难找，
 * 也让工作台的语义变模糊。两者改为侧边栏独立页面，
 * 旧链接 ?tab=floorplan / ?tab=classportrait 自动跳转，不留 404。
 */
const RECORD_OPTIONS = [
  { label: '总览', value: 'overview' },
  { label: '实验会话', value: 'session' },
  { label: '课题档案', value: 'projects' },
  { label: '随手记', value: 'quick' },
  { label: '班级共建', value: 'cobuild' },
  { label: '成长时间线', value: 'timeline' },
  { label: '成长报告', value: 'report' },
  { label: '失败档案', value: 'failure' },
  { label: '课题全周期', value: 'lifecycle' },
  { label: '家校简报', value: 'family' },
];
const SUPPORT_OPTIONS = [
  { label: '转化漏斗', value: 'funnel' },
  { label: '量表统计', value: 'data' },
  { label: '课题流程', value: 'stage' },
  { label: '教师教研', value: 'teaching' },
  { label: '实验室看板', value: 'lab' },
  { label: '数据治理', value: 'governance' },
  { label: '授权核验', value: 'consent' },
];

function visibleTabs(mode: 'basic' | 'advanced', role: string) {
  if (mode === 'basic') return BASIC_TABS;
  if (role === 'student') return RECORD_TABS;
  return ALL_TABS;
}

function normalizeTab(t: string | null, role: string, visible: string[]): string {
  if (!t || !visible.includes(t)) return 'overview';
  if (SUPPORT_TABS.includes(t) && role === 'student') return 'overview';
  return t;
}

export function V2HubPage() {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const user = getUser();
  const role: GuideRole = user?.role === 'admin' || user?.role === 'teacher' ? user.role : 'student';
  const userId = user?.id ?? 'anon';
  const basePath = `/${role}`;
  const tabParam = params.get('tab');

  // V2.4.35：基础视图收敛到 5 个核心面板后，任何「不在基础视图里的合法 tab」
  // 都强制切到进阶。这样旧链接、收藏夹与验收脚本里的 ?tab=failure/family/
  // lifecycle/funnel/consent 仍能直达面板，只精简默认视图、不丢可达性。
  // 学生仍由 normalizeTab 把支撑线面板挡回总览（角色权限不变）。
  const forcedAdvanced = Boolean(
    tabParam && ALL_TABS.includes(tabParam) && !BASIC_TABS.includes(tabParam),
  );
  const [viewMode, setView] = useState<'basic' | 'advanced'>(() =>
    forcedAdvanced ? 'advanced' : getViewMode(role, userId),
  );
  const visible = visibleTabs(viewMode, role);
  const [tab, setTab] = useState(() => normalizeTab(tabParam, role, visible));
  const [group, setGroup] = useState<'record' | 'support'>(() =>
    tabParam && SUPPORT_TABS.includes(tabParam) ? 'support' : 'record',
  );
  const [tourOpen, setTourOpen] = useState(() => !hasSeenGuide(role, userId));
  const contents = useGuideContents();

  useEffect(() => {
    if (tabParam !== null) {
      const next = normalizeTab(tabParam, role, visibleTabs(viewMode, role));
      setTab(next);
      setGroup(SUPPORT_TABS.includes(next) ? 'support' : 'record');
    }
    // viewMode 变化时不重跑定位，避免用户切视图被 URL 拉回去
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tabParam, role]);

  // 旧链接兼容：两个面板已拆成独立页面，收藏夹与历史验收脚本里的
  // ?tab=... 直接跳过去，不在工作台里留下「看得见却点不到」的空页签。
  // 学生没有班级画像权限，访问 ?tab=classportrait 会自然落到总览。
  if (tabParam === 'floorplan') {
    return <Navigate to={`${basePath}/lab-floor-plan`} replace />;
  }
  if (tabParam === 'classportrait' && role !== 'student') {
    return <Navigate to={`${basePath}/class-portrait`} replace />;
  }
  // V2.6.5：成果从成长工作台移到独立成果页。
  // 旧的 ?tab=showcase 链接不要变成 404，直接把人送到该去的成果页。
  if (tabParam === 'showcase') {
    const target =
      role === 'student'
        ? '/student/my-showcases'
        : role === 'teacher'
          ? '/teacher/showcases'
          : '/admin/student-showcases';
    return <Navigate to={target} replace />;
  }

  const options = (group === 'record' ? RECORD_OPTIONS : SUPPORT_OPTIONS).filter((o) =>
    visible.includes(o.value),
  );

  function changeView(v: 'basic' | 'advanced') {
    setView(v);
    setViewMode(role, userId, v);
    const nextVisible = visibleTabs(v, role);
    if (!nextVisible.includes(tab)) {
      setTab('overview');
      setGroup('record');
    }
    if (v === 'basic') setGroup('record');
  }

  const finishTour = () => {
    markGuideSeen(role, userId);
    setTourOpen(false);
  };

  return (
    <div className="v2hub">
      <V2Head
        eyebrow="V2.2 · 成长证据平台"
        title="成长工作台"
        desc="预约开卡即实验会话，会话结束即成长档案；课题、随手记、共建、量表、报告串成一条线：记录 → 协作 → 评价 → 汇编 → 分享。"
        extra={
          <Space wrap size={4}>
            <OfflineBadge />
            <Button size="small" onClick={() => navigate(`${basePath}/v2/guide`)}>使用教程</Button>
            <Button size="small" type="text" onClick={() => setTourOpen(true)}>重播引导</Button>
            <Tag color="blue">V2.2</Tag>
          </Space>
        }
      />

      <div className="v2hub-viewswitch" style={{ marginBottom: 10 }}>
        <Space wrap>
          <Segmented
            size="small"
            value={viewMode}
            onChange={(v) => changeView(String(v) as 'basic' | 'advanced')}
            options={[
              { label: '基础视图', value: 'basic' },
              { label: '进阶视图', value: 'advanced' },
            ]}
          />
          <span className="meta">
            {viewMode === 'basic'
              ? '基础视图只显示最常用的面板；熟悉后可切进阶。'
              : '进阶视图显示全部支撑功能（学生仍按角色过滤教师侧面板）。'}
          </span>
        </Space>
      </div>

      {role === 'student' || viewMode === 'basic' ? null : (
        <div className="v2hub-groups">
          <Segmented
            size="small"
            value={group}
            onChange={(v) => {
              const g = String(v) as 'record' | 'support';
              setGroup(g);
              const list = g === 'record' ? RECORD_TABS : SUPPORT_TABS;
              setTab(list.find((x) => visible.includes(x)) ?? 'overview');
            }}
            options={[
              { label: '记录线', value: 'record' },
              { label: '支撑线', value: 'support' },
            ]}
          />
          <span className="meta">
            {group === 'record'
              ? '人人可用：从预约到会话到档案到报告。'
              : '教师与管理员：量表、流程、教研、家校、实验室与数据治理。'}
          </span>
        </div>
      )}

      <div className="v2hub-switch kc-fade-up">
        <Segmented
          size="large"
          value={tab}
          onChange={(v) => setTab(String(v))}
          options={options}
        />
        <span className="meta">原先分散的五个页面已并入这里，数据完全互通；课题详情可下钻打开完整档案。</span>
      </div>

      <div className="v2hub-body" key={tab}>
        <PanelHelp guide={contents.panels[tab]} role={role} userId={userId} basePath={basePath} />
        {tab === 'overview' ? <OverviewPanel onNavigate={setTab} /> : null}
        {tab === 'session' ? <SessionPanel /> : null}
        {tab === 'projects' ? <ProjectsPanel /> : null}
        {tab === 'quick' ? <QuickPanel /> : null}
        {tab === 'cobuild' ? <CobuildPanel role={role} /> : null}
        {tab === 'timeline' ? <TimelinePanel /> : null}
        {tab === 'report' ? <ReportPanel /> : null}
        {tab === 'funnel' ? <FunnelPanel /> : null}
        {tab === 'data' ? <DataPanel /> : null}
        {tab === 'stage' ? <StagePanel /> : null}
        {tab === 'teaching' ? <TeachingPanel /> : null}
        {tab === 'family' ? <FamilyPanel /> : null}
        {tab === 'lab' ? <LabTwinPanel /> : null}
        {tab === 'governance' ? <GovernancePanel /> : null}
        {tab === 'failure' ? <FailureArchivePanel /> : null}
        {tab === 'consent' ? <ConsentPanel /> : null}
        {tab === 'lifecycle' ? <ProjectLifecyclePanel /> : null}
      </div>

      <V2GuideTour role={role} guide={contents.roles[role]} open={tourOpen} onFinish={finishTour} />
    </div>
  );
}
