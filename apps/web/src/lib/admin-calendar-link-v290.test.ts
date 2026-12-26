import { readFileSync } from 'node:fs';
import { describe, it, expect } from 'vitest';

/**
 * V2.9.0 · 后台工作台「查看日历 / 打开冲突日历」跳转修复契约测试
 *
 * 锁住三件事：
 *  1) 两处日历入口不再跳转到 /admin/labs（实验室页面）—— 这是本次 BUG 根因；
 *  2) 两处入口改为打开 ConflictCalendarModal 弹窗；
 *  3) 其它链接（如「去处理」）与页面逻辑保持不变，避免误伤。
 */

const page = readFileSync('src/pages/admin/AdminHomePage.tsx', 'utf8');

describe('V2.9.0 后台工作台日历入口跳转修复', () => {
  it('两处日历入口不再指向实验室页面 /admin/labs', () => {
    expect(page).not.toContain('<Link to="/admin/labs">查看日历</Link>');
    expect(page).not.toContain('<Link to="/admin/labs">打开冲突日历</Link>');
    expect(page).not.toMatch(/to="\/admin\/labs"[^>]*>查看日历/);
    expect(page).not.toMatch(/to="\/admin\/labs"[^>]*>打开冲突日历/);
  });

  it('「查看日历」入口改为打开冲突日历弹窗', () => {
    expect(page).toContain('onClick={(e) => { e.preventDefault(); setCalendarOpen(true); }}>查看日历</a>');
  });

  it('「打开冲突日历」入口改为打开冲突日历弹窗', () => {
    expect(page).toContain('onClick={(e) => { e.preventDefault(); setCalendarOpen(true); }}>打开冲突日历</a>');
  });

  it('引入并渲染 ConflictCalendarModal 弹窗', () => {
    expect(page).toContain("import { ConflictCalendarModal } from '../../components/ConflictCalendarModal';");
    expect(page).toContain('<ConflictCalendarModal open={calendarOpen} onClose={() => setCalendarOpen(false)} />');
    expect(page).toContain('const [calendarOpen, setCalendarOpen] = useState(false);');
  });

  it('其它页面逻辑保持不变：「去处理」链接与校正弹窗仍在', () => {
    expect(page).toContain("<Link to={row.kind === '预约' ? '/admin/reservations' : '/admin/requests'}>去处理</Link>");
    expect(page).toContain('<CorrectModal open={open}');
    expect(page).toContain('开展次数（系统去重）');
  });
});
