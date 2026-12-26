import { useEffect, type RefObject } from 'react';

/**
 * 锚点跳转：自实现 expo-out 缓动，替代浏览器原生 smooth。
 *
 * 参考站（wodniack / karot）普遍用 Lenis 把滚动接管成一条 expo 曲线，
 * 这里不引依赖，只把「锚点跳转」这一条路径做成同样的手感：
 * 起步快、尾段极缓，到位后自然停住。用户一滚鼠标就立刻让位，
 * 不跟用户的输入抢滚动条。
 */
export function scrollToSection(id: string): void {
  const el = document.getElementById(id);
  if (!el) return;
  const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (reduce) {
    el.scrollIntoView({ behavior: 'auto', block: 'start' });
    return;
  }
  const start = window.scrollY;
  const headH = window.innerWidth <= 900 ? 118 : 96;
  const target = Math.max(0, start + el.getBoundingClientRect().top - headH);
  const distance = target - start;
  if (Math.abs(distance) < 2) return;
  const duration = Math.min(1050, 430 + Math.abs(distance) * 0.32);
  const began = performance.now();
  let cancelled = false;
  const release = () => { cancelled = true; };
  window.addEventListener('wheel', release, { passive: true, once: true });
  window.addEventListener('touchstart', release, { passive: true, once: true });
  const step = (now: number) => {
    if (cancelled) return;
    const p = Math.min(1, (now - began) / duration);
    const eased = p === 1 ? 1 : 1 - Math.pow(2, -10 * p);
    window.scrollTo(0, start + distance * eased);
    if (p < 1) window.requestAnimationFrame(step);
    else {
      window.removeEventListener('wheel', release);
      window.removeEventListener('touchstart', release);
    }
  };
  window.requestAnimationFrame(step);
}

/**
 * 对外首页专用的滚动 / 指针交互。
 *
 * 只在 PublicHomePage 挂载期间生效，卸载即清理；不引入任何动画库，也不常驻
 * requestAnimationFrame 循环（仅在 scroll / resize / pointer 到来时按需排一帧，
 * 数字计数是命中视口后的一次性短动画，跑完即停）。
 *
 * 六条硬约束：
 * 1. 内容默认永远可见。只有动效逻辑成功建立之后，才给根节点加
 *    `is-motion-ready` / `is-reveal-ready` 允许 CSS 隐藏待揭示内容；JS 异常、
 *    老浏览器、爬虫抓取时不会出现「整页空白」。首屏标题另设 900ms 超时兜底。
 * 2. 系统开启「减少动态效果」时完全不建立 observer、不加任何 ready 类，
 *    页面静态呈现。
 * 3. 正常滚动只读一次 scrollY 并写 transform / CSS 变量，不读布局；
 *    IntersectionObserver 负责点亮进入视口的区块，scroll spy 读的是缓存的
 *    section 偏移，由 ResizeObserver 在数据加载、窗口变化时重算。
 * 4. 瞬间跳跃（锚点跳转 / 拖动滚动条 / 刷新恢复滚动位置）会跨过中间区块，
 *    observer 对这些元素的相交状态从未变过 true，可能完全不触发回调，
 *    导致它们永久停在 opacity:0。因此单帧滚动跨度超过 0.9 个视口时补一次
 *    同步扫描；扫描队列清空后不再有任何 getBoundingClientRect 开销。
 * 5. 鼠标跟随 / 磁吸 / 聚光只在桌面、非粗指针、无触摸屏时注册，触屏与窄屏零监听。
 * 6. 首屏视差只作用于装饰层与背景，不碰文案与按钮的 transform / opacity，
 *    避免上一版「动画未播完时 CTA 隐形」重演。
 */
export function useHomeMotion(rootRef: RefObject<HTMLDivElement | null>) {
  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;

    const header = root.querySelector<HTMLElement>('.pub-header');
    const progress = root.querySelector<HTMLElement>('.pub-progress-bar');
    const intro = root.querySelector<HTMLElement>('.pub-intro');
    const main = root.querySelector<HTMLElement>('.pub-main');
    const drift = root.querySelector<HTMLElement>('.pub-marquee-drift');
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const desktop = window.matchMedia('(min-width: 901px)').matches;
    // 不用 (hover:hover) and (pointer:fine) 做硬门控：无头浏览器、远程桌面、
    // 部分触屏笔记本会把 hover / pointer 判成 none，桌面用户会完全拿不到交互。
    // 改成「明确是粗指针 / 有触摸屏 / 非桌面宽度」才禁用，其余桌面一律启用。
    const coarsePointer = window.matchMedia('(pointer: coarse)').matches;
    const touchCapable = (navigator.maxTouchPoints ?? 0) > 0;
    const pointerEnabled = !reduce && desktop && !coarsePointer && !touchCapable;
    const motion = !reduce;

    if (motion) root.classList.add('is-motion-ready');

    // —— 1) 进入视口再揭示 ——
    const nodes =
      !reduce && typeof IntersectionObserver !== 'undefined'
        ? Array.from(root.querySelectorAll<HTMLElement>('[data-reveal]'))
        : [];
    let pending = nodes.slice();
    let observer: IntersectionObserver | undefined;

    const reveal = (node: HTMLElement) => {
      node.classList.add('is-visible');
      observer?.unobserve(node);
    };
    /** 同步扫描：点亮所有「已进入或已被跨过」的区块，并把它移出待处理队列。 */
    const sweep = () => {
      if (pending.length === 0) return;
      const fold = window.innerHeight * 0.94;
      pending = pending.filter((node) => {
        if (node.getBoundingClientRect().top >= fold) return true;
        reveal(node);
        return false;
      });
    };

    if (nodes.length > 0) {
      observer = new IntersectionObserver(
        (entries) => {
          for (const entry of entries) {
            if (!entry.isIntersecting) continue;
            const node = entry.target as HTMLElement;
            reveal(node);
            pending = pending.filter((item) => item !== node);
          }
        },
        { rootMargin: '0px 0px -6% 0px', threshold: 0.05 },
      );
      nodes.forEach((node) => observer?.observe(node));
      root.classList.add('is-reveal-ready');
      // observer 首次回调是异步的，先同步点亮首屏内区块，避免首帧闪白
      sweep();
    }

    // —— 2) 首屏标题逐字符入场 + 900ms 超时兜底 ——
    let titleRafA = 0;
    let titleRafB = 0;
    let titleTimer = 0;
    if (motion) {
      const title = root.querySelector<HTMLElement>('[data-split-title]');
      if (title) {
        const show = () => title.classList.add('is-title-in');
        titleRafA = window.requestAnimationFrame(() => {
          titleRafB = window.requestAnimationFrame(show);
        });
        // 双 rAF 链路若被浏览器节流掐断，也必须落到可见终态。
        titleTimer = window.setTimeout(show, 900);
      }
    }

    // —— 3) 统计数字：命中视口后一次性从 0 滚到目标值 ——
    // 统计数字是 /public/overview 返回后才异步渲染的，effect 首次执行时 DOM 里
    // 还没有 [data-count]。用 MutationObserver 等它出现，拿到后立刻断开，
    // 避免「接口慢一点就永远不计数」以及常驻观察的开销。
    const counterFrames = new Set<number>();
    let counterObserver: IntersectionObserver | undefined;
    let mutationObserver: MutationObserver | undefined;
    const countUp = (node: HTMLElement) => {
      const target = Number(node.dataset.count ?? '0');
      if (!Number.isFinite(target) || target <= 0) return;
      const began = performance.now();
      const duration = 1000;
      const tick = (now: number) => {
        const p = Math.min(1, (now - began) / duration);
        const eased = 1 - Math.pow(1 - p, 4); // expo-out
        node.textContent = String(Math.round(target * eased));
        if (p < 1) counterFrames.add(window.requestAnimationFrame(tick));
        else node.textContent = String(target);
      };
      counterFrames.add(window.requestAnimationFrame(tick));
    };
    if (motion && typeof IntersectionObserver !== 'undefined') {
      counterObserver = new IntersectionObserver(
        (entries) => {
          for (const entry of entries) {
            if (!entry.isIntersecting) continue;
            const node = entry.target as HTMLElement;
            counterObserver?.unobserve(node);
            countUp(node);
          }
        },
        { threshold: 0.4 },
      );
      let settled = false;
      const ensureCounters = () => {
        if (settled) return;
        const found = root.querySelectorAll<HTMLElement>('[data-count]');
        if (found.length === 0) return;
        settled = true;
        found.forEach((node) => counterObserver?.observe(node));
        mutationObserver?.disconnect();
      };
      ensureCounters();
      if (!settled && main && typeof MutationObserver !== 'undefined') {
        mutationObserver = new MutationObserver(ensureCounters);
        mutationObserver.observe(main, { childList: true, subtree: true });
      }
    }

    // —— 4) Scroll spy：当前区块对应的导航项高亮 ——
    const sections = Array.from(root.querySelectorAll<HTMLElement>('main section[id]'));
    const links = Array.from(root.querySelectorAll<HTMLAnchorElement>('.pub-nav-link'));
    let sectionTops: Array<{ id: string; top: number }> = [];
    const measureSections = () => {
      const sy = window.scrollY;
      sectionTops = sections.map((section) => ({
        id: section.id,
        top: section.getBoundingClientRect().top + sy,
      }));
    };
    const spy = () => {
      if (links.length === 0 || sectionTops.length === 0) return;
      const line = window.scrollY + window.innerHeight * 0.36;
      let active = '';
      for (const section of sectionTops) {
        if (section.top <= line) active = section.id;
        else break;
      }
      for (const link of links) {
        link.classList.toggle('is-active', link.getAttribute('href') === `#${active}`);
      }
    };
    measureSections();
    let resizeObserver: ResizeObserver | undefined;
    if (main && typeof ResizeObserver !== 'undefined') {
      resizeObserver = new ResizeObserver(() => {
        measureSections();
        spy();
      });
      resizeObserver.observe(main);
    }

    // —— 5) 指针交互：光晕 / 磁吸 / 卡片聚光（仅桌面精确指针） ——
    let pointerFrame = 0;
    let introPointer: ((event: PointerEvent) => void) | undefined;
    const magnets: HTMLElement[] = [];
    let delegatedSpot: ((event: PointerEvent) => void) | undefined;
    const magnetMove = (event: Event) => {
      const el = event.currentTarget as HTMLElement;
      const pointer = event as PointerEvent;
      const rect = el.getBoundingClientRect();
      const dx = (pointer.clientX - (rect.left + rect.width / 2)) * 0.16;
      const dy = (pointer.clientY - (rect.top + rect.height / 2)) * 0.26;
      el.style.setProperty('--mag-x', `${dx.toFixed(1)}px`);
      el.style.setProperty('--mag-y', `${dy.toFixed(1)}px`);
    };
    const magnetLeave = (event: Event) => {
      const el = event.currentTarget as HTMLElement;
      el.style.setProperty('--mag-x', '0px');
      el.style.setProperty('--mag-y', '0px');
    };
    /* —— V2.4.40 指针轨迹：两颗圆点用不同阻尼追同一个目标 ——
       鼠标 1:1 跟随（dot），外圈用 0.22 阻尼滞后（trail），
       两者之间自然拉出一段「轨迹」。全程 rAF，指针停住就停帧。 */
    let cursorRaf = 0;
    let cursorX = -100;
    let cursorY = -100;
    let trailX = -100;
    let trailY = -100;
    let cursorMoved = false;

    const paintCursor = () => {
      cursorRaf = 0;
      const dot = root.querySelector<HTMLElement>('.pub-cursor-dot');
      const trail = root.querySelector<HTMLElement>('.pub-cursor-trail');
      if (!dot || !trail) return;
      trailX += (cursorX - trailX) * 0.22;
      trailY += (cursorY - trailY) * 0.22;
      dot.style.transform = `translate3d(${cursorX.toFixed(1)}px, ${cursorY.toFixed(1)}px, 0)`;
      trail.style.transform = `translate3d(${trailX.toFixed(1)}px, ${trailY.toFixed(1)}px, 0)`;
      // 仍有位移就继续补帧，直到追上目标
      if (Math.abs(cursorX - trailX) > 0.4 || Math.abs(cursorY - trailY) > 0.4) {
        cursorRaf = window.requestAnimationFrame(paintCursor);
      }
    };

    const cursorMove = (event: PointerEvent) => {
      cursorX = event.clientX;
      cursorY = event.clientY;
      if (!cursorMoved) {
        cursorMoved = true;
        trailX = cursorX;
        trailY = cursorY;
        root.classList.add('is-pointer-on');
      }
      if (cursorRaf === 0) cursorRaf = window.requestAnimationFrame(paintCursor);
    };

    // 悬停到可点元素时放大外圈：事件委托，异步渲染的卡片也覆盖
    let cursorHover: EventListener | undefined;
    if (pointerEnabled) {
      cursorHover = (event) => {
        const target = event.target;
        const hit =
          target instanceof Element &&
          !!target.closest('a, button, [role="tab"], [data-spotlight], .pub-rail');
        root.classList.toggle('is-cursor-active', hit);
      };
      root.addEventListener('pointerover', cursorHover, true);
    }

    /* 卡片聚光不用逐元素监听：卡片由接口数据异步渲染，effect 运行时还不存在。
       改为在 root 上做一次事件委托，动态出现的卡片也能覆盖。 */

    if (pointerEnabled) {
      if (intro) {
        introPointer = (event: PointerEvent) => {
          if (pointerFrame !== 0) return;
          const { clientX: x, clientY: y } = event;
          pointerFrame = window.requestAnimationFrame(() => {
            pointerFrame = 0;
            const rect = intro.getBoundingClientRect();
            if (rect.width <= 0 || rect.height <= 0) return;
            intro.style.setProperty('--mx', `${(((x - rect.left) / rect.width) * 100).toFixed(2)}%`);
            intro.style.setProperty('--my', `${(((y - rect.top) / rect.height) * 100).toFixed(2)}%`);
            // V2.4.41 首屏 3D 倾斜：指针在首屏内移动时，装饰层整体朝指针方向
            // 微倾（±2.2deg），与光晕位移叠加出「页面跟着手转」的纵深感。
            const px = (x - rect.left) / rect.width - 0.5;  // -0.5 ~ 0.5
            const py = (y - rect.top) / rect.height - 0.5;
            intro.style.setProperty('--tilt-x', `${(-py * 4.4).toFixed(2)}deg`);
            intro.style.setProperty('--tilt-y', `${(px * 4.4).toFixed(2)}deg`);
          });
        };
        intro.addEventListener('pointermove', introPointer, { passive: true });
      }
      root.querySelectorAll<HTMLElement>('[data-magnetic]').forEach((el) => {
        magnets.push(el);
        el.addEventListener('pointermove', magnetMove, { passive: true });
        el.addEventListener('pointerleave', magnetLeave);
      });
      delegatedSpot = (event: PointerEvent) => {
        const card =
          event.target instanceof Element
            ? (event.target.closest('[data-spotlight]') as HTMLElement | null)
            : null;
        if (!card || !root.contains(card)) return;
        const rect = card.getBoundingClientRect();
        card.style.setProperty('--spot-x', `${(event.clientX - rect.left).toFixed(1)}px`);
        card.style.setProperty('--spot-y', `${(event.clientY - rect.top).toFixed(1)}px`);
      };
      root.addEventListener('pointermove', delegatedSpot, { passive: true });
      root.addEventListener('pointermove', cursorMove, { passive: true });
      root.addEventListener('pointerleave', () => {
        root.classList.remove('is-pointer-on', 'is-cursor-active');
        cursorMoved = false;
      });
    }

    /* —— V2.4.42 成果横轨：sticky 舞台 + 纵向滚动进度驱动 translateX ——
       方案来自 JIEJOE「终极网页横向滑动效果」教程：外层容器高度 = 轨道溢出宽度，
       内层 sticky 停在视口，纵向滚过的比例直接映射成横向位移。
       好处是与滚动条 1:1 同步、天然跟手，彻底没有旧版「滚轮累加 + 吸附打架」的抖动。
       触屏 / 窄屏不做这一套（sticky 高度换算在移动端体验差），走原生横向滑动。 */
    const stages = motion && desktop
      ? Array.from(root.querySelectorAll<HTMLElement>('[data-rail-stage]'))
      : [];
    let stageWidths: { stage: HTMLElement; rail: HTMLElement }[] = [];

    const measureStages = () => {
      stageWidths = stages
        .map((stage) => {
          const rail = stage.querySelector<HTMLElement>('[data-rail]');
          return rail ? { stage, rail } : null;
        })
        .filter((x): x is { stage: HTMLElement; rail: HTMLElement } => x !== null);
      for (const { stage, rail } of stageWidths) {
        const distance = Math.max(0, rail.scrollWidth - rail.clientWidth);
        // 舞台高度 = 一屏 + 横向溢出宽度，纵向滚过的比例 1:1 映射成 translateX。
        // V2.5.5 曾在此加过 0.42 屏「停留段」，后来定位到末端空白的真根因是
        // .pub-rail 自身 overflow:hidden 让裁剪框跟着 transform 一起左移
        //（已在 home-archive.css 交给 .pub-rail-viewport 裁），停留段只会制造
        // 一段画面静止的空滚，故撤回到 V2.4.42 已验证的公式。
        stage.style.height = distance > 4 ? `${window.innerHeight + distance}px` : '';
        stage.dataset.distance = String(distance);
        // V2.5.0：数据变少 / 视口变化时旧的横向位移必须清掉，否则卡片会停在
        // 新进度算不出的偏移上（这是「横滚偶尔卡住」的一个真实来源）。
        if (distance <= 4) rail.style.transform = '';
      }
    };
    const paintStages = () => {
      for (const { stage, rail } of stageWidths) {
        const distance = Number(stage.dataset.distance ?? 0);
        const bar = stage.querySelector<HTMLElement>('[data-rail-progress]');
        const label = stage.querySelector<HTMLElement>('[data-rail-percent]');
        if (distance <= 4) {
          rail.classList.remove('is-rail-end');
          if (bar) bar.style.transform = 'scaleX(0)';
          if (label) label.textContent = '00%';
          continue;
        }
        const rect = stage.getBoundingClientRect();
        const total = stage.offsetHeight - window.innerHeight;
        if (total <= 0) {
          // 窄屏媒体查询把舞台高度放开了：退回原生横滑，不能留着旧位移
          rail.style.transform = '';
          rail.classList.remove('is-rail-end');
          if (bar) bar.style.transform = 'scaleX(0)';
          if (label) label.textContent = '00%';
          continue;
        }
        // stage 高度 = 一屏 + distance，total 就是可滚动的横向距离；
        // 进度到 1 时最后一张卡片正好完整停在视口内。
        const progress = Math.min(1, Math.max(0, -rect.top / Math.max(1, total)));
        rail.style.transform = `translate3d(${(-progress * distance).toFixed(2)}px, 0, 0)`;
        // V2.5.5：轨道右侧 6% 渐隐是「还有内容」的提示，但滚到末端时它会把
        // 最后一张卡片一起淡出，看起来像被裁掉、右边空一大块。进度过 90%
        // 就撤掉渐隐，让收尾那张卡片完整停在留白里。
        rail.classList.toggle('is-rail-end', progress > 0.9);
        if (bar) bar.style.transform = `scaleX(${progress.toFixed(4)})`;
        if (label) label.textContent = `${String(Math.round(progress * 100)).padStart(2, '0')}%`;
      }
    };
    if (stages.length > 0) measureStages();

    // —— 6) 滚动进度线 + 顶栏方向感知 + 视差 + spy + 大幅跳跃兜底 ——
    let frame = 0;
    let lastY = window.scrollY;
    const paint = () => {
      frame = 0;
      const y = window.scrollY;
      const max = document.documentElement.scrollHeight - window.innerHeight;
      const ratio = max > 0 ? Math.min(1, Math.max(0, y / max)) : 0;
      if (progress) progress.style.transform = `scaleX(${ratio})`;
      if (header) {
        header.classList.toggle('is-scrolled', y > 24);
        // V2.4.40：顶栏改为常驻吸顶（用户要求「顶端固定，往下滑时缩一点」），
        // 不再做下滑隐藏 / 上滑出现的方向感知 —— is-hidden 逻辑整体移除。
      }
      if (intro && y < window.innerHeight * 1.3) {
        const p = Math.min(1, Math.max(0, y / (window.innerHeight * 0.9)));
        intro.style.setProperty('--art-shift', `${(p * -120).toFixed(1)}px`);
        intro.style.setProperty('--art-rotate', `${(p * 26).toFixed(1)}deg`);
        intro.style.setProperty('--bg-shift', `${(p * 60).toFixed(1)}px`);
      }
      // 横纵联动：纵向滚动推动跑马灯横向漂移（滚动越深走得越远，限幅防夸张）。
      // drift 层与 track 的匀速 marquee 动画叠加，是两轴合成运动，不互相覆盖。
      if (drift && motion) {
        const shift = Math.max(-260, Math.min(0, -y * 0.09));
        drift.style.setProperty('--marquee-drift', `${shift.toFixed(1)}px`);
      }
      if (stageWidths.length > 0) paintStages();
      spy();
      if (pending.length > 0 && Math.abs(y - lastY) > window.innerHeight * 0.9) sweep();
      lastY = y;
    };
    const onScroll = () => {
      if (frame === 0) frame = window.requestAnimationFrame(paint);
    };
    // 舞台高度依赖「一屏高度 + 轨道溢出宽度」，视口变化必须重新量一次再重绘
    const onStageResize = () => {
      if (stageWidths.length === 0 && stages.length > 0) measureStages();
      else if (stages.length > 0) measureStages();
      onScroll();
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onStageResize, { passive: true });
    /* V2.5.0：JS 接管后轨道 overflow-x 被关掉，触控板的横向手势原本会失效。
       把「横向意图」换算成纵向滚动推进同一段 sticky 舞台，横划依然能翻卡片，
       且不引入第二套坐标（不写 scrollLeft），1:1 映射不变。 */
    const onTrackpadX = (event: WheelEvent) => {
      const stage = stageWidths[0]?.stage;
      if (!stage || Number(stage.dataset.distance ?? 0) <= 4) return;
      if (Math.abs(event.deltaX) <= Math.abs(event.deltaY)) return;
      const rect = stage.getBoundingClientRect();
      const midline = window.innerHeight * 0.5;
      if (rect.top > midline || rect.bottom < midline) return;
      window.scrollBy({ top: event.deltaX, behavior: 'auto' });
    };
    window.addEventListener('wheel', onTrackpadX, { passive: true });
    // 成果卡片由接口返回后才有宽度：数据一到就重量一次舞台高度，否则横滚距离为 0
    let stageObserver: ResizeObserver | undefined;
    if (stageWidths.length > 0 && typeof ResizeObserver !== 'undefined') {
      let lastDistance = -1;
      stageObserver = new ResizeObserver(() => {
        const rail = stageWidths[0]?.rail;
        if (!rail) return;
        const d = Math.max(0, rail.scrollWidth - rail.clientWidth);
        if (d === lastDistance) return;
        lastDistance = d;
        measureStages();
        onScroll();
      });
      stageWidths.forEach(({ rail }) => stageObserver?.observe(rail));
    }
    paint();

    return () => {
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', onStageResize);
      window.removeEventListener('wheel', onTrackpadX);
      stageObserver?.disconnect();
      if (frame) window.cancelAnimationFrame(frame);
      if (pointerFrame) window.cancelAnimationFrame(pointerFrame);
      if (titleRafA) window.cancelAnimationFrame(titleRafA);
      if (titleRafB) window.cancelAnimationFrame(titleRafB);
      if (titleTimer) window.clearTimeout(titleTimer);
      counterFrames.forEach((id) => window.cancelAnimationFrame(id));
      observer?.disconnect();
      counterObserver?.disconnect();
      mutationObserver?.disconnect();
      resizeObserver?.disconnect();
      stageWidths = [];
      if (intro && introPointer) intro.removeEventListener('pointermove', introPointer);
      magnets.forEach((el) => {
        el.removeEventListener('pointermove', magnetMove);
        el.removeEventListener('pointerleave', magnetLeave);
      });
      if (delegatedSpot) root.removeEventListener('pointermove', delegatedSpot);
      root.classList.remove('is-motion-ready');
      root.classList.remove('is-reveal-ready');
      header?.classList.remove('is-hidden');
      links.forEach((link) => link.classList.remove('is-active'));
    };
  }, [rootRef]);
}
