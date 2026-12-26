import { useCallback, useEffect, useRef, useState } from 'react';

/**
 * V2.4.42 · 首页亮 / 暗色切换
 *
 * 只作用于对外首页（.pub 作用域），不影响后台 / 登录页：
 * 类名加在 .pub 根节点上，主题变量全部定义在 home-dark.css 的 .pub 作用域内，
 * 所以「换主题」= 切换一个类，不存在全局副作用。
 *
 * 持久化走 localStorage；首帧就用内联脚本同步读到偏好并写类，
 * 避免先渲染深色再闪成浅色（FOUC）。
 */

const STORAGE_KEY = 'datong.home.theme';
export type HomeTheme = 'dark' | 'light';

export function readHomeTheme(): HomeTheme {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved === 'light' || saved === 'dark') return saved;
  } catch {
    /* 隐私模式下 localStorage 可能抛错，忽略即可 */
  }
  // 默认深色：这是首页的视觉基调，也是「高级感」的来源。
  // 不跟随系统偏好做首屏默认 —— 多数 Windows 机器系统是浅色，
  // 跟随会把整站第一印象拉回普通白底页面。用户手动切过就按记忆来。
  return 'dark';
}

export function HomeThemeToggle({ onChange }: { onChange: (theme: HomeTheme) => void }) {
  const [theme, setTheme] = useState<HomeTheme>(() => readHomeTheme());
  const btnRef = useRef<HTMLButtonElement>(null);

  const apply = useCallback(
    (next: HomeTheme) => {
      setTheme(next);
      try {
        localStorage.setItem(STORAGE_KEY, next);
      } catch {
        /* 落盘失败不影响本次切换 */
      }
      onChange(next);
    },
    [onChange],
  );

  // 首次挂载时把已读到的偏好同步给外部（根节点类名由父组件写）
  useEffect(() => {
    onChange(theme);
    // 只跑一次：后续变化都由点击驱动
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const isDark = theme === 'dark';

  return (
    <button
      type="button"
      ref={btnRef}
      className="pub-theme-toggle touch"
      onClick={() => apply(isDark ? 'light' : 'dark')}
      aria-pressed={isDark}
      aria-label={isDark ? '切换到亮色主题' : '切换到暗色主题'}
      title={isDark ? '切换到亮色主题' : '切换到暗色主题'}
    >
      <span className="pub-theme-icon" aria-hidden="true">
        {isDark ? (
          /* 太阳：点击后变亮 */
          <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.6">
            <circle cx="12" cy="12" r="4" />
            <path d="M12 2v2M12 20v2M2 12h2M20 12h2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M19.1 4.9l-1.4 1.4M6.3 17.7l-1.4 1.4" strokeLinecap="round" />
          </svg>
        ) : (
          /* 月亮：点击后变暗 */
          <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.6">
            <path d="M20 14.5A8.5 8.5 0 0 1 9.5 4a8.5 8.5 0 1 0 10.5 10.5z" strokeLinejoin="round" />
          </svg>
        )}
      </span>
      <span className="pub-theme-label">{isDark ? '亮色' : '暗色'}</span>
    </button>
  );
}
