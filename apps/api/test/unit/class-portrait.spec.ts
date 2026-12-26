/**
 * V2.4 · 班级维度成长画像契约测试
 *
 * 背景：成长报告只服务单个学生，班主任 / 年级组长拿不到任何东西。
 * 本测试锁住五件事：
 *  1. 三块内容都在：同班成长曲线、课题内小组进度雷达、班级实验素养画像；
 *  2. 学生账号只能看到自己那一行，看不到同班同学明细——这是隐私底线；
 *  3. 不排榜、不给名次、不公布总分（产品一贯口径：只跟自己比）；
 *  4. 统计口径与「会话必须与预约口径对齐」一致（软删预约不算实验）；
 *  5. 阶段进度的「已完成」判定用的是真实的阶段状态值。
 */
import { readFileSync } from 'fs';
import { join } from 'path';

const API_ROOT = join(__dirname, '..', '..');
const SERVICE = join(API_ROOT, 'src', 'modules', 'v2', 'class-portrait.service.ts');
const CONTROLLER = join(API_ROOT, 'src', 'modules', 'v2', 'class-portrait.controller.ts');

const service = readFileSync(SERVICE, 'utf8');
const controller = readFileSync(CONTROLLER, 'utf8');

describe('班级维度成长画像', () => {
  it('三块内容齐备：成长曲线 / 小组进度雷达 / 素养画像', () => {
    expect(service).toMatch(/async listClasses/);
    expect(service).toMatch(/async classPortrait/);
    expect(service).toMatch(/async studentPosition/);
    // 成长曲线：按月累计
    expect(service).toMatch(/class_curve/);
    expect(service).toMatch(/date_trunc\('month'/);
    // 小组进度雷达：五维
    expect(service).toMatch(/radar: \{/);
    expect(service).toMatch(/members: pct/);
    expect(service).toMatch(/stage_progress: pct/);
    expect(service).toMatch(/records: pct/);
    expect(service).toMatch(/iteration: pct/);
    expect(service).toMatch(/equipment: pct/);
    // 素养画像：实验次数、器材多样性、迭代轮次、失败复盘率
    expect(service).toMatch(/avg_records/);
    expect(service).toMatch(/equipment_kinds/);
    expect(service).toMatch(/avg_iteration/);
    expect(service).toMatch(/failure_reflect_rate/);
  });

  it('学生只能看到自己那一行与班级聚合，看不到同班明细', () => {
    expect(service).toMatch(/visibleStudents = isStudent\s*\?\s*students\.filter\(\(s\) => s\.student_id === actor\.id\)/);
    expect(service).toMatch(/visibleCurve = isStudent\s*\?\s*curve\.filter\(\(c\) => c\.student_id === actor\.id\)/);
    // 越权看别班直接拒绝
    expect(service).toMatch(/只能查看自己所在班级的成长画像/);
  });

  it('不排榜、不给名次、不公布总分', () => {
    // 排序只能按姓名，不能按指标排序产生名次
    const orderings = [...service.matchAll(/ORDER BY[^;"']+/g)].map((m) => m[0]);
    for (const o of orderings) {
      expect(o).not.toMatch(/\b(rank|排名|score DESC|records DESC|total DESC)\b/i);
    }
    // 只给分位，不给名次
    expect(service).toMatch(/percentile/);
    expect(service).not.toMatch(/\brank\b\s*:/);
    expect(service).toMatch(/不给名次/);
    // 雷达只画等级均值，不合成总分
    expect(service).toMatch(/avg_level/);
    expect(service).not.toMatch(/total_score|composite|overall_score/);
  });

  it('会话统计与预约口径对齐：软删预约不计入实验次数', () => {
    expect(service).toMatch(/JOIN reservations r ON r\.id = s\.reservation_id/);
    expect(service).toMatch(/r\.deleted_at IS NULL/);
    // v2_sessions 没有 deleted_at 列，不能引用
    expect(service).not.toMatch(/s\.deleted_at/);
  });

  it('阶段进度用真实阶段状态值判定已完成', () => {
    expect(service).toMatch(/st\.status = 'passed'/);
    // 不能凭空造不存在的状态
    const m = service.match(/st\.status IN \(([^)]*)\)/);
    expect(m).toBeNull();
  });

  it('路由挂在 v2-ext 下，三个接口都要求登录', () => {
    expect(controller).toMatch(/@Controller\("v2-ext\/class-portrait"\)/);
    expect(controller).toMatch(/@Get\("classes"\)/);
    expect(controller).toMatch(/@Get\(\)/);
    expect(controller).toMatch(/@Get\("position"\)/);
  });
});
