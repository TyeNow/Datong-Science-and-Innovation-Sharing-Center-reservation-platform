import { useEffect, useRef } from 'react';

/**
 * V2.4.42 · 首屏故障文字（Glitch Text）
 *
 * 参考 JIEJOE「文字故障效果」的思路：同一段文字渲染三层，
 * 底层用 ::before / ::after 做红 / 青通道错位（色差），
 * 再叠加水平切片位移 + 扫描线，营造 CRT 信号不稳的感觉。
 *
 * 本实现与原版的两点差异：
 *  1. 不做「一直抖」——持续抖动看十秒就会烦。改成低频、随机、成簇触发：
 *     默认每 4.5~9 秒闪一次（一次持续约 700ms），首屏刚出现时必闪一次，
 *     让它像「设备开机自检」而不是卡顿。
 *  2. 三层文字都 aria-hidden，真实文案只在可访问性树里出现一次，
 *     屏幕阅读器不会把英文念三遍。
 */

export function GlitchLine({ text }: { text: string }) {
  const ref = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;

    let timer = 0;
    let offTimer = 0;
    let alive = true;

    const fire = () => {
      if (!alive) return;
      el.classList.add('is-glitching');
      // 这个句柄必须留着：组件在 680ms 内卸载时，回调仍会去改一个已脱离
      // DOM 的节点。PublicHomePage 里的同款 glitch 就是分别清 burst/off 两个句柄。
      offTimer = window.setTimeout(() => el.classList.remove('is-glitching'), 680);
      timer = window.setTimeout(fire, 4500 + Math.random() * 4500);
    };

    // 首屏入场后约 1.2s 闪一次（幕布刚掀开的时刻），之后进入随机节奏
    timer = window.setTimeout(fire, 1200);
    return () => {
      alive = false;
      window.clearTimeout(timer);
      window.clearTimeout(offTimer);
      el.classList.remove('is-glitching');
    };
  }, []);

  return (
    <span className="pub-glitch" ref={ref} data-text={text}>
      <span className="pub-glitch-real">{text}</span>
      <span className="pub-glitch-layer pub-glitch-layer--r" aria-hidden="true">
        {text}
      </span>
      <span className="pub-glitch-layer pub-glitch-layer--c" aria-hidden="true">
        {text}
      </span>
    </span>
  );
}
