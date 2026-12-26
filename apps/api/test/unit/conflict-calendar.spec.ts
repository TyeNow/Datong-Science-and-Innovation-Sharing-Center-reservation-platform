/**
 * V2.9 · 冲突日历回归
 *
 * 冲突日历是「实验室 × 节次」矩阵，派生自既有 reservations/labs/periods，
 * 不写库。这里锁住三个关键契约：
 *  1) 同一实验室同一节次出现 2 条有效预约 → 判为冲突并给出原因；
 *  2) 学生视角裁剪占用人姓名，教师/实验员可见；
 *  3) 未开放/维护中的实验室若仍有预约 → 也标为冲突。
 * 另有一组静态契约确保 controller 未误加 @Roles（三角色共用）。
 */
import { readFileSync } from 'fs';
import { join } from 'path';
import { ConflictCalendarService } from '../../src/modules/v2/conflict-calendar.service';
import { AuthUser } from '../../src/common/guards/auth.types';

const LAB = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
const P1 = '11111111-1111-1111-1111-111111111111';
const P2 = '22222222-2222-2222-2222-222222222222';
const R1 = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb';
const R2 = 'cccccccc-cccc-cccc-cccc-cccccccccccc';

function makeService(reservations: Record<string, unknown>[], labs: Record<string, unknown>[], overrides: Record<string, unknown>[] = []) {
  // matrix() 依次调用 $queryRaw：periods → labs → reservations → overrides
  const periods = [
    { id: P1, name: '第1节', sort_no: 1, starts_local: '08:00', ends_local: '08:45' },
    { id: P2, name: '第2节', sort_no: 2, starts_local: '08:55', ends_local: '09:40' },
  ];
  const seq = [periods, labs, reservations, overrides];
  let i = 0;
  const prisma = {
    $queryRaw: async () => seq[i++],
  } as never;
  return new ConflictCalendarService(prisma);
}

function actor(role: 'student' | 'teacher' | 'admin'): AuthUser {
  return { id: 'user-1', role, name: '测试用户', tokenVer: 1, mustChangePassword: false } as AuthUser;
}

describe('V2.9 · 冲突日历', () => {
  it('同一实验室同一节次两条有效预约 → 冲突', async () => {
    const svc = makeService(
      [
        { id: R1, lab_id: LAB, date: '2026-12-14', period_ids: [P1], status: 'approved', source: 'teacher', remark: 'A', user_name: '张三', class_name: '高一1班', starts_at: null, ends_at: null },
        { id: R2, lab_id: LAB, date: '2026-12-14', period_ids: [P1], status: 'pending', source: 'experiment_request', remark: 'B', user_name: '李四', class_name: '高一2班', starts_at: null, ends_at: null },
      ],
      [{ id: LAB, name: '化学实验室', room_code: '103', building: '1楼', open_status: 'open', capacity: 30 }],
    );
    const out = await svc.matrix(actor('admin'), { date: '2026-12-14' });
    const cell = out.cells.find((c) => c.period_id === P1 && c.lab_id === LAB)!;
    expect(cell.state).toBe('conflict');
    expect(cell.conflict).toBe(true);
    expect((cell.bookings as unknown[]).length).toBe(2);
    expect(out.summary.conflict_cells).toBe(1);
    // 另一节次空闲
    const cell2 = out.cells.find((c) => c.period_id === P2 && c.lab_id === LAB)!;
    expect(cell2.state).toBe('free');
  });

  it('学生看不到占用人姓名，教师可见', async () => {
    const booking = { id: R1, lab_id: LAB, date: '2026-12-14', period_ids: [P1], status: 'approved', source: 'teacher', remark: '备注', user_name: '王五', class_name: '高一3班', starts_at: null, ends_at: null };
    const labs = [{ id: LAB, name: '化学实验室', room_code: '103', building: '1楼', open_status: 'open', capacity: 30 }];
    const studentOut = await makeService([booking], labs).matrix(actor('student'), { date: '2026-12-14' });
    const teacherOut = await makeService([booking], labs).matrix(actor('teacher'), { date: '2026-12-14' });
    const sc = studentOut.cells.find((c) => c.period_id === P1)!;
    const tc = teacherOut.cells.find((c) => c.period_id === P1)!;
    expect((sc.bookings as { user_name: string | null }[])[0].user_name).toBeNull();
    expect((tc.bookings as { user_name: string | null }[])[0].user_name).toBe('王五');
    expect(studentOut.summary.show_names).toBe(false);
    expect(teacherOut.summary.show_names).toBe(true);
  });

  it('未开放实验室有预约 → 标为冲突', async () => {
    const svc = makeService(
      [{ id: R1, lab_id: LAB, date: '2026-12-14', period_ids: [P1], status: 'approved', source: 'teacher', remark: null, user_name: '赵六', class_name: null, starts_at: null, ends_at: null }],
      [{ id: LAB, name: '物理实验室', room_code: '205', building: '2楼', open_status: 'closed', capacity: 30 }],
    );
    const out = await svc.matrix(actor('admin'), { date: '2026-12-14' });
    const cell = out.cells.find((c) => c.period_id === P1)!;
    expect(cell.state).toBe('booked');
    expect(cell.conflict).toBe(true);
    expect(String(cell.conflict_reason)).toContain('未开放');
  });

  it('多日视图返回正确日期轴', async () => {
    const svc = makeService([], []);
    const out = await svc.matrix(actor('teacher'), { date: '2026-12-14', days: '3' });
    expect(out.dates).toEqual(['2026-12-14', '2026-12-15', '2026-12-16']);
  });
});

describe('V2.9 · 冲突日历 · 静态契约', () => {
  const CTRL = join(__dirname, '..', '..', 'src', 'modules', 'v2', 'conflict-calendar.controller.ts');
  const ctrl = readFileSync(CTRL, 'utf8');

  it('三角色共用，controller 未误加 @Roles 限制', () => {
    expect(ctrl).not.toMatch(/@Roles\(/);
  });

  it('提供 meta 与 matrix 两个只读接口', () => {
    expect(ctrl).toMatch(/@Get\("meta"\)/);
    expect(ctrl).toMatch(/@Get\("matrix"\)/);
  });
});
