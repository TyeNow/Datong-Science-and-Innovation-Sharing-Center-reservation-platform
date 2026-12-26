import { Button, Card, Collapse, Divider, Segmented, Space, Steps, Tag, message } from 'antd';
import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { getUser } from '../../stores/session';
import { V2Head } from './V2Kit';
import {
  ALL_TABS,
  BASIC_TABS,
  RECORD_TABS,
  getViewMode,
  resetGuideSeen,
  setViewMode,
  type GuideRole,
  type PanelGuide,
} from './guide';
import { useGuideContents } from './useGuideContents';

const ROLE_TEXT: Record<GuideRole, string> = {
  student: '学生', teacher: '教师', admin: '管理员',
};

/** G1 · 独立教程页：三套角色文案、全部面板说明、常见问题、重播首次引导。 */
export function V2GuidePage() {
  const navigate = useNavigate();
  const user = getUser();
  const role: GuideRole = user?.role === 'admin' || user?.role === 'teacher' ? user.role : 'student';
  const userId = user?.id ?? 'anon';
  const basePath = `/${role}`;
  const contents = useGuideContents();
  const guide = contents.roles[role];
  const [view, setView] = useState<'basic' | 'advanced'>(() => getViewMode(role, userId));

  const panels = useMemo(() => {
    const items = Object.values(contents.panels);
    return {
      basic: items.filter((p) => p.level === 'basic'),
      advanced: items.filter((p) => p.level === 'advanced'),
    };
  }, [contents.panels]);

  const panelItems = (list: PanelGuide[]) =>
    list.map((p) => ({
      key: p.tab,
      label: (
        <Space>
          <strong>{p.title}</strong>
          <span className="meta">{p.what}</span>
        </Space>
      ),
      children: (
        <div>
          <p style={{ marginTop: 0 }}>{p.what}</p>
          <strong>第一次进来按这个顺序点：</strong>
          <ol style={{ paddingLeft: 18 }}>
            {p.how.map((h: string) => <li key={h}>{h}</li>)}
          </ol>
          <p className="meta" style={{ marginBottom: 0 }}>提示：{p.tip}</p>
        </div>
      ),
    }));

  return (
    <div className="v2hub">
      <V2Head
        eyebrow={`V2.2 · ${ROLE_TEXT[role]}版教程`}
        title="成长工作台使用教程"
        desc="不用记住所有功能，先把一条主线跑通：预约 → 签到 → 记录 → 归档 → 报告。"
        extra={
          <Space wrap>
            <Tag color="blue">{ROLE_TEXT[role]}版</Tag>
            <Button size="small" onClick={() => navigate(`${basePath}/v2/hub`)}>返回工作台</Button>
          </Space>
        }
      />

      <Card size="small" title="这个工作台在做什么" style={{ marginBottom: 12 }}>
        <p>{guide.intro}</p>
        <p className="meta" style={{ marginBottom: 0 }}>可见范围：{guide.scope}</p>
      </Card>

      <Card size="small" title="五步上手" style={{ marginBottom: 12 }}>
        <Steps
          direction="vertical"
          size="small"
          current={-1}
          items={guide.firstSteps.map((s) => ({ title: s.title, description: s.desc }))}
        />
      </Card>

      <Card size="small" title="基础 / 进阶视图" style={{ marginBottom: 12 }}>
        <p>
          工作台拆成两个视图，<strong>默认基础</strong>。基础视图只放 {BASIC_TABS.length} 个最常用的面板；
          熟悉之后再切「进阶」，会出现漏斗、量表统计、课题流程、教师教研、家校简报、实验室看板、数据治理等支撑功能。
          选择会记在本机，下次进来保持。
        </p>
        <Space wrap>
          <Segmented
            value={view}
            onChange={(v) => {
              const next = String(v) as 'basic' | 'advanced';
              setView(next);
              setViewMode(role, userId, next);
              message.success(`已把工作台默认视图设为「${next === 'basic' ? '基础' : '进阶'}」`);
            }}
            options={[
              { label: '基础（推荐）', value: 'basic' },
              { label: '进阶', value: 'advanced' },
            ]}
          />
          <span className="meta">进阶视图可显示的面板数：{role === 'student' ? RECORD_TABS.length : ALL_TABS.length}（基础视图 {BASIC_TABS.length} 个）</span>
        </Space>
      </Card>

      <Card size="small" title="全部面板说明" style={{ marginBottom: 12 }}>
        <Divider titlePlacement="left" plain style={{ margin: '4px 0 12px' }}>基础面板</Divider>
        <Collapse size="small" items={panelItems(panels.basic)} />
        <Divider titlePlacement="left" plain style={{ margin: '16px 0 12px' }}>进阶面板</Divider>
        <Collapse size="small" items={panelItems(panels.advanced)} />
      </Card>

      <Card size="small" title="常见问题" style={{ marginBottom: 12 }}>
        <Collapse
          size="small"
          items={guide.faq.map((f, i) => ({
            key: String(i),
            label: f.q,
            children: <p className="meta" style={{ margin: 0 }}>{f.a}</p>,
          }))}
        />
      </Card>

      <Card size="small">
        <Space wrap>
          <Button
            onClick={() => {
              resetGuideSeen(role, userId);
              message.success('已重播首次引导，回到工作台即可看到');
              navigate(`${basePath}/v2/hub`);
            }}
          >
            重播首次引导
          </Button>
          <Button type="primary" onClick={() => navigate(`${basePath}/v2/hub`)}>
            进入工作台
          </Button>
        </Space>
        <p className="meta" style={{ margin: '10px 0 0' }}>
          引导是否弹出、说明卡是否隐藏、默认视图，都只保存在当前浏览器，不会写到服务器，也不会影响其他账号。
        </p>
      </Card>
    </div>
  );
}
