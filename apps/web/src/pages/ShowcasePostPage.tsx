import { Button, Spin } from 'antd';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { AiAssistant } from '../components/AiAssistant';
import { DeveloperCredit } from '../components/DeveloperCredit';
import { HomeThemeToggle, type HomeTheme } from '../components/HomeThemeToggle';
import { RichTextView } from '../components/RichTextView';
import { SHOWCASE_GALLERIES } from '../data/gallery';
import { formatDate } from '../lib/format';
import { showcaseDetailBackPath, showcaseNotFoundText } from '../lib/showcase-scope';
import { showcasesApi } from '../services/resources';
import { getUser, homePath } from '../stores/session';
import type { Showcase, ShowcaseBlock } from '../types/api';

/**
 * 成果详情页：博客形式，照片与文字混排，内容完全由后台编辑。
 *
 * V2.5.5：与首页共用「蓝晒档案」主题。根节点同样挂 .pub + 主题类，
 * localStorage 用同一个 key，所以从首页切到亮色、点进文章仍是亮色；
 * 顶栏补齐按钮与主题拨杆，正文 / 富文本 / 页脚的硬编码浅色全部收回 token。
 */
export function ShowcasePostPage() {
  const { id = '' } = useParams();
  const nav = useNavigate();
  const user = getUser();
  const rootRef = useRef<HTMLDivElement>(null);
  const [item, setItem] = useState<Showcase | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  // 登录后按角色可见范围读详情（学生本人 / 教师本班学生 / 管理员全部），
  // 未登录按公开详情（与其他匿名访客一致）。
  const role = user?.role ?? '';
  const backPath = showcaseDetailBackPath(role);
  const notFoundText = showcaseNotFoundText(role);

  // 与 PublicHomePage 同一套主题写入方式：只动 .pub 根节点，不污染后台 / 登录页。
  // HomeThemeToggle 首次挂载会回调一次已存偏好，刷新后主题自动保持。
  const applyTheme = useCallback((theme: HomeTheme) => {
    const root = rootRef.current;
    if (!root) return;
    root.dataset.theme = theme;
    root.classList.toggle('is-light', theme === 'light');
  }, []);

  // 档案头 / 刻度尺等装饰层的入场门控：文章页不跑 useHomeMotion，
  // 这里单独放行，避免装饰永远停在 opacity:0。直接操作 DOM，不引入状态重渲染。
  useEffect(() => {
    const t = window.setTimeout(() => rootRef.current?.classList.add('is-intro-ready'), 60);
    return () => window.clearTimeout(t);
  }, []);

  useEffect(() => {
    setLoading(true);
    setError('');
    // 登录态走按角色可见范围的接口；未登录走公开详情。
    const req = role ? showcasesApi.forMe(id) : showcasesApi.get(id);
    req
      .then(setItem)
      .catch(() => setError(notFoundText))
      .finally(() => setLoading(false));
  }, [id, role, notFoundText]);

  const gallery = item ? SHOWCASE_GALLERIES[item.title] : undefined;
  const cover = item?.cover_storage_key || gallery?.cover;
  const paragraphs = (item?.content || '').split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean);

  /** 后台没配图文块时，回退到活动图库：照片 + 说明文字，保证老文章仍是博客形态。 */
  const blocks: ShowcaseBlock[] =
    item?.blocks && item.blocks.length > 0
      ? item.blocks
      : [
          ...(item?.summary ? [{ type: 'paragraph' as const, text: item.summary }] : []),
          ...(gallery
            ? gallery.images.flatMap((src, i) => [
                { type: 'image' as const, src, caption: `${item?.title} · 现场照片 ${i + 1}` },
                ...(i === 0
                  ? [{ type: 'paragraph' as const, text: gallery.summary }]
                  : []),
              ])
            : []),
        ];

  return (
    <div className="pub pub--article" ref={rootRef}>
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
            <span className="pub-brand-name">大同科创共享中心</span>
          </div>
          <nav className="pub-nav" aria-label="文章页导航">
            <Link className="pub-nav-link" to="/">首页</Link>
            <a className="pub-nav-link" href="/#pub-showcases">成果</a>
          </nav>
          <div className="pub-actions">
            <Button className="touch pub-btn-back" onClick={() => nav('/')}>返回首页</Button>
            {user ? (
              <Button type="primary" className="touch" onClick={() => nav(homePath(user.role, false))}>
                进入工作台
              </Button>
            ) : (
              <Button type="primary" className="touch" onClick={() => nav('/login')}>
                一键登录
              </Button>
            )}
          </div>
        </div>
      </header>

      <main className="blog-wrap">
        {loading ? (
          <div className="blog-loading"><Spin tip="正在加载…" /></div>
        ) : error || !item ? (
          <div className="blog-error">
            <h1>内容不存在</h1>
            <p>{error || '这篇文章可能已下架。'}</p>
            <Link to={backPath}>返回成果列表</Link>
          </div>
        ) : (
          <article className="blog-post">
            <Link to={backPath} className="blog-back">← 返回成果列表</Link>
            <h1>{item.title}</h1>
            <div className="blog-meta">
              {formatDate(item.published_at || '')} · 成都市第二十中学校 · 大同科创共享中心
            </div>
            {cover ? <img className="blog-cover" src={cover} alt={item.title} /> : null}
            {item.body_html && item.body_html.trim() ? (
              /* 服务端已清洗；这里再过一道前端白名单，避免历史/旁路数据直达 DOM */
              <RichTextView className="blog-rich" html={item.body_html} />
            ) : (
              <>
                {paragraphs.map((p, i) => (
                  <p key={`p${i}`} className="blog-p">{p}</p>
                ))}
                <div className="blog-blocks">
                  {blocks.map((b, i) => {
                    if (b.type === 'image') {
                      return (
                        <figure key={i} className="blog-figure">
                          <img src={b.src} alt={b.caption || `${item.title} 配图 ${i + 1}`} loading="lazy" />
                          {b.caption ? <figcaption>{b.caption}</figcaption> : null}
                        </figure>
                      );
                    }
                    if (b.type === 'heading') return <h2 key={i}>{b.text}</h2>;
                    return <p key={i} className="blog-p">{b.text}</p>;
                  })}
                </div>
              </>
            )}
            <div className="blog-end">— 完 —</div>
            <Link to={backPath}>
              <Button className="touch">返回成果列表</Button>
            </Link>
          </article>
        )}
      </main>
      <footer className="pub-footer pub-footer--compact">
        <div className="pub-footer-inner">
          <p>成都市第二十中学校 · 四川省成都市金牛区育英路6号 · 蜀ICP备15006431号-2</p>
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
