import { Component, type ErrorInfo, type ReactNode } from 'react';
import { Button, Result } from 'antd';
import { isChunkLoadError } from '../lib/chunk-load-recovery';

type Props = { children: ReactNode };
type State = { error: Error | null };

/**
 * 兜底错误边界：任一页面渲染抛错时只降级这一块，不再整站白屏。
 * 提供「重试」与「回到首页」两个出口，用户不必手动刷新或清缓存。
 */
export class AppErrorBoundary extends Component<Props, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    // 不打用户数据，只留组件栈，便于排查线上偶发渲染异常。
    console.error('[render-error]', error.message, info.componentStack);
  }

  private reset = () => this.setState({ error: null });

  private reload = () => {
    window.location.reload();
  };

  private goHome = () => {
    window.location.assign('/');
  };

  render() {
    const { error } = this.state;
    if (!error) return this.props.children;
    // 发版后旧页面懒加载旧 chunk 404：重试仍会 404，直接引导「刷新页面」拿新壳子。
    const chunkFailed = isChunkLoadError(error.message);
    return (
      <div className="kc-error-boundary">
        <Result
          status="error"
          title={chunkFailed ? '页面已更新，刷新一下即可' : '页面加载出了点问题'}
          subTitle={
            chunkFailed
              ? '检测到新版本已经发布，当前页面引用的旧资源已失效。点击「刷新页面」即可继续使用。'
              : '已经隔离这个错误，其它功能不受影响。可以重试，或返回首页重新开始。'
          }
          extra={[
            chunkFailed ? (
              <Button type="primary" key="reload" onClick={this.reload}>刷新页面</Button>
            ) : (
              <Button type="primary" key="retry" onClick={this.reset}>重试</Button>
            ),
            <Button key="home" onClick={this.goHome}>回到首页</Button>,
          ]}
        />
        <details className="kc-error-detail">
          <summary>查看技术信息</summary>
          <code>{error.message}</code>
        </details>
      </div>
    );
  }
}
