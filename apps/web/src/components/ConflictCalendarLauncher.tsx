import { Button, message } from 'antd';
import { useState } from 'react';
import { CalendarOutlined } from '../icons';
import { getUser } from '../stores/session';
import { ConflictCalendarModal } from './ConflictCalendarModal';

/**
 * V2.9 · 冲突日历入口（按钮 + 弹窗）
 *
 * 在首页与三角色工作台共用。学生 / 教师 / 实验员登录后均可点击；
 * 公开首页的匿名访客点击时引导登录（冲突数据涉及占用状态，需登录态）。
 */
export function ConflictCalendarLauncher(props: {
  /** 按钮外观：primary 实心 / text 顶栏图标 / ghost 描边 */
  variant?: 'primary' | 'text' | 'ghost';
  /** 未登录时的回调（公开首页跳登录页）；不传则弹提示 */
  onRequireLogin?: () => void;
  className?: string;
  label?: string;
}) {
  const { variant = 'primary', onRequireLogin, className, label = '冲突日历' } = props;
  const [open, setOpen] = useState(false);

  function handleClick() {
    const user = getUser();
    if (!user) {
      if (onRequireLogin) onRequireLogin();
      else message.info('请登录后查看实验室冲突日历');
      return;
    }
    setOpen(true);
  }

  return (
    <>
      <Button
        type={variant === 'primary' ? 'primary' : variant === 'text' ? 'text' : 'default'}
        ghost={variant === 'ghost'}
        className={`touch ${className ?? ''}`}
        icon={<CalendarOutlined />}
        onClick={handleClick}
        aria-label="打开冲突日历"
      >
        {variant === 'text' ? null : label}
      </Button>
      <ConflictCalendarModal open={open} onClose={() => setOpen(false)} />
    </>
  );
}
