/**
 * V2.6.2 · 开屏：吉祥物线条勾勒 → 线条散开 → 露出首屏
 *
 * V2.6.0 时开屏是纯 React + 外链 CSS 实现的，线上实测因为要等 CSS/JS/字体
 * 才画出第一帧（document.fonts.ready 约 6s），整段描边动画被压成了一帧，
 * 表现为「吉祥物一次性出现、看不到勾勒过程」。
 *
 * V2.6.2 的做法：SVG 与动画样式直接内联进 index.html 的 <template>，
 * 由首帧内联脚本在首页路径克隆出来 —— 浏览器第一帧就在画描边动画，
 * 时序与网络无关。React 端（组件）只剩三件事：
 *   1) SPA 内部跳转到首页时补一层（首帧脚本那次只覆盖直接打开首页的情况）
 *   2) 到点把开屏层摘掉（并打上 is-intro-done，避免二次回退动画）
 *   3) 离开首页时立刻收掉这层，别把遮罩带到别的页面
 *
 * 纪律：
 *   · CSS 动画自带结束态 + JS 定时兜底，JS 失效也不会卡住页面
 *   · prefers-reduced-motion 下整层不显示（内联样式已按媒体查询隐藏）
 *   · 路径取点与 index.html 里的内联 SVG 完全一致，两处不要各改各的
 */

import { useEffect } from 'react';

// 与 index.html 的时间线对齐：六组线条 0–1.65s 依次勾完（--g×150ms + 900ms），
// 整块 1.9s 起淡出 520ms，全部结束在 2.42s；这里留到 2.7s 再摘层，给旧内核一点缓冲。
const TOTAL_MS = 2700;

/** 当前页面上的开屏层（可能有多份，取第一份）。 */
function bootLayer(): HTMLElement | null {
  return document.querySelector<HTMLElement>('.boot-intro');
}

/** 摘掉所有开屏层。 */
function dropBootLayer() {
  document.querySelectorAll('.boot-intro').forEach((el) => el.parentNode?.removeChild(el));
}

/** SPA 内部跳转到首页时首帧脚本没跑过，这里补一层。 */
function ensureBootLayer(): HTMLElement | null {
  if (bootLayer()) return bootLayer();
  const tpl = document.getElementById('boot-intro-tpl') as HTMLTemplateElement | null;
  if (!tpl?.content) return null;
  const node = (tpl.content.firstElementChild as HTMLElement | null)?.cloneNode(true) as HTMLElement | null;
  if (!node) return null;
  document.body.appendChild(node);
  return node;
}

export function HeroIntro() {
  useEffect(() => {
    // 刷新强制从首屏开始：开屏是首屏的事，不该在滚动到一半时覆盖在内容上
    const previous = document.documentElement.style.scrollBehavior;
    document.documentElement.style.scrollBehavior = 'auto';
    window.scrollTo(0, 0);
    document.documentElement.style.scrollBehavior = previous;

    const reduced =
      typeof window !== 'undefined' &&
      (window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches ?? false);

    // 减少动态：内联样式已把这层隐藏，直接摘掉，不留残影
    if (reduced) {
      dropBootLayer();
      document.documentElement.classList.add('is-intro-done');
      return;
    }

    ensureBootLayer();

    // 兜底：即使 CSS 动画没跑（旧内核 / 标签页被挂起），到点也要撤掉遮罩
    const t = window.setTimeout(() => {
      dropBootLayer();
      document.documentElement.classList.add('is-intro-done');
    }, TOTAL_MS);

    // 离开首页：立刻收掉这层，别把遮罩带到别的页面
    return () => {
      window.clearTimeout(t);
      dropBootLayer();
    };
  }, []);

  return null;
}
