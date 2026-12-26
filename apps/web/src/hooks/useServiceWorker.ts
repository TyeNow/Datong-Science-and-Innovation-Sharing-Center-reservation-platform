import { useEffect, useState } from 'react';

/**
 * 注册 Service Worker，让网站具备 PWA 能力（可安装、离线壳、可后台更新）。
 *
 * 注意：
 * - 只在生产构建注册。开发模式下 SW 会缓存旧资源，干扰热更新。
 * - 注册失败不影响主流程，网站照常可用。
 * - 注册后监听更新：新版本就绪时提示用户刷新，避免"改了没生效"的困惑。
 */
export function useServiceWorker() {
  const [updateReady, setUpdateReady] = useState(false);

  useEffect(() => {
    if (!import.meta.env.PROD) return;
    // GitHub Pages 静态体验站：数据在浏览器内存模拟，禁用 SW 离线缓存与接管刷新，
    // 避免控制器变更触发整页刷新打断演示。
    if ((window as unknown as { __DEMO_SITE__?: unknown }).__DEMO_SITE__) return;
    if (!('serviceWorker' in navigator)) return;
    // 尊重 Do Not Tracking：用户明确要求不追踪时不做后台注册。
    if (navigator.doNotTrack === '1') return;

    let reg: ServiceWorkerRegistration | null = null;
    let updateTimer: number | undefined;
    let onUpdateFound: (() => void) | undefined;
    const onControllerChange = () => {
      // 新 SW 接管页面时刷新一次，让用户拿到最新资源。
      window.location.reload();
    };
    navigator.serviceWorker.addEventListener('controllerchange', onControllerChange);

    const register = async () => {
      try {
        reg = await navigator.serviceWorker.register('/sw.js', { scope: '/' });
        if (reg.waiting) setUpdateReady(true);
        onUpdateFound = () => {
          const sw = reg?.installing;
          if (!sw) return;
          sw.addEventListener('statechange', () => {
            if (sw.state === 'installed' && navigator.serviceWorker.controller) {
              setUpdateReady(true);
            }
          });
        };
        reg.addEventListener('updatefound', onUpdateFound);
        // 每小时检查一次更新（打开着的标签页也能拿到新版本）。
        updateTimer = window.setInterval(() => {
          void reg?.update();
        }, 60 * 60 * 1000);
      } catch {
        // 注册失败（例如非 HTTPS 环境）静默忽略，不影响功能。
      }
    };

    void register();
    return () => {
      clearInterval(updateTimer);
      if (reg && onUpdateFound) reg.removeEventListener('updatefound', onUpdateFound);
      navigator.serviceWorker.removeEventListener('controllerchange', onControllerChange);
    };
  }, []);

  const applyUpdate = () => {
    navigator.serviceWorker.getRegistration().then((reg) => {
      const waiting = reg?.waiting;
      if (!waiting) {
        window.location.reload();
        return;
      }
      // 只请求接管；真正刷新由 controllerchange 统一处理，避免连续刷新两次。
      waiting.postMessage('SKIP_WAITING');
    });
  };

  return { updateReady, applyUpdate };
}
