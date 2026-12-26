import { Alert, Button, Space, Tour, Tag } from 'antd';
import type { TourStepProps } from 'antd';
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  isHelpHidden,
  setHelpHidden,
  type GuideRole,
  type PanelGuide,
  type RoleGuide,
} from './guide';

/** G1 · 每个面板顶部的说明卡：回答「这是什么 / 怎么开始 / 哪里容易踩坑」。 */
export function PanelHelp(props: {
  guide?: PanelGuide;
  role: GuideRole;
  userId: string;
  basePath: string;
}) {
  const navigate = useNavigate();
  const [hidden, setHidden] = useState(() => isHelpHidden(props.role, props.userId));
  const g = props.guide;
  if (!g || hidden) return null;

  return (
    <Alert
      className="v2hub-panel-help"
      type="info"
      showIcon
      message={
        <Space wrap>
          <strong>{g.title} · 这个面板是做什么的</strong>
          <Tag color={g.level === 'basic' ? 'blue' : 'purple'}>
            {g.level === 'basic' ? '基础' : '进阶'}
          </Tag>
        </Space>
      }
      description={
        <div>
          <p style={{ margin: '4px 0' }}>{g.what}</p>
          <ol style={{ margin: '4px 0', paddingLeft: 18 }}>
            {g.how.map((h) => <li key={h}>{h}</li>)}
          </ol>
          <p className="meta" style={{ margin: '4px 0' }}>提示：{g.tip}</p>
          <Button
            size="small"
            type="link"
            style={{ paddingLeft: 0 }}
            onClick={() => navigate(`${props.basePath}/v2/guide`)}
          >
            查看完整教程
          </Button>
        </div>
      }
      closeText={<span className="meta">不再显示说明卡</span>}
      onClose={() => {
        setHelpHidden(props.role, props.userId, true);
        setHidden(true);
      }}
    />
  );
}

/**
 * G1/G4 · 首次登录自动弹出的引导 Tour。
 * 角色不同，文案不同；跳过与走完都会写 localStorage，之后不再自动弹。
 */
export function V2GuideTour(props: {
  role: GuideRole;
  guide: RoleGuide;
  open: boolean;
  onFinish: () => void;
}) {
  const steps = [
    {
      title: `欢迎使用成长工作台 · ${props.role === 'student' ? '学生' : props.role === 'teacher' ? '教师' : '管理员'}`,
      description: props.guide.intro,
      target: () => document.querySelector('.v2-head') as HTMLElement | null,
    },
    {
      title: '先用基础视图就够了',
      description: '默认进入「基础」视图，只显示最常用的 6 个面板。熟悉之后再切「进阶」查看漏斗、量表、实验室看板等支撑功能。切换会被记住。',
      target: () => document.querySelector('.v2hub-viewswitch') as HTMLElement | null,
    },
    {
      title: '按面板切换，不用来回找菜单',
      description: '原先分散的五个页面已合并到这里，点上方标签即可切换，数据完全互通。',
      target: () => document.querySelector('.v2hub-switch') as HTMLElement | null,
    },
    {
      title: '每个面板都有说明卡',
      description: '说明卡会告诉你这个面板做什么、第一次该点哪里、哪里容易踩坑；不想看可以点「不再显示说明卡」。',
      target: () => document.querySelector('.v2hub-panel-help') as HTMLElement | null,
    },
    {
      title: '完整教程随时可查',
      description: '右上角「使用教程」打开独立教程页，里面有分角色的上手步骤、全部面板说明和常见问题；也可以在那里重播这次引导。',
      target: () => document.querySelector('.v2-head-extra') as HTMLElement | null,
    },
  ];
  return (
    <Tour
      open={props.open}
      onClose={props.onFinish}
      onFinish={props.onFinish}
      steps={steps as unknown as TourStepProps[]}
      mask
      zIndex={1200}
    />
  );
}
