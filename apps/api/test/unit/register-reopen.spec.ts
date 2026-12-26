/**
 * V2.4.35 · 注册「同名不同人不继承成长档案」的行为与契约测试
 *
 * 文件名沿用 V2.4.33 的历史，但契约已整体改写。
 *
 * 背景：users.principal 原本是全表 UNIQUE，软删账号仍占登录名。V2.4.33 为此
 * 加了「复活软删占位账号」——UPDATE 同一个 id 回存活。但 77 张外键表（整套
 * 成长档案）都挂在旧 id 上，同名不同人重新注册就会继承前一个人的实验记录、
 * 成长快照、家长授权、量表结果和成长报告。
 *
 * V2.4.35 根治：0042 把唯一键改为部分唯一索引（WHERE deleted_at IS NULL），
 * 软删账号让出登录名；注册只判存活账号，同名重注册 INSERT 全新 id。
 *
 * 锁住六件事：
 *  1. 迁移 DROP 了全表唯一约束，并建带 WHERE 的部分唯一索引；
 *  2. schema 不再给 principal 写 @unique（否则 migrate dev 会把约束加回来）；
 *  3. repository 只留 findByPrincipal(存活) / createRegistration，复活逻辑已删；
 *  4. service 命中存活账号保持幂等，未命中直接新建（全新 id、不带 deletedAt）；
 *  5. 并发同名仍按 40912 幂等成功处理；
 *  6. 回收站恢复软删账号时，若登录名已被新账号占用则明确拒绝（不撞库、不混淆）。
 */
import { readFileSync } from 'fs';
import { join } from 'path';
import { AuthRepository } from '../../src/modules/auth/auth.repository';
import { AuthService } from '../../src/modules/auth/auth.service';
import { RecycleBinService } from '../../src/modules/recycle-bin/recycle-bin.service';

const API_ROOT = join(__dirname, '..', '..');
const read = (...p: string[]) => readFileSync(join(API_ROOT, ...p), 'utf8');
const repoSrc = read('src', 'modules', 'auth', 'auth.repository.ts');
const serviceSrc = read('src', 'modules', 'auth', 'auth.service.ts');
const recycleSrc = read('src', 'modules', 'recycle-bin', 'recycle-bin.service.ts');
const migration = read('prisma', 'migrations', '0042_users_principal_live_unique', 'migration.sql');
const schemaSrc = read('prisma', 'schema.prisma');

const DTO = {
  role: 'student',
  name: '张三',
  class_name: '高一三班',
  grade: '高一',
  password: 'Test123456',
  confirm_password: 'Test123456',
};

function makeService(existing: unknown, createError?: unknown) {
  const repo = {
    findByPrincipal: jest.fn(async (_principal: string) => existing),
    createRegistration: jest.fn(async (_data: any) => {
      if (createError) throw createError;
      return {};
    }),
  };
  // 绕开构造函数：register 只用到 repo / prisma.studentRoster / checkRegistrationRate
  const svc: any = Object.create(AuthService.prototype);
  svc.repo = repo;
  svc.prisma = { studentRoster: { findUnique: jest.fn(async () => null) } };
  svc.checkRegistrationRate = jest.fn(async () => undefined);
  // 注册时会按班级名解析 class_id（V2.6.4），这里给一个「解析不到」的桩
  svc.classes = { resolveClassIdByName: jest.fn(async () => null) };
  return { svc, repo };
}

describe('0042 迁移 · 登录名唯一性只约束存活账号', () => {
  it('DROP 掉全表唯一键 users_principal_key（约束/索引两种形态都覆盖）', () => {
    expect(migration).toMatch(/ALTER TABLE "users" DROP CONSTRAINT "users_principal_key"/i);
    expect(migration).toMatch(/DROP INDEX "users_principal_key"/i);
    expect(migration).toContain('pg_constraint');
  });

  it('建带 WHERE deleted_at IS NULL 的部分唯一索引', () => {
    expect(migration).toMatch(/CREATE UNIQUE INDEX/i);
    expect(migration).toMatch(/WHERE deleted_at IS NULL/i);
    expect(migration).toMatch(/ON "users" \("principal"\)/i);
  });

  it('索引名仍含 users_principal，40912 映射不会失效', () => {
    expect(migration).toMatch(/users_principal\w*_key/);
  });

  it('schema.prisma 里 principal 不再写 @unique', () => {
    const line = schemaSrc.split('\n').find((l) => /^\s*principal\s+String/.test(l)) ?? '';
    expect(line).not.toContain('@unique');
  });

  it('schema 注释说明了唯一性由 0042 维护', () => {
    expect(schemaSrc).toContain('0042');
    expect(schemaSrc).toContain('WHERE deleted_at IS NULL');
  });
});

describe('repository · 复活逻辑已删除', () => {
  it('findByPrincipal 只查 deletedAt: null 的存活账号', async () => {
    const prisma: any = {
      user: { findFirst: jest.fn(async () => null) },
    };
    const repo = new AuthRepository(prisma);
    await repo.findByPrincipal('高一三班 张三');
    expect(prisma.user.findFirst).toHaveBeenCalledWith({
      where: { principal: '高一三班 张三', deletedAt: null },
    });
  });

  it('源码里不再有 findAnyByPrincipal / reopenRegistration / 复活用的事务写', () => {
    expect(repoSrc).not.toContain('findAnyByPrincipal');
    expect(repoSrc).not.toContain('reopenRegistration');
    expect(repoSrc).not.toContain('tx.user.updateMany');
    expect(repoSrc).not.toContain('deletedAt: { not: null }');
  });

  it('createRegistration 走 user.create，不复用任何旧 id', async () => {
    const prisma: any = {
      user: { create: jest.fn(async () => ({})) },
    };
    const repo = new AuthRepository(prisma);
    const data = { principal: '高一三班 张三', name: '张三' } as any;
    await repo.createRegistration(data);
    expect(prisma.user.create).toHaveBeenCalledWith({ data });
    expect(data.id).toBeUndefined();
    expect(data.deletedAt).toBeUndefined();
  });
});

describe('service 分支 · 同名重注册拿到全新身份', () => {
  it('无存活账号：新建 pending 申请，不带 deletedAt / 不带 id', async () => {
    const { svc, repo } = makeService(null);
    const res = await svc.register(DTO as any, '127.0.0.1');
    expect(res.accepted).toBe(true);
    expect(res.auto_approved).toBe(false);
    expect(repo.createRegistration).toHaveBeenCalledTimes(1);
    const data = repo.createRegistration.mock.calls[0][0];
    expect(data.name).toBe('张三');
    expect(data.approvalStatus).toBe('pending');
    expect(data.deletedAt).toBeUndefined();
    expect(data.id).toBeUndefined();
  });

  it('命中存活账号：保持幂等，绝不覆盖他人密码与审核状态', async () => {
    const { svc, repo } = makeService({ id: 'u-1', deletedAt: null });
    const res = await svc.register(DTO as any, '127.0.0.1');
    expect(res.accepted).toBe(true);
    expect(repo.createRegistration).not.toHaveBeenCalled();
    expect(repo.findByPrincipal).toHaveBeenCalledTimes(1);
  });

  it('软删账号不参与判重：查存活返回 null 就直接新建（关键隔离点）', async () => {
    // findByPrincipal 的 where 带 deletedAt:null，软删行根本不会返回；
    // 这里模拟「库里有一条软删墓碑，但查询按契约返回 null」的情形。
    const { svc, repo } = makeService(null);
    const res = await svc.register(DTO as any, '127.0.0.1');
    expect(res.accepted).toBe(true);
    expect(repo.createRegistration).toHaveBeenCalledTimes(1);
  });

  it('并发同名撞唯一键：仍按幂等成功处理', async () => {
    const conflict = {
      code: '23505',
      message: 'duplicate key value violates unique constraint "users_principal_live_key"',
      meta: { target: ['principal'] },
    };
    const { svc } = makeService(null, conflict);
    const res = await svc.register(DTO as any, '127.0.0.1');
    expect(res.accepted).toBe(true);
  });
});

describe('service · 源码契约', () => {
  it('用 findByPrincipal 判重，且不含任何复活分支', () => {
    expect(serviceSrc).toContain('findByPrincipal');
    expect(serviceSrc).not.toContain('findAnyByPrincipal');
    expect(serviceSrc).not.toContain('reopenRegistration');
    expect(serviceSrc).not.toContain('deletedAt: null');
  });

  it('40912 幂等兜底仍在', () => {
    expect(serviceSrc).toContain('40912');
  });
});

/**
 * 同一个根因的另一侧边界：软删账号让出登录名之后，同名新人会拿到新 id。
 * 这时若管理员从回收站把旧墓碑恢复成存活，UPDATE 会撞 0042 的部分唯一索引；
 * 而且旧 id 上挂着整套成长档案，恢复出来等于把前一个人的档案翻给新人看。
 */
function fakeRestorePrisma(clash: number, module = 'users') {
  const prisma: any = {
    $queryRaw: jest.fn(async () => {
      // 第一次取回收站行；第二次是 V2.4.35 新增的登录名占用预检。
      const calls = prisma.$queryRaw.mock.calls.length;
      if (calls === 1) {
        return [{
          id: 'rb-1',
          module,
          resource_id: 'u-old',
          actor_id: 'admin-1',
          deleted_at: new Date(),
        }];
      }
      return [{ n: clash }];
    }),
    $executeRaw: jest.fn(async () => 1),
    $transaction: jest.fn(async (ops: any[]) => ops.map(() => 1)),
  };
  return prisma;
}

const ADMIN: any = { id: 'admin-1', role: 'admin' };

describe('回收站 · 恢复软删账号时防止身份混淆', () => {
  it('登录名已被新账号占用：给出可读拒绝，不执行任何 UPDATE', async () => {
    const prisma = fakeRestorePrisma(1);
    const svc = new RecycleBinService(prisma);
    await expect(svc.restore(ADMIN, 'rb-1')).rejects.toThrow(/登录名|身份混淆/);
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it('登录名空闲：正常恢复并写回回收站状态', async () => {
    const prisma = fakeRestorePrisma(0);
    const svc = new RecycleBinService(prisma);
    await expect(svc.restore(ADMIN, 'rb-1')).resolves.toEqual({ ok: true });
    expect(prisma.$transaction).toHaveBeenCalledTimes(1);
  });

  it('非 users 模块不走这条预检，只有一次查询', async () => {
    const prisma = fakeRestorePrisma(99, 'feedback');
    const svc = new RecycleBinService(prisma);
    await expect(svc.restore(ADMIN, 'rb-1')).resolves.toEqual({ ok: true });
    expect(prisma.$queryRaw).toHaveBeenCalledTimes(1);
  });

  it('源码契约：仅对 users 预检，且只比对存活账号、排除自己', () => {
    expect(recycleSrc).toContain('PRINCIPAL_REUSED');
    expect(recycleSrc).toContain('t.table === "users"');
    expect(recycleSrc).toContain('u_live.deleted_at IS NULL');
    expect(recycleSrc).toContain('u_live.id <> u_old.id');
  });
});
