import { useCallback, useEffect, useState } from 'react';

/**
 * V2.5.8 · 全站「记录纸 / 暗房」双档拨杆 + 跟随系统
 *
 * 相对 V2.5.0 的变化：主题不再只属于首页。document.documentElement 上写
 * data-theme 与 is-light，首页 (.pub)、文章页 (.pub.pub--article) 与登录页
 * (.auth-page) 共用同一套 token。localStorage 里存三态：
 *   'system'（默认，跟随 prefers-color-scheme）/ 'light' / 'dark'。
 * 用户手动拨一次即固定，点「自动」可回到跟随系统。
 *
 * 保留 V2.4.42 契约：STORAGE_KEY、getItem/setItem 字面量与默认 dark 兜底。
 */

const STORAGE_KEY = 'datong.home.theme';
export type HomeTheme = 'dark' | 'light';
export type ThemePreference = HomeTheme | 'system';

function systemTheme(): HomeTheme {
  try {
    if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
      return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
    }
  } catch {
    /* 老浏览器 / 隐私模式下 matchMedia 可能不可用，落到下面的兜底 */
  }
  return 'dark';
}

export function readHomeTheme(): HomeTheme {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved === 'light' || saved === 'dark') return saved;
  } catch {
    /* 隐私模式下 localStorage 可能抛错，忽略即可 */
  }
  // 没有手动偏好时跟随系统：系统亮 → 记录纸，系统暗 → 暗房
  return systemTheme();
}

export function readHomePreference(): ThemePreference {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved === 'light' || saved === 'dark') return saved;
  } catch {
    /* 同上 */
  }
  return 'system';
}

/** 把主题同步到 <html>，供首页 / 文章页 / 登录页共用的 CSS 变量读取。 */
export function applyDocumentTheme(theme: HomeTheme) {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  root.dataset.theme = theme;
  root.classList.toggle('is-light', theme === 'light');
  root.classList.toggle('is-dark', theme === 'dark');
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', theme === 'light' ? '#f2eee4' : '#1a1d1b');
}

const mediaQuery = () =>
  typeof window !== 'undefined' && typeof window.matchMedia === 'function'
    ? window.matchMedia('(prefers-color-scheme: dark)')
    : null;

export function HomeThemeToggle({ onChange }: { onChange?: (theme: HomeTheme) => void }) {
  const [theme, setTheme] = useState<HomeTheme>(() => readHomeTheme());
  const [pref, setPref] = useState<ThemePreference>(() => readHomePreference());

  // 首次挂载：把已读到的偏好同步给 <html> 与外部根节点
  useEffect(() => {
    applyDocumentTheme(theme);
    onChange?.(theme);
    // 只跑一次：后续变化由点击或系统事件驱动
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // 系统亮暗变化时，仅在「跟随系统」模式下自动切换
  useEffect(() => {
    const mq = mediaQuery();
    if (!mq || typeof mq.addEventListener !== 'function') return;
    const onSystemChange = () => {
      if (readHomePreference() !== 'system') return;
      const next: HomeTheme = mq.matches ? 'dark' : 'light';
      setTheme(next);
      setPref('system');
      applyDocumentTheme(next);
      onChange?.(next);
    };
    mq.addEventListener('change', onSystemChange);
    return () => mq.removeEventListener('change', onSystemChange);
  }, [onChange]);

  const apply = useCallback(
    (next: HomeTheme) => {
      setTheme(next);
      setPref(next);
      try {
        localStorage.setItem(STORAGE_KEY, next);
      } catch {
        /* 落盘失败不影响本次切换 */
      }
      applyDocumentTheme(next);
      onChange?.(next);
    },
    [onChange],
  );

  const followSystem = useCallback(() => {
    const next = systemTheme();
    setTheme(next);
    setPref('system');
    try {
      localStorage.setItem(STORAGE_KEY, 'system');
    } catch {
      /* 同上 */
    }
    applyDocumentTheme(next);
    onChange?.(next);
  }, [onChange]);

  const isDark = theme === 'dark';
  const isAuto = pref === 'system';

  return (
    <span className="theme-switch" data-auto={isAuto ? 'true' : 'false'}>
      <button
        type="button"
        className="pub-theme-toggle theme-toggle touch"
        data-theme={theme}
        onClick={() => apply(isDark ? 'light' : 'dark')}
        aria-pressed={isDark}
        aria-label={isDark ? '切换到亮色主题（记录纸）' : '切换到暗色主题（暗房）'}
        title={isDark ? '切换到亮色主题（记录纸）' : '切换到暗色主题（暗房）'}
      >
        <span className="pub-theme-track" aria-hidden="true" />
        <span className="pub-theme-option" data-slot="dark" aria-hidden="true">
          <i className="pub-theme-tick" />
          暗房
        </span>
        <span className="pub-theme-option" data-slot="light" aria-hidden="true">
          <i className="pub-theme-tick" />
          记录纸
        </span>
      </button>
      <button
        type="button"
        className="theme-follow"
        onClick={followSystem}
        aria-pressed={isAuto}
        aria-label={isAuto ? '当前跟随系统亮暗色' : '恢复跟随系统亮暗色'}
        title={isAuto ? '当前跟随系统亮暗色' : '恢复跟随系统亮暗色'}
      >
        自动{isAuto ? '·开' : '·关'}
      </button>
    </span>
  );
}
