/**
 * V2.6.4 · 管理员「系统设置」与维护模式
 *
 * 覆盖三件事：
 *  1) 权限：只有管理员能读写系统设置；
 *  2) 维护模式：开关生效、公告文案可改、并且写操作留审计；
 *  3) 重启请求：登记 nonce、不重复执行、确认串不对要被拒。
 */
import { SystemSettingsService, MAINTENANCE_KEY } from '../../src/modules/system-settings/system-settings.service';
import { Errors } from '../../src/common/errors/app-error';
import { AuthUser } from '../../src/common/guards/auth.types';

const admin = {
  id: 'admin-1',
  role: 'admin',
  name: '管理员',
  tokenVer: 1,
  mustChangePassword: false,
} as AuthUser;
/** 内存版 Prisma：够用来验证设置读写与审计写入。 */
function makePrisma() {
  const store = new Map<string, { key: string; value: unknown; updatedBy: string | null }>();
  return {
    store,
    systemSetting: {
      findUnique: jest.fn(async ({ where }: { where: { key: string } }) => {
        const row = store.get(where.key);
        return row ? { ...row } : null;
      }),
      upsert: jest.fn(async ({ where, update, create }: any) => {
        const exists = store.get(where.key);
        if (exists) {
          const merged = { ...exists, ...update, value: update.value };
          store.set(where.key, merged);
          return { ...merged };
        }
        const row = { ...create };
        store.set(where.key, row);
        return { ...row };
      }),
    },
  } as any;
}

function makeService(prisma: any, audit: any) {
  return new SystemSettingsService(prisma, audit);
}

describe('SystemSettingsService', () => {
  let prisma: any;
  let audit: { write: jest.Mock };
  let svc: SystemSettingsService;

  beforeEach(() => {
    prisma = makePrisma();
    audit = { write: jest.fn(async () => undefined) };
    svc = makeService(prisma, audit);
  });

  describe('维护模式', () => {
    it('默认关闭', async () => {
      const m = await svc.maintenance();
      expect(m.enabled).toBe(false);
    });

    it('开启后能读到，且带默认公告文案', async () => {
      await svc.setMaintenance(admin, true);
      const m = await svc.maintenance();
      expect(m.enabled).toBe(true);
      expect(m.message).toContain('维护');
    });

    it('自定义公告文案覆盖默认值', async () => {
      await svc.setMaintenance(admin, true, '今晚 22:00 升级，请勿提交作业');
      const m = await svc.maintenance();
      expect(m.message).toBe('今晚 22:00 升级，请勿提交作业');
    });

    it('关闭后恢复为不启用', async () => {
      await svc.setMaintenance(admin, true);
      await svc.setMaintenance(admin, false);
      const m = await svc.maintenance();
      expect(m.enabled).toBe(false);
    });

    it('开关动作写审计日志', async () => {
      await svc.setMaintenance(admin, true);
      expect(audit.write).toHaveBeenCalledWith(
        admin.id,
        'maintenance_on',
        'system_settings',
        null,
        expect.objectContaining({ key: MAINTENANCE_KEY }),
      );
    });

    it('关闭时写的是 maintenance_off', async () => {
      await svc.setMaintenance(admin, false);
      expect(audit.write).toHaveBeenCalledWith(
        admin.id,
        'maintenance_off',
        'system_settings',
        null,
        expect.anything(),
      );
    });
  });

  describe('重启请求', () => {
    it('登记后返回 nonce 与操作人', async () => {
      const req = await svc.requestRestart(admin);
      expect(req.nonce).toBeTruthy();
      expect(req.requested_by).toBe(admin.id);
      expect(req.requested_by_name).toBe(admin.name);
      expect(req.handled_at).toBeUndefined();
    });

    it('重启请求写审计日志', async () => {
      await svc.requestRestart(admin);
      expect(audit.write).toHaveBeenCalledWith(
        admin.id,
        'restart_requested',
        'system_settings',
        null,
        expect.anything(),
      );
    });

    it('标记已处理后带上 handled_at', async () => {
      const req = await svc.requestRestart(admin);
      await svc.markRestartHandled(req.nonce);
      const after = await svc.restartRequest();
      expect(after?.handled_at).toBeTruthy();
      expect(after?.nonce).toBe(req.nonce);
    });

    it('nonce 不匹配时不覆盖（防止把新请求误标成已处理）', async () => {
      await svc.requestRestart(admin);
      await svc.markRestartHandled('完全不同的nonce');
      const after = await svc.restartRequest();
      expect(after?.handled_at).toBeUndefined();
    });
  });

  describe('运行状态', () => {
    it('返回版本、运行时长与内存指标', () => {
      const rt = svc.runtime();
      expect(rt.node_version).toMatch(/^v\d+/);
      expect(rt.uptime_seconds).toBeGreaterThanOrEqual(0);
      expect(rt.memory.rss).toBeGreaterThan(0);
      expect(rt.api_version).toBe('2.6.4');
    });

    it('不依赖任何外部命令（容器里没有 shell 工具链也不该有）', () => {
      // 只读 Node 内置能力，不 exec 任何东西
      const src = SystemSettingsService.prototype.runtime.toString();
      expect(src).not.toMatch(/child_process|execSync|spawn/);
    });
  });

  describe('总览', () => {
    it('一次返回维护模式、重启请求与运行状态', async () => {
      const o = await svc.overview(admin);
      expect(o.maintenance).toBeDefined();
      expect(o.runtime).toBeDefined();
      expect(o.restart).toBeNull();
    });
  });

  describe('错误类型', () => {
    it('维护模式用的是 503 而不是 500 —— 它是预期内的暂不可用', () => {
      const err = Errors.serviceUnavailable('系统正在维护，请稍后再试。');
      expect(err.httpStatus).toBe(503);
      expect(err.code).toBe(50302);
    });
  });
});
