import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import { ConfigProvider } from 'antd';
import zhCN from 'antd/locale/zh_CN';
import { App } from './app';
import { AppErrorBoundary } from './components/AppErrorBoundary';
import { useServiceWorker } from './hooks/useServiceWorker';
import { antdTheme } from './theme/antd-theme';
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

const el = document.getElementById('root');
if (!el) throw new Error('root missing');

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

createRoot(el).render(
  <StrictMode>
    <ConfigProvider locale={zhCN} theme={antdTheme}>
      <AppErrorBoundary>
        <BrowserRouter>
          <PwaRoot />
        </BrowserRouter>
      </AppErrorBoundary>
    </ConfigProvider>
  </StrictMode>,
);
