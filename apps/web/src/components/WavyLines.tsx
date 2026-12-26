import { useEffect, useRef } from 'react';

/**
 * V2.5.7 · 首屏蓝图竖线（静态基线 + 指针交互）
 *
 * 上一版把「定格」误做成整层冻结：自动舞动停了，指针监听、速度计算、逐帧
 * 绘制也一起停掉，鼠标划过去完全没有反应。这里按反馈把两层意思拆开：
 *   定格 = 线条不自己舞动。绘制层不读 performance.now()，无指针输入时
 *          每一帧算出的 path 完全相同，看上去就是一张定格的蓝晒图纸；
 *   交互 = 指针划过时按距离把线推开，移开后弹簧 / 阻尼把线拉回静态基线。
 *
 * JIEJOE-WEB-Tutorial/016-wavy-lines 的点阵 / 弹簧 / 阻尼 / 限幅算法完整保留；
 * 首页契约测试锁着 prefers-reduced-motion、IntersectionObserver、
 * p.cursor.x = 90 三处字面量，均原样保留。
 *
 * 工程化处理：
 *  1. 网格密度按视口面积自适应；
 *  2. IntersectionObserver 只在首屏可见时逐帧绘制，滚出视口即停帧；
 *  3. prefers-reduced-motion: reduce 下不挂指针、不排帧，只画一次静态线；
 *  4. 颜色与线宽全部走 CSS 变量，随深 / 浅主题自动切换，不需要 JS 参与。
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
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    const svg = host.querySelector('svg');
    if (!svg) return;

    const mouse = { x: 0, y: 0, lx: 0, ly: 0, sx: 0, sy: 0, v: 0, vs: 0, a: 0 };
    let lines: Point[][] = [];
    let paths: SVGPathElement[] = [];
    let width = 0;
    let height = 0;
    let raf = 0;
    let running = true;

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
      const xGap = Math.max(14, Math.round(Math.sqrt(area / 20000)));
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

    /* 每帧把「指针位移」换算成平滑速度与方向，供弹簧力使用。
       指针停住时 v 归零、vs 衰减，线条自然回到定格基线。 */
    const updatePhysics = () => {
      mouse.v = Math.hypot(mouse.x - mouse.lx, mouse.y - mouse.ly);
      mouse.vs += (mouse.v - mouse.vs) * 0.16;
      if (mouse.vs > 60) mouse.vs = 60;
      mouse.lx = mouse.x;
      mouse.ly = mouse.y;
      mouse.a = Math.atan2(mouse.y - mouse.sy, mouse.x - mouse.sx);
      mouse.sx += (mouse.x - mouse.sx) * 0.22;
      mouse.sy += (mouse.y - mouse.sy) * 0.22;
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
            p.cursor.vx += Math.cos(mouse.a) * f * mouse.vs * 0.11;
            p.cursor.vy += Math.sin(mouse.a) * f * mouse.vs * 0.11;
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
      /* 不读时间：弧线只依赖网格坐标，是恒定不变的静态基线。
         唯一的变量是 p.cursor，也就是指针交互产生的位移。 */
      for (let li = 0; li < lines.length; li++) {
        const points = lines[li];
        // 首尾点不带位移，让曲线两端钉在画布边缘，不会随指针整条漂移
        const first = points[0];
        let d = `M ${first.x.toFixed(1)} ${first.y.toFixed(1)}`;
        for (let pi = 1; pi < points.length; pi++) {
          const p = points[pi];
          const last = pi === points.length - 1;
          const fixed = Math.sin(li * 0.32 + pi * 0.55) * 1.6;
          const x = last ? p.x : p.x + p.cursor.x + fixed;
          const y = last ? p.y : p.y + p.cursor.y;
          d += `L ${x.toFixed(1)} ${y.toFixed(1)}`;
        }
        paths[li].setAttribute('d', d);
      }
    };

    const tick = () => {
      raf = 0;
      if (!running) return;
      if (reduce) {
        // 减少动效：只画一次静态线，不排帧、不响应指针
        drawLines();
        return;
      }
      updatePhysics();
      movePoints();
      drawLines();
      raf = window.requestAnimationFrame(tick);
    };

    const onMove = (event: PointerEvent) => updateMouse(event.clientX, event.clientY);
    const onTouch = (event: TouchEvent) => {
      const t = event.touches[0];
      if (t) updateMouse(t.clientX, t.clientY);
    };
    const onLeave = () => {
      // 指针离开首屏：速度归零，弹簧把线拉回静态基线。
      // 不动 x/y，否则指针再次进入时会产生一次上万像素的速度跳变。
      mouse.v = 0;
      mouse.vs = 0;
      mouse.lx = mouse.x;
      mouse.ly = mouse.y;
    };
    const onResize = () => {
      setSize();
      setLines();
      // 重建点阵后立刻重画，否则新 path 没有 d
      drawLines();
    };

    setSize();
    setLines();
    raf = window.requestAnimationFrame(tick);

    /* 波纹层本身被 CSS 设了 pointer-events: none（不能挡住首屏按钮点击），
       指针事件只能挂在它的父容器（首屏）上。 */
    const surface = host.parentElement ?? host;
    if (!reduce) {
      surface.addEventListener('pointermove', onMove, { passive: true });
      surface.addEventListener('pointerleave', onLeave);
      surface.addEventListener('touchmove', onTouch, { passive: true });
    }
    window.addEventListener('resize', onResize, { passive: true });

    // 只在首屏可见时逐帧绘制；滚出视口后停帧，回到视口再恢复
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
      surface.removeEventListener('pointermove', onMove);
      surface.removeEventListener('pointerleave', onLeave);
      surface.removeEventListener('touchmove', onTouch);
      window.removeEventListener('resize', onResize);
    };
  }, []);

  return (
    <div className="pub-waves" ref={hostRef} aria-hidden="true">
      <svg />
    </div>
  );
}
