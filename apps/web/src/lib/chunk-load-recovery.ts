/**
 * 发版后的「旧 chunk 404」兜底。
 *
 * 背景：Vite 的懒加载页面是带 hash 的独立 chunk（如 AdminShowcasesPage-DIKpS3vP.js）。
 * 一旦发版，旧 chunk 被替换，仍开着的旧页面再点进某个路由，dynamic import 就会
 * 抛 "Failed to fetch dynamically imported module"，用户停在错误边界上。
 *
 * 兜底：Vite 在 __vitePreload 失败时会派发 `vite:preloadError` 事件。
 * 收到后把当前页面刷新一次，用户直接拿到新壳子；60 秒内只刷新一次，避免死循环。
 */

/** 上次自动刷新时间戳（sessionStorage 键）。 */
export const CHUNK_RELOAD_AT_KEY = '__kc_chunk_reload_at';

/** 两次自动刷新之间的最小间隔，防刷新死循环。 */
export const CHUNK_RELOAD_COOLDOWN_MS = 60_000;

/**
 * 判断错误信息是否属于「动态 import 的 chunk 加载失败」。
 * Chrome / Firefox / Safari 的文案不同，统一覆盖。
 */
export function isChunkLoadError(message: string): boolean {
  return /Failed to fetch dynamically imported module|Importing a module script failed|error loading dynamically imported module/i.test(
    message,
  );
}

/** 距离上次自动刷新是否已超过冷却期。 */
export function shouldAutoReload(now: number, last: number): boolean {
  return now - last >= CHUNK_RELOAD_COOLDOWN_MS;
}

/** 安装全局兜底：监听 Vite 的预加载失败事件，必要时自动刷新一次。 */
export function installChunkFailureRecovery(): void {
  if (typeof window === 'undefined') return;
  window.addEventListener('vite:preloadError', (event) => {
    const now = Date.now();
    let last = 0;
    try {
      last = Number(window.sessionStorage.getItem(CHUNK_RELOAD_AT_KEY)) || 0;
    } catch {
      // 隐私模式禁用 sessionStorage：当作「没刷过」，最多多刷一次。
    }
    // 冷却期内不再刷新：不 preventDefault，让错误照常抛给错误边界
    // （那里有「刷新页面」按钮），避免 Vite 吞错后 React.lazy 收到 undefined。
    if (!shouldAutoReload(now, last)) return;
    // 已经决定刷新：阻止 Vite 继续抛错，用户不用看到错误页。
    event.preventDefault();
    try {
      window.sessionStorage.setItem(CHUNK_RELOAD_AT_KEY, String(now));
    } catch {
      // 忽略：拿不到 sessionStorage 也能正常刷新。
    }
    window.location.reload();
  });
}
