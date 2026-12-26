/**
 * 学生成果权限契约（V2.6.8 起学生不再自助发布）
 *
 * V2.6.4 曾是「学生自助发布 → pending_review → 申请公开」；
 * V2.6.8 按反馈改为：成果一律由教师 / 管理员在后台创建并可指定归属学生，
 * 学生只能查看自己名下成果、申请公开、撤回申请、提交删除申请。
 *
 * 本测试锁住五件事：
 *  1. 学生控制器仍只对 student 开放，且已注册；
 *  2. 学生侧没有创建成果的 POST 路由，service 也没有 createByStudent；
 *  3. 查看 / 申请公开 / 撤回 / 详情这些只读与申请能力仍在；
 *  4. 学生侧不能直接删除成果本体（删除走 showcase-deletion-requests 审核流）；
 *  5. 教师 / 管理员后台仍保留创建成果能力。
 */
import { readFileSync } from 'fs';
import { join } from 'path';

const API_ROOT = join(__dirname, '..', '..');
const SERVICE = join(API_ROOT, 'src', 'modules', 'showcases', 'showcases.service.ts');
const STUDENT_CTRL = join(
  API_ROOT,
  'src',
  'modules',
  'showcases',
  'student-showcases.controller.ts',
);
const ADMIN_CTRL = join(API_ROOT, 'src', 'modules', 'showcases', 'showcases.controller.ts');
const MODULE = join(API_ROOT, 'src', 'modules', 'showcases', 'showcases.module.ts');

const service = readFileSync(SERVICE, 'utf8');
const ctrl = readFileSync(STUDENT_CTRL, 'utf8');
const adminCtrl = readFileSync(ADMIN_CTRL, 'utf8');
const mod = readFileSync(MODULE, 'utf8');

describe('学生成果权限（V2.6.8 学生不能发布）', () => {
  it('学生控制器仍只对 student 开放并已注册', () => {
    expect(ctrl).toMatch(/@Controller\(\s*["']student-showcases["']\s*\)/);
    expect(ctrl).toMatch(/@Roles\(\s*["']student["']\s*\)/);
    expect(mod).toMatch(/StudentShowcasesController/);
  });

  it('学生侧没有创建成果入口：无 POST 根路由、service 无 createByStudent', () => {
    // 不能出现「发布 / 创建」这条 POST（原 @Post() create）
    expect(ctrl).not.toMatch(/@Post\(\)\s*\n\s*create\s*\(/);
    expect(ctrl).not.toMatch(/createByStudent/);
    expect(service).not.toMatch(/async createByStudent\(/);
  });

  it('查看 / 申请公开 / 撤回 / 详情仍然保留', () => {
    expect(ctrl).toMatch(/@Get\(\)\s*\n\s*mine\s*\(/);
    expect(ctrl).toMatch(/@Post\(\s*["']:id\/request-public["']\s*\)/);
    expect(ctrl).toMatch(/@Delete\(\s*["']:id\/request-public["']\s*\)/);
    expect(ctrl).toMatch(/@Get\(\s*["']:id["']\s*\)/);
  });

  it('学生侧不能直删成果本体，删除仍走审核流', () => {
    expect(ctrl).not.toMatch(/@Delete\(\s*["']:id["']\s*\)/);
    expect(adminCtrl).toMatch(/@Delete\(":id"\)\s*\n\s*@Roles\("admin"\)/);
  });

  it('教师 / 管理员后台仍保留创建成果能力', () => {
    expect(adminCtrl).toMatch(/@Post\(\)\s*\n\s*@Roles\("admin",\s*"teacher"\)/);
  });
});
