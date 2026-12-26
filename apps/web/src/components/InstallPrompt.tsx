import { Button } from 'antd';
import { useEffect, useState } from 'react';

type BeforeInstallPromptEvent = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
};

/**
 * PWA 安装引导。
 *
 * 桌面端（Chrome / Edge）：捕获 beforeinstallprompt，用户点「安装」才弹原生对话框。
 * iOS Safari：不支持 beforeinstallprompt，只能给「分享 → 添加到主屏幕」的手动指引。
 * 已经以 standalone 模式运行（装到桌面了）就不再提示。
 *
 * 刻意做得克制：
 * - 只在用户主动进入系统后、还没安装过时出现一次；
 * - 关闭后本会话不再打扰（用 localStorage 记住）。
 */
export function InstallPrompt() {
  const [deferred, setDeferred] = useState<BeforeInstallPromptEvent | null>(null);
  const [show, setShow] = useState(false);
  const [isIos, setIsIos] = useState(false);

  useEffect(() => {
    const standalone =
      window.matchMedia('(display-mode: standalone)').matches ||
      // iOS Safari 用私有属性
      (window.navigator as unknown as { standalone?: boolean }).standalone === true;
    if (standalone) return;

    const dismissed = localStorage.getItem('kc-pwa-dismissed');
    if (dismissed && Date.now() - Number(dismissed) < 7 * 24 * 3600 * 1000) return;

    const ua = navigator.userAgent;
    const ios = /iPad|iPhone|iPod/.test(ua) || (ua.includes('Macintosh') && 'ontouchend' in document);
    setIsIos(ios);

    const onPrompt = (e: Event) => {
      // 阻止 Chrome 默认的迷你安装条，我们自己引导
      e.preventDefault();
      setDeferred(e as BeforeInstallPromptEvent);
      if (!ios) setShow(true);
    };
    window.addEventListener('beforeinstallprompt', onPrompt);

    // iOS 没有该事件，若从未安装过则给手动指引
    const installed = localStorage.getItem('kc-pwa-installed');
    if (ios && !installed) {
      const timer = window.setTimeout(() => setShow(true), 2500);
      return () => {
        window.clearTimeout(timer);
        window.removeEventListener('beforeinstallprompt', onPrompt);
      };
    }
    return () => window.removeEventListener('beforeinstallprompt', onPrompt);
  }, []);

  async function install() {
    if (deferred) {
      await deferred.prompt();
      const choice = await deferred.userChoice;
      if (choice.outcome === 'accepted') {
        localStorage.setItem('kc-pwa-installed', String(Date.now()));
      }
    }
    close();
  }

  function close() {
    localStorage.setItem('kc-pwa-dismissed', String(Date.now()));
    setShow(false);
  }

  if (!show) return null;

  return (
    <div className="pwa-install" role="status">
      <span>
        {isIos
          ? '把本站装到桌面：Safari 底部「分享」→「添加到主屏幕」'
          : '把大同科创装到桌面，像原生应用一样一键打开'}
      </span>
      {deferred ? (
        <Button size="small" type="link" onClick={() => void install()}>
          立即安装
        </Button>
      ) : null}
      <span className="meta">
        <Button size="small" type="link" onClick={close}>
          暂不
        </Button>
      </span>
    </div>
  );
}
