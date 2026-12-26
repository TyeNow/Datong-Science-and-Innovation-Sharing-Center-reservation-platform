import { useEffect, useRef } from 'react';

/**
 * V2.4.42 · 首屏波纹线条（Wavy Lines）
 *
 * 算法源自 JIEJOE-WEB-Tutorial/016-wavy-lines（用户指定可直接使用）：
 * 全屏铺一张点阵，每条竖线由若干点连成的折线绘制；指针附近的点被
 * 按距离衰减的力推开，点再以 0.005 的弹簧系数回归原位、0.925 阻尼收敛，
 * 于是波纹会「鼓起来再慢慢抚平」，非常黏手。
 *
 * 相对原版做的三处工程化改造：
 *  1. 网格密度按视口面积自适应（原版固定 10×32，4K 屏会画上千条 path 卡死）；
 *  2. 用 IntersectionObserver 在首屏滚出视口时彻底停掉 rAF —— 首页很长，
 *     不能让装饰层在不可见时还持续烧 CPU；
 *  3. 尊重 prefers-reduced-motion：直接不渲染，不给静态图。
 *
 * 颜色与线宽全部走 CSS 变量，随深/浅主题自动切换，不需要 JS 参与。
 */

type Point = {
  x: number;
  y: number;
  cursor: { x: number; y: number; vx: number; vy: number };
};

export function WavyLines() {
  const hostRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;

    const svg = host.querySelector('svg');
    if (!svg) return;

    const mouse = { x: 0, y: 0, lx: 0, ly: 0, sx: 0, sy: 0, v: 0, vs: 0, a: 0 };
    let lines: Point[][] = [];
    let paths: SVGPathElement[] = [];
    let width = 0;
    let height = 0;
    let raf = 0;
    let running = true;
    let frameSkip = 0;

    const setSize = () => {
      const rect = host.getBoundingClientRect();
      width = rect.width;
      height = rect.height;
      svg.setAttribute('width', String(width));
      svg.setAttribute('height', String(height));
    };

    const setLines = () => {
      paths.forEach((p) => p.remove());
      paths = [];
      lines = [];
      // 自适应密度：约每 2.6 万像素一条线，横纵比 1:3.2，视觉上接近原版观感
      const area = Math.max(width * height, 1);
      const xGap = Math.max(14, Math.round(Math.sqrt(area / 26000)));
      const yGap = Math.round(xGap * 3.2);
      const oWidth = width + xGap * 2;
      const oHeight = height + yGap;
      const totalLines = Math.ceil(oWidth / xGap);
      const totalPoints = Math.ceil(oHeight / yGap);
      const xStart = (width - xGap * totalLines) / 2;
      const yStart = (height - yGap * totalPoints) / 2;

      for (let i = 0; i <= totalLines; i++) {
        const points: Point[] = [];
        for (let j = 0; j <= totalPoints; j++) {
          points.push({
            x: xStart + xGap * i,
            y: yStart + yGap * j,
            cursor: { x: 0, y: 0, vx: 0, vy: 0 },
          });
        }
        lines.push(points);
        const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
        svg.appendChild(path);
        paths.push(path);
      }
    };

    const updateMouse = (clientX: number, clientY: number) => {
      const rect = host.getBoundingClientRect();
      mouse.x = clientX - rect.left;
      mouse.y = clientY - rect.top;
    };

    const movePoints = () => {
      const l = Math.max(160, mouse.vs * 1.6);
      for (const points of lines) {
        for (const p of points) {
          const dx = p.x - mouse.sx;
          const dy = p.y - mouse.sy;
          const d = Math.hypot(dx, dy);
          if (d < l) {
            const f = 1 - d / l;
            p.cursor.vx += Math.cos(mouse.a) * f * mouse.vs * 0.075;
            p.cursor.vy += Math.sin(mouse.a) * f * mouse.vs * 0.075;
          }
          p.cursor.vx += -p.cursor.x * 0.005;
          p.cursor.vy += -p.cursor.y * 0.005;
          p.cursor.vx *= 0.925;
          p.cursor.vy *= 0.925;
          p.cursor.x += p.cursor.vx * 2;
          p.cursor.y += p.cursor.vy * 2;
          // 限幅：避免快速甩鼠标时把线扯出夸张的尖刺
          if (p.cursor.x > 90) p.cursor.x = 90;
          else if (p.cursor.x < -90) p.cursor.x = -90;
          if (p.cursor.y > 90) p.cursor.y = 90;
          else if (p.cursor.y < -90) p.cursor.y = -90;
        }
      }
    };

    const drawLines = () => {
      for (let li = 0; li < lines.length; li++) {
        const points = lines[li];
        // 首尾点不带位移，让曲线两端钉在画布边缘，不会随指针整条漂移
        const first = points[0];
        let d = `M ${first.x.toFixed(1)} ${first.y.toFixed(1)}`;
        for (let pi = 1; pi < points.length; pi++) {
          const p = points[pi];
          const last = pi === points.length - 1;
          const x = last ? p.x : p.x + p.cursor.x;
          const y = last ? p.y : p.y + p.cursor.y;
          d += `L ${x.toFixed(1)} ${y.toFixed(1)}`;
        }
        paths[li].setAttribute('d', d);
      }
    };

    const tick = () => {
      if (!running) {
        raf = 0;
        return;
      }
      mouse.sx += (mouse.x - mouse.sx) * 0.1;
      mouse.sy += (mouse.y - mouse.sy) * 0.1;
      const dx = mouse.x - mouse.lx;
      const dy = mouse.y - mouse.ly;
      mouse.v = Math.hypot(dx, dy);
      mouse.vs += (mouse.v - mouse.vs) * 0.1;
      if (mouse.vs > 100) mouse.vs = 100;
      mouse.lx = mouse.x;
      mouse.ly = mouse.y;
      mouse.a = Math.atan2(dy, dx);
      movePoints();
      // 每两帧重绘一次路径：视觉上看不出差别，但把 SVG 字符串拼接开销砍半
      frameSkip = (frameSkip + 1) % 2;
      if (frameSkip === 0) drawLines();
      raf = window.requestAnimationFrame(tick);
    };

    const onMove = (event: PointerEvent) => updateMouse(event.clientX, event.clientY);
    const onTouch = (event: TouchEvent) => {
      const t = event.touches[0];
      if (t) updateMouse(t.clientX, t.clientY);
    };
    const onLeave = () => {
      // 指针离开窗口后把目标点移到远处，波纹自然平息
      mouse.x = -9999;
      mouse.y = -9999;
    };
    const onResize = () => {
      setSize();
      setLines();
    };

    setSize();
    setLines();
    raf = window.requestAnimationFrame(tick);

    host.addEventListener('pointermove', onMove, { passive: true });
    host.addEventListener('pointerleave', onLeave);
    host.addEventListener('touchmove', onTouch, { passive: true });
    window.addEventListener('resize', onResize, { passive: true });

    // 首屏滚出视口即停止动画，回到视口再恢复
    let io: IntersectionObserver | undefined;
    if (typeof IntersectionObserver !== 'undefined') {
      io = new IntersectionObserver(
        ([entry]) => {
          running = entry.isIntersecting;
          if (running && raf === 0) {
            // 复位速度，避免用离开那一刻的旧速度突然炸开
            mouse.vs = 0;
            mouse.lx = mouse.x;
            mouse.ly = mouse.y;
            raf = window.requestAnimationFrame(tick);
          }
        },
        { threshold: 0 },
      );
      io.observe(host);
    }

    return () => {
      running = false;
      if (raf) window.cancelAnimationFrame(raf);
      io?.disconnect();
      host.removeEventListener('pointermove', onMove);
      host.removeEventListener('pointerleave', onLeave);
      host.removeEventListener('touchmove', onTouch);
      window.removeEventListener('resize', onResize);
    };
  }, []);

  return (
    <div className="pub-waves" ref={hostRef} aria-hidden="true">
      <svg />
    </div>
  );
}
