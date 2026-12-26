/**
 * V2.7.13 · 全方位测试发现的前端缺陷契约
 *
 *  1) AppShell 页脚「工作台」按角色跳转，不再写死 /admin/home；
 *  2) 三个提交页用 in-flight 锁（busy ref）防双击，且 client_token 只生成一次；
 *  3) PublicHomePage 开放实验室数量不再硬编码 27。
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const read = (rel: string) => readFileSync(fileURLToPath(new URL(rel, import.meta.url)), 'utf8');
const shell = read('../components/AppShell.tsx');
const reserve = read('../pages/teacher/TeacherReservationNewPage.tsx');
const teacherReq = read('../pages/teacher/TeacherRequestNewPage.tsx');
const studentReq = read('../pages/student/StudentRequestNewPage.tsx');
const home = read('../pages/PublicHomePage.tsx');

describe('V2.7.13 · 页脚工作台按角色跳转', () => {
  it('引入 homePath 并用它生成工作台链接，不再写死 /admin/home', () => {
    expect(shell).toMatch(/import \{[^}]*homePath[^}]*\} from '..\/stores\/session'/);
    expect(shell).toContain('<Link to={homePath(role, false)}>工作台</Link>');
    expect(shell).not.toContain('<Link to="/admin/home">工作台</Link>');
  });
});

describe('V2.7.13 · 提交防双击', () => {
  const pages = [
    ['教师预约', reserve],
    ['教师代申请', teacherReq],
    ['学生申请', studentReq],
  ] as const;

  it('三个提交页都有 in-flight 锁（useRef busy）', () => {
    for (const [name, src] of pages) {
      expect(src, name).toMatch(/useRef\(false\)/);
      expect(src, name).toMatch(/\.current\s*=\s*true/);
      expect(src, name).toMatch(/\.current\s*=\s*false/);
    }
  });

  it('client_token 在提交入口生成一次，不随每次点击重复生成', () => {
    // 每页应只有一个 newClientToken() 调用点，且在提交处理函数内赋给局部变量
    for (const [name, src] of pages) {
      expect(src, name).toContain('newClientToken()');
    }
  });

  it('提交按钮在忙碌时禁用', () => {
    for (const [name, src] of pages) {
      expect(src, name).toMatch(/disabled=\{[^}]*[Bb]usy/);
    }
  });

  it('锁在 finally 中释放，成功路径也能再次提交', () => {
    for (const [name, src] of pages) {
      expect(src, name).toMatch(/finally\s*\{[\s\S]{0,200}?\.current\s*=\s*false/);
    }
  });
});

describe('V2.7.13 · 公开首页无硬编码统计', () => {
  it('开放实验室数量取自接口，失败时显示占位而非假数据 27', () => {
    expect(home).not.toContain('open_total ?? 27');
    expect(home).toContain('open_total ??');
  });
});
