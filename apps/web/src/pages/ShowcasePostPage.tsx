import { Button, Spin } from 'antd';
import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { AiAssistant } from '../components/AiAssistant';
import { SHOWCASE_GALLERIES } from '../data/gallery';
import { formatDate } from '../lib/format';
import { showcasesApi } from '../services/resources';
import type { Showcase, ShowcaseBlock } from '../types/api';

/** 成果详情页：博客形式，照片与文字混排，内容完全由后台编辑。 */
export function ShowcasePostPage() {
  const { id = '' } = useParams();
  const [item, setItem] = useState<Showcase | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    showcasesApi
      .get(id)
      .then(setItem)
      .catch((e) => setError(e instanceof Error ? e.message : '内容加载失败'))
      .finally(() => setLoading(false));
  }, [id]);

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
    <div className="pub">
      <header className="pub-header">
        <div className="pub-brand">
          <Link to="/" className="pub-brand-link">大同科创共享中心</Link>
          <span className="pub-brand-sub">成果 · 图文记录</span>
        </div>
        <nav className="pub-nav">
          <Link to="/">首页</Link>
          <a href="/login">登录</a>
        </nav>
      </header>

      <main className="blog-wrap">
        {loading ? (
          <div className="blog-loading"><Spin tip="正在加载…" /></div>
        ) : error || !item ? (
          <div className="blog-error">
            <h1>内容不存在</h1>
            <p>{error || '这篇文章可能已下架。'}</p>
            <Link to="/">返回首页</Link>
          </div>
        ) : (
          <article className="blog-post">
            <Link to="/" className="blog-back">← 返回首页</Link>
            <h1>{item.title}</h1>
            <div className="blog-meta">
              {formatDate(item.published_at || '')} · 成都市第二十中学校 · 大同科创共享中心
            </div>
            {cover ? <img className="blog-cover" src={cover} alt={item.title} /> : null}
            {item.body_html && item.body_html.trim() ? (
              /* 服务端已做白名单清洗，此处直接渲染富文本正文 */
              <div className="blog-rich" dangerouslySetInnerHTML={{ __html: item.body_html }} />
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
            <Link to="/">
              <Button className="touch">回到首页</Button>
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
          <span className="footer-dev">
            开发者 <strong>TyeNow</strong>
          </span>
        </div>
      </footer>
      <AiAssistant />
    </div>
  );
}
