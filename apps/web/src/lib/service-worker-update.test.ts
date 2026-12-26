import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const swSrc = readFileSync(
  join(__dirname, '..', 'hooks', 'useServiceWorker.ts'),
  'utf8',
);

describe('PWA 更新接管', () => {
  it('注册 controllerchange 监听，并在卸载时移除同一个回调', () => {
    expect(swSrc).toContain("navigator.serviceWorker.addEventListener('controllerchange', onControllerChange)");
    expect(swSrc).toContain("navigator.serviceWorker.removeEventListener('controllerchange', onControllerChange)");
  });

  it('更新轮询定时器在卸载时清理', () => {
    expect(swSrc).toMatch(/updateTimer\s*=\s*window\.setInterval/);
    expect(swSrc).toContain('clearInterval(updateTimer)');
  });

  it('点击更新只发 SKIP_WAITING，接管后的刷新交给 controllerchange', () => {
    const start = swSrc.indexOf('const applyUpdate = () => {');
    const end = swSrc.indexOf('\n  };', start);
    const applyFn = swSrc.slice(start, end);
    const post = applyFn.indexOf("postMessage('SKIP_WAITING')");
    const reload = applyFn.indexOf('window.location.reload()');

    expect(post).toBeGreaterThanOrEqual(0);
    expect(applyFn).toContain('if (!waiting)');
    // 没有 waiting 时才直接刷新；正常路径刷新由 controllerchange 统一处理，避免双刷。
    expect(reload).toBeLessThan(post);
  });
});
