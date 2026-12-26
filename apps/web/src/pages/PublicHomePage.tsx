import { Button } from 'antd';
import { useCallback, useEffect, useRef, useState, type CSSProperties } from 'react';
import { AiAssistant } from '../components/AiAssistant';
import { GlitchLine } from '../components/GlitchLine';
import { HomeThemeToggle, type HomeTheme } from '../components/HomeThemeToggle';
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
  const applyTheme = useCallback((theme: HomeTheme) => {
    const root = rootRef.current;
    if (!root) return;
    root.dataset.theme = theme;
    root.classList.toggle('is-light', theme === 'light');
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
  const labItems: LabItem[] = data?.labs.items ?? [];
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
      {/* 开场幕布：与首屏同色，字符起立后向上掀起；reduce 下直接不渲染动画 */}
      <div className="pub-curtain" aria-hidden="true" />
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
              <Button type="primary" className="touch" onClick={() => nav(homePath(user.role, false))}>
                进入工作台
              </Button>
              <HomeThemeToggle onChange={applyTheme} />
            </div>
          ) : (
            <>
              <Button type="primary" className="touch" onClick={() => nav('/login')}>
                一键登录
              </Button>
              <HomeThemeToggle onChange={applyTheme} />
            </>
          )}
        </div>
      </header>

      <nav className="pub-subnav" aria-label="首页导航（移动端）">
        <HomeNavLinks />
      </nav>

      <main id="pub-main" className="pub-main">
        <section className="pub-intro">
          {/* V2.4.42 首屏波纹线条：指针划过会鼓起波纹再自行平息 */}
          <WavyLines />
          {/* 纯装饰几何层：不进可访问性树，不加载任何图片 */}
          <div className="pub-stage-art" aria-hidden="true">
            <span className="pub-art-glow" />
            <span className="pub-art-ring" />
            <span className="pub-art-ring pub-art-ring--inner" />
            <span className="pub-art-line" />
          </div>
          <p className="pub-eyebrow">成都市第二十中学校 · 高中教育技术保障中心</p>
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
          <div className="pub-intro-actions">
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
          {data && data.labs.items.length === 0 ? (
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

        <section id="pub-steps" className="pub-section" data-reveal>
          <div className="pub-section-head">
            <h2>如何预约</h2>
            <span className="meta">四步完成</span>
          </div>
          <ol className="pub-steps">
            {STEPS.map((step, i) => (
              <li key={step.no} style={{ '--i': i } as CSSProperties}>
                <span className="mono pub-step-no">{step.no}</span>
                <h3>{step.title}</h3>
                <p>{step.text}</p>
              </li>
            ))}
          </ol>
        </section>

        <section className="pub-section" data-reveal>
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

        {/* ③ 开放课程：按新优先级落在最后 */}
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
          <span className="footer-dev">
            开发者 <strong>TyeNow</strong>
          </span>
        </div>
      </footer>
      <AiAssistant />
    </div>
  );
}

/**
 * 首屏大标题：按字符拆成带 --i 的 span，由 home-motion.css 做行遮罩内升起。
 * 屏幕阅读器读 h1 的 aria-label，避免逐字朗读；字符层不进可访问性树。
 */
function SplitTitle() {
  return (
    <h1 className="pub-title" data-split-title aria-label="大同科创 共享中心">
      {(['大同科创', '共享中心'] as const).map((line, lineIndex) => (
        <span className="pub-title-line" key={line} aria-hidden="true">
          {Array.from(line).map((char, i) => (
            <span
              className="pub-char"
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
          <img src={images[i]} alt={`${lab.name} 实拍 ${i + 1}`} loading="lazy" />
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
