import { describe, expect, it } from 'vitest';
import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../', import.meta.url));
const read = (p: string) => readFileSync(root + p, 'utf8');

describe('教师活动通知页交付契约', () => {
  it('申报表与征集通知作为静态附件存在', () => {
    expect(existsSync(root + 'public/activity/ai-case-2026/申报表.docx')).toBe(true);
    expect(existsSync(root + 'public/activity/ai-case-2026/征集通知.pdf')).toBe(true);
  });

  it('教师端注册活动通知路由', () => {
    const app = read('src/app.tsx');
    // 兼容静态导入与路由懒加载两种接入形式：只要求页面被引用即可。
    expect(app).toMatch(/TeacherActivityNoticePage/);
    expect(app).toMatch(/<Route\s+path="activity"\s+element=\{<TeacherActivityNoticePage\s*\/>}/);
  });

  it('教师侧栏有活动与比赛入口', () => {
    const shell = read('src/components/AppShell.tsx');
    expect(shell).toContain("key: '/teacher/activities'");
    expect(shell).toContain('活动与比赛');
  });

  it('通知页提供两个下载链接、官方渠道与截止说明', () => {
    const page = read('src/pages/teacher/TeacherActivityNoticePage.tsx');
    expect(page).toContain('/activity/ai-case-2026/申报表.docx');
    expect(page).toContain('/activity/ai-case-2026/征集通知.pdf');
    expect(page).toContain('smartedu.jnei.cn');
    expect(page).toContain('11 月 30 日');
    expect(page).toContain('教师');
  });

  it('通知页不挂开放课报名，避免学生误报名', () => {
    const page = read('src/pages/teacher/TeacherActivityNoticePage.tsx');
    expect(page).not.toContain('coursesApi.enroll');
  });
});
