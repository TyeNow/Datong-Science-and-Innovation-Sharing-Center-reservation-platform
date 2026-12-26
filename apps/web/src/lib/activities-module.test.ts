import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../', import.meta.url));
const read = (p: string) => readFileSync(root + p, 'utf8');

describe('活动与比赛模块交付契约', () => {
  it('复用现有富文本编辑器，不新增编辑器', () => {
    const page = read('src/pages/admin/AdminActivitiesPage.tsx');
    expect(page).toContain("from '../../components/RichTextEditor'");
    expect(page).toContain('<RichTextEditor');
  });

  it('管理员页覆盖通知 CRUD、状态流转与提交记录', () => {
    const page = read('src/pages/admin/AdminActivitiesPage.tsx');
    expect(page).toContain('activitiesApi.create');
    expect(page).toContain('activitiesApi.update');
    expect(page).toContain('activitiesApi.remove');
    expect(page).toContain('activitiesApi.changeStatus');
    expect(page).toContain('activitiesApi.listSubmissions');
    expect(page).toContain('activitiesApi.removeSubmissionByAdmin');
    expect(page).toContain('已提交作品');
  });

  it('学生详情页内嵌提交表单', () => {
    const detail = read('src/pages/student/StudentActivityDetailPage.tsx');
    expect(detail).toContain('activitiesApi.submit');
    expect(detail).toContain('activitiesApi.updateSubmission');
    expect(detail).toContain('activitiesApi.removeSubmission');
    expect(detail).toContain('uploadsApi.upload');
    expect(detail).toContain('can_submit');
  });

  it('三端路由注册', () => {
    const app = read('src/app.tsx');
    expect(app).toContain('AdminActivitiesPage');
    expect(app).toContain('StudentActivitiesPage');
    expect(app).toContain('StudentActivityDetailPage');
    expect(app).toContain('TeacherActivitiesPage');
    expect(app).toContain('path="activities"');
  });

  it('侧栏按要求改名', () => {
    const shell = read('src/components/AppShell.tsx');
    expect(shell).toContain("key: '/teacher/activities'");
    expect(shell).toContain("key: '/student/activities'");
    expect(shell).toContain("key: '/admin/activities'");
    expect(shell).toContain("label: '活动与比赛'");
    expect(shell).toContain("label: '活动比赛管理'");
    expect(shell).toContain("label: '开放课报名'");
    expect(shell).toContain("label: '开放课管理'");
  });

  it('可见性三选项与状态三选项', () => {
    const svc = read('src/services/activities.ts');
    expect(svc).toContain("'teacher' | 'student' | 'both'");
    expect(svc).toContain("'draft' | 'published' | 'off_shelf'");
  });
});
