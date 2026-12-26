import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import { AppErrorBoundary } from './components/AppErrorBoundary';
import { App } from './app';
import { installChunkFailureRecovery } from './lib/chunk-load-recovery';
import { useServiceWorker } from './hooks/useServiceWorker';
import { ThemeProvider } from './theme/ThemeProvider';
import './styles/app.css';
// 首页高端化样式：紧跟 app.css 之后引入，保证覆盖顺序稳定。
// 文件内所有选择器都以 .pub 开头，只作用于对外首页。
import './styles/home-premium.css';
// V2.4.38 动效与交互层：紧跟版式层之后引入，覆盖顺序稳定。
// 与上一层一样，所有选择器都以 .pub 开头，只作用于对外首页。
import './styles/home-motion.css';
// V2.4.40 主题层：全站深色 + 开场动画 + 成果横滚 + 楼层分组 + 光标轨迹 + 页脚动效。
// 追加在最后，只覆盖颜色与新增交互，删掉这一行即可整体退回 V2.4.39 浅色版。
import './styles/home-dark.css';
// V2.5.0 「蓝晒档案」视觉层：新配色 / 三族字体 / 记录纸版式 / 显影开场。
// 接在主题层之后，只覆盖视觉，删掉这一行即可退回 V2.4.42 外观。
import './styles/home-archive.css';
// V2.5.8 「记录纸」层：全站主题（跟随系统亮暗）+ WORK/ABOUT/CONTACT 结构语言。
// 接在最后，删掉这一行即可整体退回 V2.5.7 蓝晒档案外观。
import './styles/record-paper.css';
// V2.5.9 工作台记录纸层：把 design-tokens 的语义变量整组指向 --rp-*，
// 侧栏 / 顶栏 / 卡片 / 表格一次性换纸，主题拨杆落在工作台页脚。
import './styles/console-paper.css';

const el = document.getElementById('root');
if (!el) throw new Error('root missing');

// 发版后旧页面懒加载旧 chunk 会 404；这里统一兜底，自动刷新一次拿新壳子。
installChunkFailureRecovery();

/** PWA：注册 Service Worker（仅生产构建生效，失败不影响功能）。 */
function PwaRoot() {
  const { updateReady, applyUpdate } = useServiceWorker();
  if (updateReady) {
    // 新版本就绪：给一个不打断操作的轻提示
    const onClick = () => applyUpdate();
    return (
      <>
        <div className="pwa-install" role="status" style={{ marginBottom: 12 }}>
          <span>新版本已就绪，刷新后生效</span>
          <button className="pwa-update-btn" onClick={onClick}>立即刷新</button>
        </div>
        <App />
      </>
    );
  }
  return <App />;
}

/**
 * 子路径部署（如 GitHub Pages 体验站的 /Datong-.../）时，构建器会在 index.html
 * 注入 <base href="/子路径/">。以它作为 React Router basename，避免 BrowserRouter
 * 把 /子路径/ 当成未知路由重定向到站点根 /。生产站无 <base> 标签，仍按根路径运行。
 */
function routerBasename(): string | undefined {
  try {
    const href = document.querySelector('base[href]')?.getAttribute('href') || '';
    if (href.startsWith('/') && href.length > 1) return href.replace(/\/+$/, '');
  } catch {
    // 忽略解析异常，回退默认根路径
  }
  return undefined;
}

createRoot(el).render(
  <StrictMode>
    <ThemeProvider>
      <AppErrorBoundary>
        <BrowserRouter basename={routerBasename()}>
          <PwaRoot />
        </BrowserRouter>
      </AppErrorBoundary>
    </ThemeProvider>
  </StrictMode>,
);
