import { Button } from 'antd';
import { useCallback, useEffect, useRef, useState, type CSSProperties } from 'react';
import { AiAssistant } from '../components/AiAssistant';
import { ConflictCalendarLauncher } from '../components/ConflictCalendarLauncher';
import { DeveloperCredit } from '../components/DeveloperCredit';
import { GlitchLine } from '../components/GlitchLine';
import { HomeThemeToggle, type HomeTheme } from '../components/HomeThemeToggle';
import { HeroIntro } from '../components/HeroIntro';
import { WavyLines } from '../components/WavyLines';
import { useNavigate } from 'react-router-dom';
import {
  CheckCircleOutlined,
  ClockCircleOutlined,
  ExperimentOutlined,
  IdcardOutlined,
  TrophyOutlined,
} from '../icons';
import { SHOWCASE_GALLERIES } from '../data/gallery';
import { formatDate, formatDateTime, labHeadline } from '../lib/format';
import { publicApi } from '../services/resources';
import { getUser, homePath } from '../stores/session';
import { scrollToSection, useHomeMotion } from '../hooks/useHomeMotion';
import type { PublicOverview } from '../types/api';

const ROLE_LABEL: Record<string, string> = { admin: '实验员', teacher: '教师', student: '学生' };

/**
 * V2.4.38：内容优先级按「成果 → 实验室 → 开放课程」重排，导航顺序与页面一致。
 * 「如何预约」「开展情况」是说明性分区，放在两个主内容之后、开放课程之前。
 */
const NAV_ITEMS = [
  { id: 'pub-showcases', label: '成果' },
  { id: 'pub-labs', label: '实验室' },
  { id: 'pub-steps', label: '如何预约' },
  { id: 'pub-courses', label: '开放课程' },
];

const GUIDE = [
  {
    icon: <ExperimentOutlined />,
    title: '开放对象',
    text: '本校高中学生；教师可代学生提交实验申请。',
  },
  {
    icon: <IdcardOutlined />,
    title: '账号与审核',
    text: '学生用班级＋姓名注册，在册名单内免审核直接开通并需首次改密；教师用 18 位身份证号码注册，由实验员审核。',
  },
  {
    icon: <CheckCircleOutlined />,
    title: '使用原则',
    text: '先预约后使用，按审核通过的实验室与时段到室。',
  },
];

const STEPS = [
  { no: '01', title: '注册账号', text: '学生填班级与姓名、教师填 18 位身份证号；名单内的学生提交后直接开通。' },
  { no: '02', title: '提交申请', text: '登录后选择实验室、日期与节次，填写实验内容。' },
  { no: '03', title: '等待审核', text: '审核结果在系统内反馈；通过后按预约时段到室。' },
  { no: '04', title: '展示成果', text: '符合公开与授权要求的成果，可在首页成果区展示。' },
];

/** 无限跑马灯：两组完全相同的内容，轨道位移 -50% 实现无缝循环。 */
const MARQUEE_ITEMS = [
  'SHOWCASE', '成果展示', 'LABORATORY', '实验室',
  'OPEN COURSE', '开放课程', 'RESEARCH', '课题探究',
];

/**
 * V2.4.40：实验室按楼层归类。
 * 学校房间号首位即楼层（103→1 楼、507→5 楼），因此不依赖额外字段，
 * 直接取 room_code 首位即可；异常数据归入「其他」而不是丢掉。
 */
const FLOOR_META: Record<string, { label: string; note: string }> = {
  '1': { label: '一楼', note: '化学实验区' },
  '2': { label: '二楼', note: '生物实验区' },
  '3': { label: '三楼', note: '物理实验区' },
  '4': { label: '四楼', note: '信息技术与专用教室' },
  '5': { label: '五楼', note: '艺术与创客空间' },
};

function floorOf(roomCode: string): string {
  const first = (roomCode ?? '').trim().charAt(0);
  return FLOOR_META[first] ? first : 'other';
}

type LabItem = PublicOverview['labs']['items'][number];

/** 楼层导航：左侧竖排楼层列表，点一层右侧只显示该层，无「全部」。 */
function FloorNav({
  groups,
  active,
  onPick,
}: {
  groups: { key: string; label: string; note: string; count: number }[];
  active: string;
  onPick: (key: string) => void;
}) {
  return (
    <nav className="pub-floor-nav" aria-label="按楼层筛选实验室">
      {groups.map((g, i) => (
        <button
          key={g.key}
          type="button"
          aria-current={active === g.key}
          className={active === g.key ? 'pub-floor-nav-item is-active' : 'pub-floor-nav-item'}
          onClick={() => onPick(g.key)}
        >
          <span className="pub-floor-nav-index" aria-hidden="true">
            {String(i + 1).padStart(2, '0')}
          </span>
          <span className="pub-floor-nav-text">
            <span className="pub-floor-name">{g.label}</span>
            <span className="pub-floor-note">{g.note}</span>
          </span>
          <span className="pub-floor-count">{g.count}</span>
        </button>
      ))}
    </nav>
  );
}

export function PublicHomePage() {
  const nav = useNavigate();
  const user = getUser();
  const rootRef = useRef<HTMLDivElement>(null);
  const [data, setData] = useState<PublicOverview | null>(null);
  const [failed, setFailed] = useState(false);
  const [floor, setFloor] = useState<string>('1');

  // V2.4.42 主题：类名只在 .pub 根节点上切换，不污染全局（后台 / 登录页不受影响）
  // V2.5.9：切换入口移到底部页脚，拨杆本身仍调用同一份 applyDocumentTheme。
  const applyTheme = useCallback((theme: HomeTheme) => {
    const root = rootRef.current;
    if (!root) return;
    root.dataset.theme = theme;
    root.classList.toggle('is-light', theme === 'light');
    // 工作台外壳不读 .pub 节点，靠 <html> 上的同一枚类名吃到同一套纸色
    document.documentElement.classList.toggle('is-light', theme === 'light');
  }, []);

  useHomeMotion(rootRef);

  // 开场动画：幕布掀开 + 字符起立。CSS 已经给了 1.9s 的自兜底，
  // 这里再在 DOM 就绪后立刻放行，保证即使字体慢也不会一直挡着首屏。
  // 注意：必须直接操作 DOM 类而不是 useState —— 根节点 className 一旦由
  // React 状态驱动，60ms 后的 re-render 会把 useHomeMotion 手动加上的
  // is-motion-ready / is-reveal-ready 整个覆盖抹掉，全部门控动效随之失效。
  useEffect(() => {
    const t = window.setTimeout(() => rootRef.current?.classList.add('is-intro-ready'), 60);
    return () => window.clearTimeout(t);
  }, []);

  useEffect(() => {
    publicApi
      .overview()
      .then(setData)
      .catch(() => setFailed(true));
  }, []);

  // 楼层分组：只统计真实存在的楼层，顺序按 1→5→其他
  const labItems: LabItem[] = data?.labs?.items ?? [];
  const floorGroups = Object.keys(FLOOR_META)
    .map((key) => ({
      key,
      label: FLOOR_META[key].label,
      note: FLOOR_META[key].note,
      count: labItems.filter((l) => floorOf(l.room_code) === key).length,
    }))
    .filter((g) => g.count > 0)
    .concat(
      labItems.some((l) => floorOf(l.room_code) === 'other')
        ? [{ key: 'other', label: '其他', note: '未标注楼层', count: labItems.filter((l) => floorOf(l.room_code) === 'other').length }]
        : [],
    );
  const shownLabs = labItems.filter((l) => floorOf(l.room_code) === floor);

  const coursePath =
    user?.role === 'admin'
      ? '/admin/courses'
      : user?.role === 'student'
        ? '/student/courses'
        : user
          ? '/teacher/schedule'
          : '/login';

  return (
    <div className="pub" ref={rootRef}>
      {/* V2.6.0 开屏：吉祥物线条勾勒 → 散开 → 首屏浮起；reduce 下不渲染 */}
      <HeroIntro />
      {/* 指针跟随光斑：两颗不同阻尼的圆点，形成轻微的轨迹拖尾 */}
      <div className="pub-cursor" aria-hidden="true">
        <span className="pub-cursor-dot" />
        <span className="pub-cursor-trail" />
      </div>
      <a className="pub-skip" href="#pub-main">
        跳到主要内容
      </a>

      <header className="pub-header">
        <div className="pub-progress" aria-hidden="true">
          <span className="pub-progress-bar" />
        </div>
        <div className="pub-header-inner">
          <div className="pub-brand">
            <img
              className="pub-logo"
              src="/brand/logo-white.webp"
              alt="成都市第二十中学校"
              width={228}
              height={74}
            />
            <span className="pub-brand-divider" aria-hidden="true" />
            <span className="pub-brand-name">大同科创共享中心预约平台</span>
          </div>
          <nav className="pub-nav" aria-label="首页导航">
            <HomeNavLinks />
          </nav>
          {user ? (
            <div className="pub-actions">
              <span className="pub-user">
                {ROLE_LABEL[user.role] ?? '用户'} {user.name}
              </span>
              <ConflictCalendarLauncher variant="ghost" onRequireLogin={() => nav('/login')} />
              <Button type="primary" className="touch" onClick={() => nav(homePath(user.role, false))}>
                进入工作台
              </Button>
            </div>
          ) : (
            <div className="pub-actions">
              <ConflictCalendarLauncher variant="ghost" onRequireLogin={() => nav('/login')} />
              <Button type="primary" className="touch" onClick={() => nav('/login')}>
                一键登录
              </Button>
            </div>
          )}
        </div>
      </header>

      <nav className="pub-subnav" aria-label="首页导航（移动端）">
        <HomeNavLinks />
      </nav>

      <main id="pub-main" className="pub-main">
        <section className="pub-intro">
          {/* V2.5.0 蓝晒档案：左缘刻度尺 + 机打档案头，与坐标网格同属记录纸语汇 */}
          <span className="pub-archive-ruler" aria-hidden="true" />
          <div className="pub-archive-meta" aria-hidden="true">
            <span>ARCHIVE / NO.20 · 1930 — <b>DATONG SCI-TECH</b></span>
            <span>SHEET 01 / 05 · LAB · SHARE · CREATE</span>
          </div>
          {/* V2.4.42 首屏波纹线条：指针划过会鼓起波纹再自行平息 */}
          <WavyLines />
          {/* V2.5.6：网盘主文件夹的校门线稿 → 透明底纯线条遮罩，落在首屏右半边。
              mask 让白底彻底消失，线条颜色随亮暗主题切换，不再有白块图片。 */}
          <div className="pub-intro-gate" aria-hidden="true">
            <span className="pub-gate-sheet" />
            <span className="pub-gate-caption">GATE ELEVATION / 1930 · CHENGDU NO.20 MIDDLE SCHOOL</span>
            <span className="pub-gate-rule" />
          </div>
          {/* 纯装饰几何层：不进可访问性树，不加载任何图片 */}
          <div className="pub-stage-art" aria-hidden="true">
            <span className="pub-art-glow" />
            <span className="pub-art-ring" />
            <span className="pub-art-ring pub-art-ring--inner" />
            <span className="pub-art-line" />
          </div>
          <p className="pub-eyebrow pub-hero-rise" style={{ '--rise': 0 } as CSSProperties}>成都市第二十中学校 · 高中教育技术保障中心</p>
          <SplitTitle />
          <GlitchLine text="LAB · SHARE · CREATE" />
          <p>{data?.center.description ?? '面向本校高中学生开放实验室预约、开放实验课程与成果分享。'}</p>
          <p className="pub-intro-line">{labHeadline(data ?? undefined)}</p>

          <div className="pub-heritage" aria-label="成都市第二十中学校沿革">
            <span className="pub-heritage-year">1930</span>
            <span className="pub-heritage-rule" aria-hidden="true" />
            <span className="pub-heritage-motto">天下大同 · 人人为公</span>
            <span className="pub-heritage-en">CHENGDU NO.20 MIDDLE SCHOOL</span>
          </div>
          <div className="pub-intro-actions pub-hero-rise" style={{ '--rise': 1 } as CSSProperties}>
            <MagneticCta label="看看成果" target="pub-showcases" variant="primary" />
            <MagneticCta label="实验室一览" target="pub-labs" variant="ghost" />
          </div>
          <span className="pub-scroll-cue" aria-hidden="true">
            SCROLL <i>↓</i>
          </span>
        </section>

        <Marquee />

        <section className="pub-guide" aria-label="服务说明" data-reveal>
          {GUIDE.map((item) => (
            <div className="pub-guide-item" key={item.title}>
              <span className="pub-guide-icon">{item.icon}</span>
              <div>
                <h2>{item.title}</h2>
                <p>{item.text}</p>
              </div>
            </div>
          ))}
        </section>

        {failed ? (
          <div className="pub-alert" role="alert">
            内容加载失败，请稍后刷新。首页说明仍可查看。
          </div>
        ) : null}

        {/* ① 成果：新的第一优先级内容 */}
        <section id="pub-showcases" className="pub-section" data-reveal>
          <div className="pub-section-head">
            <h2>成果</h2>
            <span className="meta">
              <TrophyOutlined /> 公开展示
            </span>
          </div>
          {data && data.showcases.length === 0 ? (
            <div className="pub-empty">
              <TrophyOutlined />
              <p>成果整理中</p>
              <span>仅展示已发布、互联网公开且满足授权要求的成果。</span>
            </div>
          ) : (
            /* V2.4.42：改 sticky 舞台 + 纵向进度驱动 translateX。
               外层高度由 hook 按轨道溢出宽度动态撑开，滚动经过时卡片横向推进，
               滚动离开才继续往下 —— 与滚动条严格 1:1 同步，天然不抖。 */
            <div className="pub-rail-stage" data-rail-stage>
              <div className="pub-rail-viewport">
                <div className="pub-rail" data-rail>
                  {(data?.showcases ?? []).map((item) => {
                    const g = SHOWCASE_GALLERIES[item.title];
                    const cover = item.cover_storage_key || g?.cover;
                    return (
                      <article
                        key={item.id}
                        className="pub-card pub-showcase pub-showcase--clickable"
                        data-spotlight=""
                        onClick={() => nav(`/showcase/${item.id}`)}
                      >
                        {cover ? (
                          <img className="pub-showcase-cover" src={cover} alt={item.title} loading="lazy" />
                        ) : null}
                        <h3>{item.title}</h3>
                        <p className="pub-card-sub">{item.summary || '成果展示'}</p>
                        <p className="pub-card-meta">
                          {g ? `${g.images.length} 张照片 · 阅读图文` : formatDate(item.published_at)}
                        </p>
                        <p className="pub-showcase-go">
                          阅读成果 <span aria-hidden="true">↗</span>
                        </p>
                      </article>
                    );
                  })}
                </div>
                {/* V2.5.0 横滚进度刻度：把「这一段在横向走」明确显示出来 */}
                <div className="pub-rail-progress" aria-hidden="true">
                  <span data-rail-progress />
                </div>
                <div className="pub-rail-progress-label" aria-hidden="true">
                  <span>成果档案</span>
                  <span data-rail-percent>00%</span>
                </div>
              </div>
            </div>
          )}
          {(data?.showcases ?? []).length > 1 ? (
            <p className="pub-rail-hint" aria-hidden="true">
              <span>继续下滑 · 成果横向推进</span>
              <i>⟶</i>
            </p>
          ) : null}
        </section>

        {/* ② 实验室 */}
        <section id="pub-labs" className="pub-section" data-reveal>
          <div className="pub-section-head">
            <h2>实验室</h2>
            <span className="meta">
              {data
                ? `共 ${data.labs.total} 间实验室${data.labs.open_total ? ` · ${data.labs.open_total} 间可预约` : ' · 暂未开放预约'}${(data.labs.items ?? []).some((l) => (l.images?.length ?? 0) > 0) ? ' · 含实拍照片' : ''}`
                : '加载中'}
            </span>
          </div>
          <div className="safety-note" role="note">
            <span className="safety-note-icon" aria-hidden="true">
              !
            </span>
            <p>
              <strong>安全提示</strong>
              实验室涉及危化品等安全隐患，具体隐患以各房间标注为准；须在教师或实验员指导下按规程使用，未经许可请勿擅自进入或操作器材。
            </p>
          </div>
          {data?.labs && data.labs.items.length === 0 ? (
            <div className="pub-empty">
              <ExperimentOutlined />
              <p>实验室信息录入中</p>
              <span>房间录入后即可在这里查看名称、容量与实拍照片。</span>
            </div>
          ) : (
            <>
              <div className="pub-labs-split">
                <FloorNav groups={floorGroups} active={floor} onPick={setFloor} />
                <div className="pub-floor-panel">
                  <p className="pub-floor-summary" aria-live="polite">
                    {`当前显示 ${shownLabs.length} 间 · ${FLOOR_META[floor]?.label ?? '其他'}${FLOOR_META[floor] ? ' · ' + FLOOR_META[floor].note : ''}`}
                  </p>
                  <div className="pub-labs" data-floor={floor}>
                    {shownLabs.map((lab) => (
                      <LabPhotoCard key={lab.id} lab={lab} />
                    ))}
                  </div>
                </div>
              </div>
            </>
          )}
        </section>

        {/* V2.7.11：近期可报名移到透视组之前、实验室之后。 */}
        <section id="pub-courses" className="pub-section" data-reveal>
          <div className="pub-section-head">
            <h2>近期可报名</h2>
            <span className="meta">{data ? `共 ${data.courses_upcoming.length} 门在招` : '加载中'}</span>
          </div>
          {data && data.courses_upcoming.length === 0 ? (
            <div className="pub-empty">
              <ClockCircleOutlined />
              <p>近期暂无开放报名的课程</p>
              <span>课程发布后会在这里出现，可先登录查看实验室与预约入口。</span>
            </div>
          ) : (
            <div className="pub-cards">
              {(data?.courses_upcoming ?? []).map((course) => (
                <article key={course.id} className="pub-card" data-spotlight="">
                  <h3>{course.title}</h3>
                  <p className="pub-card-sub">{course.summary || '开放实验课程'}</p>
                  <p className="pub-card-meta">
                    <ClockCircleOutlined /> {course.room} · {course.lab_name}
                  </p>
                  <p className="pub-card-meta">开课 {formatDateTime(course.starts_at)}</p>
                  <p className="pub-card-meta">报名至 {formatDateTime(course.signup_deadline)}</p>
                  <div className="pub-card-foot">
                    <span className={course.remaining <= 3 ? 'pub-remaining low' : 'pub-remaining'}>
                      余 {course.remaining} / {course.capacity}
                    </span>
                    <Button size="small" onClick={() => nav(coursePath)}>
                      查看
                    </Button>
                  </div>
                </article>
              ))}
            </div>
          )}
        </section>

        {/* V2.6.0 · 简介 + 如何预约合并为一段连续透视场景
            共用一块 640px 的 3D 舞台：纸面从简介一路延伸到四步，背后四层
            「预约」由远及近放大，越往下读越像走进长廊。整段只挂一个滚动动画。 */}
        <section id="pub-about" className="pub-section pub-chamber" data-reveal>
          <div className="pub-chamber-scene" aria-hidden="true">
            <div className="pub-chamber-stage">
              {/* V2.6.2 · 长廊里的线：消失点放射线 + 竖向分栏格。
                  此前这一段只有四层大字与一块纸面，没有「线」，
                  透视感就只剩字号变化。现在补上两层线：
                    · pub-chamber-rays：从消失点（50% 46%）向四周发散的细线
                    · pub-chamber-cols：竖向分栏格，纸面遮住中段，两侧露出
                  两层都跟着舞台一起被 rotateY，纵深感来自同一套 3D 变换。 */}
              <span className="pub-chamber-rays" />
              <span className="pub-chamber-cols" />
              <div className="pub-chamber-lane">
                {['预约', '预约', '预约', '预约'].map((word, i) => (
                  <span className="pub-chamber-word" key={i} style={{ '--r': i } as CSSProperties}>
                    {word}
                  </span>
                ))}
              </div>
              <span className="pub-chamber-sheet">
                {/* 纸面底纹层：纸色本来就是半透明的，没有底纹时字从纸后面「透」出来
                    （opacity 参与层叠，而不是被纸挡住）。这层壁纸负责挡住字、只留边缘露头。 */}
                <span className="pub-chamber-paper" />
              </span>
            </div>
          </div>

          <div className="pub-chamber-body">
            <div className="pub-chamber-about">
              <p className="pub-chamber-tag">ABOUT / 简介</p>
              <div className="pub-about-body">
                <p>成都市第二十中学校创办于 1930 年，前身是私立大同中学。把实验室、机房与创客空间放进同一张预约表，是这所学校近几年才做的事。</p>
                <p>大同科创共享中心不是另一套选课系统。学生用班级加姓名就能申请，实验员按节次审核，同一间房同一时段只可能被一笔有效预约占用。课题申报、实验记录、失败复盘与成果展示跟着学生走，留下的是过程，不只是一个分数。</p>
                <p>系统由高中教育技术保障中心维护，面向本校高中师生开放。公开首页只放可以公开的内容；涉及未成年人的照片与姓名，需监护人授权后才会展示。</p>
              </div>
              <div className="pub-about-facts" aria-label="平台概况">
                <div><strong>1930</strong><span>建校年份</span></div>
                <div><strong>{data?.labs?.open_total ?? '—'}</strong><span>开放实验室</span></div>
                <div><strong>2</strong><span>工作日审核时限</span></div>
              </div>
            </div>

            <div id="pub-steps" className="pub-chamber-work">
              <p className="pub-chamber-tag">WORK / 如何预约</p>
              <div className="pub-chamber-head">
                <h2>四步完成一次预约</h2>
                <span className="pub-chamber-note">审核时限 2 个工作日 · 同一时段一间房只认一笔有效预约</span>
              </div>
              <ol className="pub-steps">
                {STEPS.map((step, i) => (
                  <li key={step.no} style={{ '--i': i } as CSSProperties}>
                    <span className="mono pub-step-no">
                      #dtkc-{String(i + 1).padStart(4, '0')}/0{STEPS.length}
                    </span>
                    <h3>{step.title}</h3>
                    <p>{step.text}</p>
                  </li>
                ))}
              </ol>
            </div>
          </div>

        {/* V2.7.11：开展情况（含「已开展活动」）归入透视组，与简介 / 预约同一场景。 */}
        <section className="pub-section pub-record" data-reveal>
          <div className="pub-section-head">
            <h2>开展情况</h2>
            <span className="meta">由系统实际记录自动更新</span>
          </div>
          <div className="pub-stats">
            <div>
              <strong data-count={data && data.activity_total > 0 ? data.activity_total : undefined}>
                {data && data.activity_total > 0 ? data.activity_total : '—'}
              </strong>
              <span>已开展活动</span>
            </div>
            <div>
              <strong data-count={data && (data.labs.open_total ?? 0) > 0 ? data.labs.open_total : undefined}>
                {data && (data.labs.open_total ?? 0) > 0 ? data.labs.open_total : '—'}
              </strong>
              <span>开放实验室</span>
            </div>
            <div>
              <strong
                data-count={
                  data && data.courses_upcoming.length > 0 ? data.courses_upcoming.length : undefined
                }
              >
                {data && data.courses_upcoming.length > 0 ? data.courses_upcoming.length : '—'}
              </strong>
              <span>
                <ExperimentOutlined /> 在招开放课
              </span>
            </div>
          </div>
          {data && data.activity_total === 0 && (data.labs.open_total ?? 0) === 0 ? (
            <p className="meta">统计从首次实验室开放与活动完成后开始累计。</p>
          ) : null}
        </section>
        </section>

      </main>

      <footer className="pub-footer" data-reveal>
        {/* 页脚大字：逐字升起，与首屏标题同一套字符动效，形成首尾呼应 */}
        <p className="pub-footer-big" aria-label="大同科创共享中心">
          {Array.from('大同科创共享中心').map((char, i) => (
            <span className="pub-footer-char" key={i} style={{ '--i': i } as CSSProperties} aria-hidden="true">
              {char}
            </span>
          ))}
        </p>
        <div className="pub-footer-marquee" aria-hidden="true">
          <div className="pub-footer-marquee-track">
            {[0, 1].map((copy) => (
              <span key={copy}>
                DATONG KECHUANG SHARED CENTER · 成都市第二十中学校 · SINCE 1930 · 天下大同 人人为公 ·&nbsp;
              </span>
            ))}
          </div>
        </div>
        <div className="pub-footer-inner">
          <div className="pub-footer-col pub-footer-about">
            <span className="pub-footer-mark" aria-hidden="true">
              <img src="/brand/emblem.png" alt="" />
            </span>
            <div>
              <p className="pub-footer-title">大同科创共享中心预约平台</p>
              <p>成都市第二十中学校 · 高中教育技术保障中心</p>
              <p className="pub-footer-motto">厚德明理 · 励志笃行 · 情智并育 · 慧行天下</p>
            </div>
          </div>
          <div className="pub-footer-col">
            <h3>联系与备案</h3>
            <p>地址：四川省成都市金牛区育英路 6 号</p>
            <p>
              <a href="https://beian.miit.gov.cn/" target="_blank" rel="noreferrer noopener">
                蜀ICP备15006431号-2
              </a>
            </p>
          </div>
          <div className="pub-footer-col">
            <h3>快速入口</h3>
            <p>
              <a href="/login">登录</a> · <a href="/register">注册账号</a>
            </p>
            <p>
              <a href="/#pub-labs">实验室一览</a>
            </p>
          </div>
        </div>
        <div className="pub-footer-bottom">
          <span>Copyright © 成都市第二十中学校</span>
          <div className="pub-footer-foot-right">
            <HomeThemeToggle onChange={applyTheme} />
            <DeveloperCredit />
          </div>
        </div>
      </footer>
      <AiAssistant />
    </div>
  );
}

/**
 * V2.5.5 首屏主标题：八个字改成「鼠标放上去故障、移开复原」。
 *
 * 旧的逐字升起入场、单字 hover 起跳全部由 home-archive.css 关掉，字符现在
 * 只承担一件事：把指针到每个字的距离换算成局部故障强度 --gx，交给 CSS 做
 * 水平切片错位（TARE 页脚那种像素阶梯）。先批量读布局再批量写变量，避免
 * pointermove 高频下 8 次「写→读」引起的强制同步重排。
 *
 * 屏幕阅读器读 h1 的 aria-label，字符层与两个切片副本都不进可访问性树。
 */
function SplitTitle() {
  const ref = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const chars = Array.from(el.querySelectorAll<HTMLElement>('.pub-char'));
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    let alive = true;
    let burstTimer = 0;
    let offTimer = 0;

    const onMove = (event: PointerEvent) => {
      // 先批量读布局、再批量写变量：8 次「写→读」会在高频 pointermove 下
      // 触发强制同步重排，反过来把故障效果拖成逐字卡顿。
      const rects = chars.map((c) => c.getBoundingClientRect());
      rects.forEach((r, i) => {
        const dx = Math.max(0, r.left - event.clientX, event.clientX - r.right);
        const dy = Math.max(0, r.top - event.clientY, event.clientY - r.bottom);
        const near = Math.max(0, 1 - Math.hypot(dx, dy) / 210);
        // 指针一进标题，八个字就整体进入故障（基础 42%）；离指针越近切片越碎。
        // 这样「鼠标放上去」是整行故障，而不是只有一两个字孤零零地抖。
        const strength = 0.42 + near * 0.58;
        chars[i].style.setProperty('--gx', `${(strength * 20).toFixed(1)}px`);
        chars[i].style.setProperty('--ga', strength.toFixed(3));
      });
    };
    const onLeave = () => {
      for (const c of chars) {
        c.style.setProperty('--gx', '0px');
        c.style.setProperty('--ga', '0');
      }
    };
    el.addEventListener('pointermove', onMove, { passive: true });
    el.addEventListener('pointerleave', onLeave);

    /* V2.5.6：三篇教程里的 glitch 都是纯 CSS 自动循环，不依赖交互。这里按
       同一节奏做低频爆发，让「动画即可」也成立；hover 仍是即时加剧的响应
       动作，移开照常复原。低频 + 短促，不让整行一直抖。 */
    const fire = () => {
      if (!alive) return;
      el.classList.add('is-glitching');
      offTimer = window.setTimeout(() => el.classList.remove('is-glitching'), 620);
      burstTimer = window.setTimeout(fire, 4800 + Math.random() * 3600);
    };
    if (!reduce) burstTimer = window.setTimeout(fire, 1500);

    return () => {
      alive = false;
      window.clearTimeout(burstTimer);
      window.clearTimeout(offTimer);
      el.classList.remove('is-glitching');
      el.removeEventListener('pointermove', onMove);
      el.removeEventListener('pointerleave', onLeave);
    };
  }, []);

  return (
    <h1 className="pub-title" ref={ref} data-split-title aria-label="大同科创 共享中心">
      {(['大同科创', '共享中心'] as const).map((line, lineIndex) => (
        <span className="pub-title-line" key={line} aria-hidden="true">
          {Array.from(line).map((char, i) => (
            <span
              className="pub-char"
              data-char={char}
              key={`${lineIndex}-${i}`}
              style={{ '--i': lineIndex * 4 + i } as CSSProperties}
            >
              {char}
            </span>
          ))}
        </span>
      ))}
    </h1>
  );
}

/**
 * 磁性 CTA：双层文字切片，hover 时上层上移、下层补位（wodniack 的字符翻转），
 * 整个按钮还会朝指针方向轻微位移；位移由 useHomeMotion 写 CSS 变量驱动。
 */
function MagneticCta({
  label,
  target,
  variant,
}: {
  label: string;
  target: string;
  variant: 'primary' | 'ghost';
}) {
  return (
    <button
      type="button"
      data-magnetic=""
      className={`pub-cta ${variant === 'primary' ? 'pub-cta--primary' : 'pub-cta--ghost'} touch`}
      onClick={() => scrollToSection(target)}
    >
      <span className="pub-cta-label">
        <span className="pub-cta-slice">{label}</span>
        <span className="pub-cta-slice" aria-hidden="true">{label}</span>
      </span>
      <span className="pub-cta-arrow" aria-hidden="true">↗</span>
    </button>
  );
}

/** 无限跑马灯：内容重复两遍，轨道位移 -50% 时首尾正好接上。
 *  drift 层负责「纵向滚动推横向漂移」：滚得越深，带子往左走得越远，
 *  与 track 自身的匀速动画叠加成横纵两轴的运动（交互术语：scroll-linked horizontal drift）。 */
function Marquee() {
  return (
    <div className="pub-marquee" aria-hidden="true">
      <div className="pub-marquee-drift">
        <div className="pub-marquee-track">
        {[0, 1].map((copy) => (
          <div className="pub-marquee-group" key={copy}>
            {MARQUEE_ITEMS.map((item) => (
              <span className="pub-marquee-item" key={`${copy}-${item}`}>
                {item} <i>✳</i>
              </span>
            ))}
          </div>
        ))}
        </div>
      </div>
    </div>
  );
}

/** 两组导航共用同一份链接；display:none 的那组不会进入可访问性树。 */
function HomeNavLinks() {
  return (
    <>
      {NAV_ITEMS.map((item) => (
        <a
          key={item.id}
          className="pub-nav-link"
          href={`#${item.id}`}
          onClick={(event) => {
            event.preventDefault();
            scrollToSection(item.id);
          }}
        >
          {item.label}
        </a>
      ))}
    </>
  );
}

/** 实验室卡片：有实拍图时展示并可左右切换，没图的房间保持原有纯文字卡片。 */
function LabPhotoCard({ lab }: { lab: PublicOverview['labs']['items'][number] }) {
  const [i, setI] = useState(0);
  const images = lab.images ?? [];
  const bookable = lab.open_status === 'open';
  return (
    <article className="pub-card pub-lab-card" data-spotlight="">
      {images.length > 0 ? (
        <div className="pub-lab-photo">
          <img src={images[i]} alt={`${lab.name} ${(window as unknown as { __DEMO_SITE__?: unknown }).__DEMO_SITE__ ? '插画' : '实拍'} ${i + 1}`} loading="lazy" />
          {images.length > 1 ? (
            <>
              <button
                type="button"
                className="pub-lab-nav prev"
                aria-label="上一张"
                onClick={() => setI((i - 1 + images.length) % images.length)}
              >
                ‹
              </button>
              <button
                type="button"
                className="pub-lab-nav next"
                aria-label="下一张"
                onClick={() => setI((i + 1) % images.length)}
              >
                ›
              </button>
              <span className="pub-lab-count">
                {i + 1} / {images.length}
              </span>
            </>
          ) : null}
        </div>
      ) : null}
      <span className="mono pub-room">{lab.room_code}</span>
      <h3>{lab.name}</h3>
      <p className="pub-card-sub">
        {[lab.campus, lab.capacity ? `${lab.capacity} 人` : null].filter(Boolean).join(' · ')}
      </p>
      <div className="pub-lab-tags">
        <span className={bookable ? 'pub-badge' : 'pub-badge pub-badge--muted'}>
          {bookable ? '可预约' : '暂未开放'}
        </span>
        {(lab.hazard_labels ?? []).map((t) => (
          <span className="lab-hazard-tag" key={t}>
            {t}
          </span>
        ))}
      </div>
    </article>
  );
}
