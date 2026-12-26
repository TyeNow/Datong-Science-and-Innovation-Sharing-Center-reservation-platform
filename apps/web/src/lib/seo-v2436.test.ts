/**
 * V2.4.36 · Bing 站点验证与站点地图（前端侧契约）
 *
 * 背景：改走 HTML meta 标签验证，绕开没有 DNS 控制台凭据的 CNAME 死路。
 * 但 /robots.txt 与 /sitemap.xml 此前都是 SPA fallback 返回的 index.html
 * （HTTP 200、Content-Type: text/html），搜索引擎抓过去会直接解析失败。
 *
 * 这组断言锁住四件事：
 *  1. 验证 meta 出现在 index.html 的 <head> 且 token 精确；
 *  2. robots.txt 指向绝对 sitemap URL，并屏蔽后台与带 token 的私密分享页；
 *  3. sitemap 是合法 urlset，只列匿名公开页，绝不含 token / 后台路径；
 *  4. nginx 用精确 location 兜住两个文件，不再被 try_files 回退成 HTML。
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const read = (rel: string) => readFileSync(fileURLToPath(new URL(rel, import.meta.url)), 'utf8');

const html = read('../../index.html');
const robots = read('../../public/robots.txt');
const sitemap = read('../../public/sitemap.xml');
const nginx = read('../../nginx.cloud.conf');
const generator = read('../../scripts/gen-sitemap.mjs');

const BASE = 'https://dt.ty2c.com';
const TOKEN = '2EA8716C4863A54DFF26F2832F4B7C18';

describe('Bing 站点所有权验证', () => {
  it('index.html 的 head 里有 msvalidate.01，token 与 Bing 后台给出的完全一致', () => {
    const head = html.slice(0, html.indexOf('</head>'));
    expect(head).toContain('<meta name="msvalidate.01"');
    expect(head).toContain(`content="${TOKEN}"`);
    expect(html.indexOf('msvalidate.01')).toBeLessThan(html.indexOf('</head>'));
  });

  it('验证标签只出现一次，避免重复声明让校验器困惑', () => {
    expect((html.match(/msvalidate\.01/g) ?? []).length).toBe(1);
  });
});

describe('robots.txt', () => {
  it('Sitemap 用绝对 URL 指向生产站点地图', () => {
    expect(robots).toContain(`Sitemap: ${BASE}/sitemap.xml`);
    expect(robots).toContain('User-agent: *');
    expect(robots).toContain('Allow: /');
  });

  it('后台、Kiosk 与改密路径明确不收录', () => {
    for (const p of ['/api/', '/admin/', '/teacher/', '/student/', '/kiosk', '/change-password']) {
      expect(robots).toContain(`Disallow: ${p}`);
    }
  });

  it('带 token 的分享页与实验室二维码落地页不收录（前者私密、后者含当日预约）', () => {
    for (const p of ['/v2/report/', '/v2/digest/', '/v2/consent/', '/public/lab/']) {
      expect(robots).toContain(`Disallow: ${p}`);
    }
  });
});

describe('sitemap.xml', () => {
  it('是 sitemaps.org 0.9 的合法 urlset，且带 XML 声明', () => {
    expect(sitemap).toMatch(/^<\?xml version="1\.0" encoding="UTF-8"\?>/);
    expect(sitemap).toContain('<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">');
    expect(sitemap.trimEnd().endsWith('</urlset>')).toBe(true);
  });

  it('每个 <loc> 都是生产域名的绝对地址，且四项字段齐全', () => {
    const locs = [...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);
    expect(locs.length).toBeGreaterThanOrEqual(3);
    for (const loc of locs) expect(loc.startsWith(`${BASE}/`)).toBe(true);
    expect(locs).toContain(`${BASE}/`);
    expect(locs).toContain(`${BASE}/login`);
    expect(locs).toContain(`${BASE}/register`);
    for (const tag of ['<lastmod>', '<changefreq>', '<priority>']) expect(sitemap).toContain(tag);
  });

  it('不含任何后台 / token 私密路径', () => {
    const locs = [...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);
    for (const loc of locs) {
      expect(loc).not.toMatch(/\/(admin|teacher|student|kiosk|api)\//);
      expect(loc).not.toMatch(/\/v2\/(report|digest|consent)\//);
      expect(loc).not.toContain('/public/lab/');
    }
  });
});

describe('生成与部署链路', () => {
  it('sitemap 由公开 overview 接口生成，发布新成果后可复跑', () => {
    expect(generator).toContain('/api/v1/public/overview');
    expect(generator).toContain("writeFileSync(OUT, xml, 'utf8')");
    expect(generator).toContain('sitemap 含禁止收录的路径');
  });

  it('nginx 用精确 location 返回真实文件，不再被 SPA 回退成 text/html', () => {
    expect(nginx).toContain('location = /sitemap.xml');
    expect(nginx).toContain('location = /robots.txt');
    expect(nginx).toContain('default_type application/xml');
    expect(nginx).toContain('default_type text/plain');
  });

  it('SEO 文件一律 no-store，避免 CDN 把 sitemap 缓存 30 天导致更新读不到', () => {
    const block = nginx.slice(nginx.indexOf('location = /robots.txt'), nginx.indexOf('location / {'));
    expect(block).toContain('no-cache, no-store, must-revalidate');
    expect(block).not.toContain('max-age=');
    expect((block.match(/no-store/g) ?? []).length).toBe(2);
  });
});
