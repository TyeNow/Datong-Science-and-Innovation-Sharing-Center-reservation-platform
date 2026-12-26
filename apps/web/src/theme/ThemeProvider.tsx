/**
 * V2.6.2 · 主题感知的 antd ConfigProvider
 * --------------------------------------------------------------------------
 * antd 的 theme 是通过内联样式注入的，切换时必须让 ConfigProvider 重新渲染，
 * 否则 antd 自带组件（卡片标题、步骤条、折叠面板、标签页…）会一直用旧配色。
 *
 * 这里监听 <html data-theme> 的变化（attribute MutationObserver），
 * 主题一改就换一整套 theme 对象，同时在 root 上挂 data-antd-theme 供 CSS 兜底。
 */

import { ConfigProvider } from 'antd';
import zhCN from 'antd/locale/zh_CN';
import { useEffect, useState, type ReactNode } from 'react';
import { buildAntdTheme, readPaperTheme, type PaperTheme } from './antd-theme';

function usePaperTheme(): PaperTheme {
  const [mode, setMode] = useState<PaperTheme>(() => readPaperTheme());

  useEffect(() => {
    const root = document.documentElement;
    const sync = () => {
      const next = readPaperTheme();
      setMode(next);
      root.setAttribute('data-antd-theme', next);
    };
    sync();
    const obs = new MutationObserver(sync);
    obs.observe(root, { attributes: true, attributeFilter: ['data-theme'] });
    return () => obs.disconnect();
  }, []);

  return mode;
}

export function ThemeProvider({ children }: { children: ReactNode }) {
  const mode = usePaperTheme();
  return (
    <ConfigProvider locale={zhCN} theme={buildAntdTheme(mode)}>
      {children}
    </ConfigProvider>
  );
}
