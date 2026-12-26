/**
 * V2.6.4 · 线上走查发现的两处真实缺陷的回归锁
 *
 * 缺陷一：503 维护公告被全局异常过滤器脱敏
 *   现象：管理员在「系统设置」里开了维护模式并写了公告「今晚 22:00 维护」，
 *        普通用户访问确实收到 503，但 body.message 是「服务器内部错误」——
 *        管理员写给用户看的话根本传不出去，用户只知道「挂了」不知道什么时候好。
 *   根因：HttpExceptionFilter 对所有 httpStatus >= 500 的 AppError 一律换成
 *        统一文案，而 50302（维护模式）的文案恰恰是给用户看的公告，
 *        不是内部信息，属于脱敏规则的误伤。
 *
 * 缺陷二：学生 class_id 没有写入入口
 *   现象：「老师只看本班学生」的筛选对新注册/新建的学生永远不生效。
 *   根因：users.class_id 才是学生班级归属的权威字段（teacher_classes 走 id 对齐），
 *        但注册、建号、批量导入三条路都只写了 class_name 字符串快照，
 *        class_id 一直是 NULL；管理员也没有任何入口能补上。
 *        于是「本班学生」的口径对存量迁移来的学生有效，对之后的新学生无效。
 */
import { readFileSync } from 'node:fs';
import { HttpExceptionFilter } from '../../src/common/filters/http-exception.filter';
import { Errors } from '../../src/common/errors/app-error';
import { UsersService } from '../../src/modules/users/users.service';
import { UsersRepository } from '../../src/modules/users/users.repository';
import { AuthUser } from '../../src/common/guards/auth.types';

const admin = {
  id: 'admin-1',
  role: 'admin',
  name: '管理员',
  tokenVer: 1,
  mustChangePassword: false,
} as AuthUser;

/** 造一个能接住 filter 输出的假 response。 */
function makeRes() {
  const out: { status?: number; body?: any } = {};
  const res: any = {
    setHeader: jest.fn(),
    status(code: number) {
      out.status = code;
      return res;
    },
    json(body: any) {
      out.body = body;
      return res;
    },
  };
  return { res, out };
}

/** 造一个只够 filter 用的假 host。 */
function makeHost(res: any) {
  return {
    switchToHttp: () => ({ getResponse: () => res }),
  } as any;
}

describe('缺陷一：维护模式公告文案必须透出', () => {
  const filter = new HttpExceptionFilter();

  it('503 维护模式把管理员写的公告原样返回', () => {
    const { res, out } = makeRes();
    filter.catch(
      Errors.serviceUnavailable('今晚 22:00-23:00 系统维护，请稍后再试'),
      makeHost(res),
    );
    expect(out.status).toBe(503);
    expect(out.body.code).toBe(50302);
    expect(out.body.message).toBe('今晚 22:00-23:00 系统维护，请稍后再试');
  });

  it('其它 5xx 仍然脱敏（不因为修了这一个就把内部细节放出去）', () => {
    const { res, out } = makeRes();
    filter.catch(
      Errors.internal('数据库 users 表连接失败 postgresql://user:pw@host/db'),
      makeHost(res),
    );
    expect(out.status).toBe(500);
    expect(out.body.message).toBe('服务器内部错误');
    expect(out.body.message).not.toContain('postgresql://');
  });

  it('4xx 业务提示照常返回（回归护栏）', () => {
    const { res, out } = makeRes();
    filter.catch(Errors.forbidden('只能查看自己所带班级的成长画像'), makeHost(res));
    expect(out.status).toBe(403);
    expect(out.body.message).toBe('只能查看自己所带班级的成长画像');
  });
});

describe('缺陷二：学生 class_id 必须有写入入口', () => {
  function makeService(repo: any, prisma: any, classes: any) {
    const audit = { write: jest.fn(async () => undefined) };
    const svc = new UsersService(
      repo as unknown as UsersRepository,
      audit as never,
      {} as never,
      prisma as never,
      classes as never,
    );
    return { svc, audit };
  }

  const classesStub = {
    resolveClassIdByName: jest.fn(async (name: string | null) =>
      name === '高一五班' ? 'class-5' : null,
    ),
  };

  it('管理员改学生班级时，class_id 与 class_name 快照一起写', async () => {
    const updates: any[] = [];
    const repo = {
      findById: jest.fn(async () => ({
        id: 'stu-1',
        principal: '高一五班 张三',
        name: '张三',
        role: 'student',
        status: 'active',
      })),
      update: jest.fn(async (_id: string, data: any) => {
        updates.push(data);
        return { id: 'stu-1', name: '张三', role: 'student' };
      }),
      revokeSessions: jest.fn(async () => undefined),
    };
    const prisma = {
      class: {
        findFirst: jest.fn(async () => ({ id: 'class-5', name: '高一五班' })),
      },
    };
    const { svc } = makeService(repo, prisma, classesStub);
    await svc.patch(admin, 'stu-1', { class_id: 'class-5' });
    expect(updates[0]).toMatchObject({
      classId: 'class-5',
      className: '高一五班',
    });
  });

  it('传空串表示解除班级归属（两个字段一起清）', async () => {
    const updates: any[] = [];
    const repo = {
      findById: jest.fn(async () => ({
        id: 'stu-1',
        principal: '高一五班 张三',
        name: '张三',
        role: 'student',
        status: 'active',
      })),
      update: jest.fn(async (_id: string, data: any) => {
        updates.push(data);
        return { id: 'stu-1' };
      }),
      revokeSessions: jest.fn(async () => undefined),
    };
    const { svc } = makeService(repo, { class: { findFirst: jest.fn() } }, classesStub);
    await svc.patch(admin, 'stu-1', { class_id: '' });
    expect(updates[0]).toMatchObject({ classId: null, className: null });
  });

  it('班级不存在时报 400 而不是让数据库抛 500', async () => {
    const repo = {
      findById: jest.fn(async () => ({
        id: 'stu-1',
        name: '张三',
        role: 'student',
        status: 'active',
      })),
      update: jest.fn(async () => ({ id: 'stu-1' })),
      revokeSessions: jest.fn(async () => undefined),
    };
    const prisma = { class: { findFirst: jest.fn(async () => null) } };
    const { svc } = makeService(repo, prisma, classesStub);
    await expect(svc.patch(admin, 'stu-1', { class_id: 'class-404' })).rejects.toMatchObject({
      code: 40001,
    });
  });

  it('不传 class_id 时不动班级（老调用方不受影响）', async () => {
    const updates: any[] = [];
    const repo = {
      findById: jest.fn(async () => ({
        id: 'stu-1',
        name: '张三',
        role: 'student',
        status: 'active',
      })),
      update: jest.fn(async (_id: string, data: any) => {
        updates.push(data);
        return { id: 'stu-1' };
      }),
      revokeSessions: jest.fn(async () => undefined),
    };
    const { svc } = makeService(repo, { class: { findFirst: jest.fn() } }, classesStub);
    await svc.patch(admin, 'stu-1', { name: '张三改名' });
    expect(updates[0].classId).toBeUndefined();
    expect(updates[0].className).toBeUndefined();
  });

  it('注册路径把班级名解析成 class_id 并写进 createRegistration', () => {
    // 注册方法走的是 AuthService（模块级限流单例），实例化它去跑注册会很脆且慢。
    // 这里用源码契约锁住「解析 → 落库」这条链，避免只看 stub 解析的空壳断言。
    const source = readFileSync('src/modules/auth/auth.service.ts', 'utf8');
    const at = source.indexOf('async register(');
    expect(at).toBeGreaterThan(-1);
    const next = source.indexOf('\n  async ', at + 10);
    const register = source.slice(at, next < 0 ? undefined : next);
    // 只对学生、且 classes 服务存在时解析；解析不到返回 null 也不拦注册。
    expect(register).toMatch(/isStudent && this\.classes/);
    expect(register).toMatch(/resolveClassIdByName\(className\)/);
    // 关键：解析结果必须真的传给 createRegistration，否则前面的解析等于白做。
    expect(register).toMatch(/createRegistration\(\{[\s\S]*?\bclassId,/);
  });
});
