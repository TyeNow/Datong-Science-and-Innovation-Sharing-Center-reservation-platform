/**
 * V2.7.13 · 器材借还并发与错账
 *
 * 三个回归点：
 *  1) 借出：availableQty 与 create 之间无锁，并发借出可超卖；
 *  2) 归还：状态读在事务外、update 无 status 守卫，并发归还使损耗翻倍；
 *  3) 部分归还：整单改状态，未归还部分不计占用致库存虚高。
 *
 * 这里用假 prisma 跑真 service，验证修复后的关键机制：
 *  - borrow 在事务内先锁台账行（FOR UPDATE），锁后才读 available 并创建；
 *  - returnLoan 用 updateMany + status 守卫做 CAS，重复归还 count=0 抛冲突；
 *  - 部分归还时未归还数量继续占用可用量。
 */
import { EquipmentLoanService } from '../../src/modules/equipment/equipment-loan.service';
import { AuthUser } from '../../src/common/guards/auth.types';

const STUDENT = {
  id: '11111111-1111-1111-1111-111111111111',
  role: 'student',
  name: '学生甲',
  tokenVer: 1,
  mustChangePassword: false,
} as AuthUser;

const LINK = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
const EQUIP = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb';
const LAB = 'cccccccc-cccc-cccc-cccc-cccccccccccc';
const LOAN = 'dddddddd-dddd-dddd-dddd-dddddddddddd';

describe('V2.7.13 · 器材借还并发与错账', () => {
  it('借出在事务内先锁台账行，锁后才校验可用量并创建', async () => {
    const order: string[] = [];
    const tx = {
      $queryRaw: async (...args: unknown[]) => {
        // Prisma 模板字符串调用：第一个参数是 TemplateStringsArray 或 { sql, values }
        const first = args[0] as { sql?: string[] | string } | string[] | undefined;
        const raw = Array.isArray(first) ? first.join('') : typeof first === 'object' && first?.sql
          ? (Array.isArray(first.sql) ? first.sql.join('') : first.sql)
          : '';
        if (/FOR UPDATE/.test(raw)) order.push('lock');
        return [{ available: 5 }];
      },
      v2EquipmentLoan: {
        create: async () => {
          order.push('create');
          return { id: LOAN };
        },
      },
    };
    const prisma = {
      $transaction: async (fn: (t: unknown) => Promise<unknown>) => fn(tx),
      v2EquipmentLab: {
        findFirst: async () => ({ id: LINK, labId: LAB, equipmentId: EQUIP, status: 'active', quantity: 5 }),
      },
      v2Equipment: { findFirst: async () => ({ name: '烧杯' }) },
      v2EquipmentLoan: { create: async () => { order.push('create-outside-tx'); return { id: LOAN }; } },
      $queryRaw: async () => [{ available: 5 }],
    };
    const svc = new EquipmentLoanService(prisma as never);
    await svc.borrow(STUDENT, { equipment_lab_id: LINK, lab_id: LAB, quantity: 1 });
    expect(order).toEqual(['lock', 'create']);
  });

  it('归还用 updateMany + status 守卫做 CAS，重复归还（count=0）抛冲突', async () => {
    let sawStatusGuard = false;
    const tx = {
      // V2.8.7 · returnLoan 在事务内先锁行读取最新归还状态
      $queryRaw: async () => [{ quantity: 3, returned_qty: 0, status: 'borrowed' }],
      v2EquipmentLoan: {
        // 修复后必须用 updateMany 做 CAS；旧的 update 无守卫会导致并发重复归还
        updateMany: async (args: { where: { status?: string } }) => {
          sawStatusGuard = args.where.status === 'borrowed';
          return { count: 0 }; // 模拟已被另一请求抢先归还
        },
        update: async () => { throw new Error('不应使用无守卫的 update'); },
      },
      v2EquipmentLab: { updateMany: async () => ({ count: 1 }) },
    };
    const prisma = {
      $transaction: async (fn: (t: unknown) => Promise<unknown>) => fn(tx),
      v2EquipmentLoan: {
        findFirst: async () => ({
          id: LOAN, equipmentLabId: LINK, borrowerId: STUDENT.id, quantity: 3, status: 'borrowed',
        }),
      },
    };
    const svc = new EquipmentLoanService(prisma as never);
    await expect(
      svc.returnLoan(STUDENT, LOAN, { condition: 'damaged', returned_qty: 3 }),
    ).rejects.toThrow();
    expect(sawStatusGuard).toBe(true);
  });

  it('V2.8.7 · 部分归还不超额：本次归还量被钳制为剩余未还量', async () => {
    // 借出3件、已还2件（只剩1件），请求归还2件 → 只能还1件，
    // 否则 returned_qty 会到4(>3)、损耗台账虚增。
    let incrementSeen = -1;
    const tx = {
      $queryRaw: async () => [{ quantity: 3, returned_qty: 2, status: 'borrowed' }],
      v2EquipmentLoan: {
        updateMany: async (args: { data: { returnedQty: { increment: number } } }) => {
          incrementSeen = args.data.returnedQty.increment;
          return { count: 1 };
        },
        update: async () => ({ count: 1 }),
      },
      v2EquipmentLab: { updateMany: async () => ({ count: 1 }) },
    };
    const prisma = {
      $transaction: async (fn: (t: unknown) => Promise<unknown>) => fn(tx),
      v2EquipmentLoan: {
        findFirst: async () => ({
          id: LOAN, equipmentLabId: LINK, borrowerId: STUDENT.id, quantity: 3,
          status: 'borrowed', returnedQty: 2,
        }),
      },
    };
    const svc = new EquipmentLoanService(prisma as never);
    await svc.returnLoan(STUDENT, LOAN, { condition: 'damaged', returned_qty: 2 });
    expect(incrementSeen).toBe(1); // 只还剩余1件，不是请求的2件
  });

  it('V2.8.7 · 全部归还完后再归还：抛冲突，不再叠加', async () => {
    // 锁行读到 remaining<=0 → 冲突，杜绝已还清的单继续累计损耗
    let updateCalled = false;
    const tx = {
      $queryRaw: async () => [{ quantity: 3, returned_qty: 3, status: 'returned' }],
      v2EquipmentLoan: {
        updateMany: async () => { updateCalled = true; return { count: 0 }; },
        update: async () => ({ count: 1 }),
      },
      v2EquipmentLab: { updateMany: async () => ({ count: 1 }) },
    };
    const prisma = {
      $transaction: async (fn: (t: unknown) => Promise<unknown>) => fn(tx),
      v2EquipmentLoan: {
        findFirst: async () => ({
          id: LOAN, equipmentLabId: LINK, borrowerId: STUDENT.id, quantity: 3,
          status: 'returned', returnedQty: 3,
        }),
      },
    };
    const svc = new EquipmentLoanService(prisma as never);
    await expect(
      svc.returnLoan(STUDENT, LOAN, { condition: 'damaged', returned_qty: 1 }),
    ).rejects.toThrow();
    expect(updateCalled).toBe(false); // 守卫在写之前拦截
  });

  it('部分归还：可用量口径按 借出量−已归还量 扣减未归还占用', async () => {
    // 捕获真实 SQL，确认按 (quantity - returned_qty) 扣减，而不是整单 quantity
    let sqlText = '';
    const prisma = {
      $queryRaw: async (...args: unknown[]) => {
        const first = args[0] as { sql?: string | string[] } | string[] | undefined;
        const raw = Array.isArray(first)
          ? first.join('')
          : (typeof first?.sql === 'string' ? first.sql : first?.sql?.join('') ?? '');
        sqlText = raw;
        return [{ available: 7 }]; // 10 - 损坏2 - 未归还1
      },
    };
    const svc = new EquipmentLoanService(prisma as never);
    const available = await svc.availableQty(LINK);
    expect(available).toBe(7);
    expect(sqlText).toMatch(/l\.quantity - COALESCE\(l\.returned_qty, 0\)/);
    expect(sqlText).toMatch(/status = 'borrowed'/);
  });
});
