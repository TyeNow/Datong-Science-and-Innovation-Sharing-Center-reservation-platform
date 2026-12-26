import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { aiApi } from '../services/resources';
import { getToken } from '../stores/session';
import type { AiChatMessage, AiStatus } from '../types/api';

const FALLBACK_ASKS = ['如何预约实验室？', '开放实验课怎么报名？', '学生注册要审核吗？'];

/** 简约几何标记：圆角方框 + 点阵与基线，纯线条，无拟人/二次元形象。 */
function AiMark({ size = 26 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" fill="none" aria-hidden="true">
      <rect x="2.5" y="3.5" width="27" height="25" rx="7" stroke="currentColor" strokeWidth="1.8" />
      <path d="M9 22h14" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
      <circle cx="11" cy="13" r="1.6" fill="currentColor" />
      <circle cx="16" cy="13" r="1.6" fill="currentColor" />
      <circle cx="21" cy="13" r="1.6" fill="currentColor" />
    </svg>
  );
}

/**
 * 首页 / 文章页共用的 AI 助手：必须登录才能对话；预设问题由后台配置。
 *
 * V2.5.5 两处改动：
 * 1. 入口改成「贴右边缘、默认内缩只露图标、hover 整条滑出」的侧边标签；
 * 2. 对话界面从右下角内联面板改成带遮罩的居中模态弹窗 —— ESC / 点遮罩
 *    关闭、打开时焦点进输入框、关闭后焦点回到入口、Tab 在弹窗内循环、
 *    打开期间锁住背景滚动。业务逻辑（状态、会话、发送）一字未动。
 */
export function AiAssistant() {
  const [open, setOpen] = useState(false);
  const [status, setStatus] = useState<AiStatus | null>(null);
  const [loggedIn, setLoggedIn] = useState(Boolean(getToken()));
  const [messages, setMessages] = useState<AiChatMessage[]>([]);
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const fabRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const messagesRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    aiApi.status().then(setStatus).catch(() => setStatus(null));
  }, []);

  // 从登录页跳回来时重新读取会话，避免必须手动刷新才能用助手
  useEffect(() => {
    if (open) setLoggedIn(Boolean(getToken()));
  }, [open]);

  // 只滚消息容器本身，不用 scrollIntoView —— 后者会连带把整页也滚走
  useEffect(() => {
    const box = messagesRef.current;
    if (box) box.scrollTop = box.scrollHeight;
  }, [messages, busy, open]);

  const enabled = Boolean(status?.enabled);
  const canUse = enabled && loggedIn;
  const quickAsks = status?.quick_asks?.length ? status.quick_asks : FALLBACK_ASKS;
  // 弹窗的焦点逻辑只依赖 open；canUse 中途变化（登录态刷新）不应该把焦点抢走
  const canUseRef = useRef(canUse);
  canUseRef.current = canUse;

  useEffect(() => {
    if (!open) return;
    // 在 effect 内固定住要回焦的节点：cleanup 里再读 ref.current 拿到的是卸载后的值
    const fab = fabRef.current;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpen(false);
        return;
      }
      if (event.key !== 'Tab' || !panelRef.current) return;
      const items = Array.from(
        panelRef.current.querySelectorAll<HTMLElement>(
          'a[href], button:not([disabled]), input:not([disabled]), [tabindex]:not([tabindex="-1"])',
        ),
      );
      if (items.length === 0) return;
      const first = items[0];
      const last = items[items.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener('keydown', onKey);
    const timer = window.setTimeout(() => {
      if (canUseRef.current) inputRef.current?.focus();
      else closeRef.current?.focus();
    }, 30);
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', onKey);
      window.clearTimeout(timer);
      document.body.style.overflow = prevOverflow;
      fab?.focus();
    };
  }, [open]);

  function newChat() {
    if (busy) return;
    setMessages([]);
    setInput('');
    setError('');
  }

  async function send(text: string) {
    const question = text.trim();
    if (!question || busy || !canUse) return;
    const next: AiChatMessage[] = [...messages, { role: 'user', content: question }];
    setMessages(next);
    setInput('');
    setError('');
    setBusy(true);
    try {
      const res = await aiApi.chat(next.slice(-12));
      setMessages((prev) => [...prev, { role: 'assistant', content: res.content }]);
    } catch (e) {
      const raw = e instanceof Error ? e.message : '暂时无法回答，请稍后重试';
      setError(/401|未登录|登录|令牌|token/i.test(raw) ? '登录状态已失效，请重新登录后继续使用' : raw);
      setMessages((prev) => prev.slice(0, -1));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className={open ? 'ai-assistant is-open' : 'ai-assistant'}>
      <button
        ref={fabRef}
        className="ai-fab"
        onClick={() => setOpen(true)}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label="打开科创助手"
        title="问助手"
      >
        <span className="ai-fab-mark"><AiMark size={22} /></span>
        <span className="ai-fab-label">问助手</span>
        <span className="ai-fab-tick" aria-hidden="true" />
      </button>

      {open ? (
        <div
          className="ai-overlay"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setOpen(false);
          }}
        >
          <section
            className="ai-panel"
            ref={panelRef}
            role="dialog"
            aria-modal="true"
            aria-label="科创助手对话"
          >
            <header className="ai-panel-head">
              <div className="ai-panel-mark"><AiMark size={22} /></div>
              <div className="ai-panel-title">
                <strong>科创助手</strong>
                <span>预约咨询 · 开放课 · 成果展示</span>
              </div>
              <button
                className="ai-new-chat"
                onClick={newChat}
                disabled={busy}
                title="清空当前对话并开启新会话"
              >
                新会话
              </button>
              <button
                ref={closeRef}
                className="ai-close"
                onClick={() => setOpen(false)}
                aria-label="关闭科创助手"
              >
                ×
              </button>
            </header>

            <div className="ai-messages" ref={messagesRef}>
              <div className="ai-msg ai-msg--bot">
                {status?.welcome || '你好，我是科创助手。关于实验室预约、开放课和成果展示，都可以问我。'}
              </div>
              {messages.map((m, i) => (
                <div key={i} className={`ai-msg ${m.role === 'user' ? 'ai-msg--user' : 'ai-msg--bot'}`}>
                  {m.content}
                </div>
              ))}
              {busy ? <div className="ai-msg ai-msg--bot ai-typing">正在思考…</div> : null}

              {!loggedIn ? (
                <div className="ai-login-gate">
                  <strong>登录后即可使用科创助手</strong>
                  <p>为保护校内数据与模型额度，助手仅对已登录师生开放。</p>
                  <Link to="/login" className="ai-login-btn">去登录</Link>
                </div>
              ) : null}
              {loggedIn && !enabled ? (
                <div className="ai-notice">助手尚未启用，请联系管理员在后台「AI 助手设置」中配置模型服务。</div>
              ) : null}
              {error ? <div className="ai-notice ai-notice--error">{error}</div> : null}
              {messages.length > 0 ? (
                <button className="ai-clear-link" onClick={newChat} disabled={busy}>清空当前会话</button>
              ) : null}
            </div>

            {messages.length === 0 && canUse ? (
              <div className="ai-quick">
                {quickAsks.map((q) => (
                  <button key={q} onClick={() => void send(q)} disabled={busy}>{q}</button>
                ))}
              </div>
            ) : null}

            <div className="ai-input-row">
              <input
                ref={inputRef}
                value={input}
                disabled={!canUse || busy}
                placeholder={!loggedIn ? '请先登录' : !enabled ? '助手未启用' : '输入你的问题…'}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    void send(input);
                  }
                }}
              />
              <button onClick={() => void send(input)} disabled={!canUse || busy || !input.trim()}>
                {busy ? '…' : '发送'}
              </button>
            </div>
            <div className="ai-footnote">回答由 AI 生成，具体预约与审核状态请以系统内记录为准。</div>
          </section>
        </div>
      ) : null}
    </div>
  );
}
