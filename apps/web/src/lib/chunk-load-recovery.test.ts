import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  CHUNK_RELOAD_AT_KEY,
  CHUNK_RELOAD_COOLDOWN_MS,
  isChunkLoadError,
  shouldAutoReload,
} from './chunk-load-recovery';

const mainSrc = readFileSync(join(__dirname, '..', 'main.tsx'), 'utf8');
const boundarySrc = readFileSync(
  join(__dirname, '..', 'components', 'AppErrorBoundary.tsx'),
  'utf8',
);

describe('发版后旧 chunk 404 兜底', () => {
  it('识别三种浏览器的 dynamic import 失败文案', () => {
    expect(isChunkLoadError('Failed to fetch dynamically imported module: https://dt.ty2c.com/assets/AdminShowcasesPage-DIKpS3vP.js')).toBe(true);
    expect(isChunkLoadError('Importing a module script failed.')).toBe(true);
    expect(isChunkLoadError('error loading dynamically imported module')).toBe(true);
    // 普通业务报错不能误判成版本错配
    expect(isChunkLoadError('Cannot read properties of undefined')).toBe(false);
  });

  it('60 秒冷却期：首次刷新、冷却期内不重复刷新', () => {
    const now = 1_700_000_000_000;
    expect(shouldAutoReload(now, 0)).toBe(true);
    expect(shouldAutoReload(now, now - 1_000)).toBe(false);
    expect(shouldAutoReload(now, now - CHUNK_RELOAD_COOLDOWN_MS)).toBe(true);
  });

  it('入口安装全局兜底，监听 vite:preloadError 并拦下默认行为', () => {
    expect(mainSrc).toContain("import { installChunkFailureRecovery } from './lib/chunk-load-recovery'");
    expect(mainSrc).toContain('installChunkFailureRecovery();');
  });

  it('收到 vite:preloadError 时自动刷新，并写 sessionStorage 防循环', () => {
    const src = readFileSync(join(__dirname, 'chunk-load-recovery.ts'), 'utf8');
    expect(src).toContain("window.addEventListener('vite:preloadError'");
    expect(src).toContain('event.preventDefault()');
    expect(src).toContain(CHUNK_RELOAD_AT_KEY);
    expect(src).toContain('window.location.reload()');
  });

  it('错误边界对 chunk 失败给出「刷新页面」而不是无用的重试', () => {
    expect(boundarySrc).toContain('isChunkLoadError');
    expect(boundarySrc).toContain('页面已更新，刷新一下即可');
    expect(boundarySrc).toContain('刷新页面');
    expect(boundarySrc).toContain('window.location.reload()');
  });
});
