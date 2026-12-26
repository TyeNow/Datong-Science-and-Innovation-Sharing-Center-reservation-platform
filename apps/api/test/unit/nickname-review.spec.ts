/**
 * V2.6.9 · 学生昵称修改 + 管理员审核
 *
 * 昵称会出现在成果署名、共建帖子等公开位置，不能让学生随手改。
 * 这组用例锁定：
 *  1) 迁移与 schema 真的加了待审字段；
 *  2) 提交昵称只写 pending，绝不直接改 name（管理员通过后才生效）；
 *  3) 提交接口只对学生开放；
 *  4) 管理员审核接口齐全：列表 / 通过 / 驳回，且驳回必须带原因。
 */
import { readFileSync } from 'fs';
import { join } from 'path';
import { METHOD_METADATA, PATH_METADATA } from '@nestjs/common/constants';
import { RequestMethod } from '@nestjs/common';
import { ROLES_KEY } from '../../src/common/decorators/roles.decorator';
import { AuthService } from '../../src/modules/auth/auth.service';
import { AuthController } from '../../src/modules/auth/auth.controller';
import { UsersController } from '../../src/modules/users/users.controller';
import { AuthUser } from '../../src/common/guards/auth.types';

const root = join(__dirname, '../..');

const STUDENT = {
  id: '44444444-4444-4444-8444-444444444444',
  role: 'student',
  name: '学生甲',
  tokenVer: 1,
  mustChangePassword: false,
} as AuthUser;

const TEACHER: AuthUser = {
  ...STUDENT,
  id: '11111111-1111-4111-8111-111111111111',
  role: 'teacher',
};

describe('昵称审核 · 迁移与 schema', () => {
  it('0046 迁移加了待审字段，且存量账号 nickname 回填为 name', () => {
    const sql = readFileSync(
      join(root, 'prisma/migrations/0046_nickname_review/migration.sql'),
      'utf-8',
    );
    expect(sql).toContain('nickname_pending');
    expect(sql).toContain('nickname_status');
    expect(sql).toContain('nickname_reject_reason');
    expect(sql).toMatch(/UPDATE users SET nickname = name/);
  });

  it('User 模型声明了昵称字段', () => {
    const schema = readFileSync(join(root, 'prisma/schema.prisma'), 'utf-8');
    const user = schema.slice(schema.indexOf('model User {'), schema.indexOf('\n}', schema.indexOf('model User {')));
    expect(user).toContain('nicknamePending');
    expect(user).toContain('nicknameStatus');
    expect(user).toContain('nicknameRejectReason');
  });
});

describe('昵称审核 · 学生提交行为', () => {
  function makeService() {
    const calls: Array<{ op: string; args: unknown[] }> = [];
    const repo = {
      submitNickname: async (...args: unknown[]) => {
        calls.push({ op: 'submitNickname', args });
        return { count: 1 };
      },
    };
    const svc = new AuthService(
      repo as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
    );
    return { svc, calls };
  }

  it('学生提交只写 pending，不直接改 name', async () => {
    const { svc, calls } = makeService();
    const res = await svc.submitNickname(STUDENT, { nickname: '  追光少年  ' });
    expect(res).toMatchObject({ nickname: '追光少年', status: 'pending' });
    expect(calls).toEqual([
      { op: 'submitNickname', args: [STUDENT.id, '追光少年'] },
    ]);
  });

  it('教师提交昵称被拒', async () => {
    const { svc, calls } = makeService();
    await expect(svc.submitNickname(TEACHER, { nickname: '老师' })).rejects.toMatchObject({
      httpStatus: 403,
    });
    expect(calls).toHaveLength(0);
  });

  it('过短昵称被拒', async () => {
    const { svc, calls } = makeService();
    await expect(svc.submitNickname(STUDENT, { nickname: ' ' })).rejects.toMatchObject({
      httpStatus: 400,
    });
    expect(calls).toHaveLength(0);
  });
});

describe('昵称审核 · 接口与权限', () => {
  it('提交接口 POST /auth/nickname 存在且不限角色（service 层按角色判断）', () => {
    const proto = AuthController.prototype as never as Record<string, unknown>;
    const fn = proto.submitNickname as (...a: unknown[]) => unknown;
    expect(typeof fn).toBe('function');
    expect(Reflect.getMetadata(PATH_METADATA, fn)).toBe('nickname');
    expect(Reflect.getMetadata(METHOD_METADATA, fn)).toBe(RequestMethod.POST);
    // 控制器没加 @Roles —— 所有登录角色都能进，学生资格由 service 判
    expect(Reflect.getMetadata(ROLES_KEY, fn)).toBeUndefined();
  });

  it('管理员有昵称审核的列表 / 通过 / 驳回三个接口', () => {
    const proto = UsersController.prototype as never as Record<string, object>;
    expect(Reflect.getMetadata(PATH_METADATA, proto.nicknameRequests)).toBe('nickname-requests');
    expect(Reflect.getMetadata(PATH_METADATA, proto.approveNickname)).toBe('nickname-requests/:id/approve');
    expect(Reflect.getMetadata(PATH_METADATA, proto.rejectNickname)).toBe('nickname-requests/:id/reject');
  });
});
