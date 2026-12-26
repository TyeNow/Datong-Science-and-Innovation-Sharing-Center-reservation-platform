/**
 * 生成 public/sitemap.xml —— 站点地图（V2.4.36）
 *
 * 用法：
 *   node scripts/gen-sitemap.mjs
 *   KC_BASE=https://dt.ty2c.com node scripts/gen-sitemap.mjs
 *   node scripts/gen-sitemap.mjs --base https://dt.ty2c.com --out ./public/sitemap.xml
 *
 * 数据来源只有匿名公开接口 /api/v1/public/overview，不需要数据库凭据。
 * 该接口只返回 status=published + visibility=internet_public + 未成年人授权已核验的成果，
 * 所以 sitemap 永远不会把待审 / 校内 / 未授权内容暴露给搜索引擎。
 *
 * 刻意不列入 sitemap 的路径（见 robots.txt）：
 *   - /admin /teacher /student /kiosk          需要登录，抓了也没内容
 *   - /v2/report|digest|consent/:token          带 token 的私密分享页，绝对不能进索引
 *   - /public/lab/:labId                        门口二维码落地页，含当日预约信息且逐日变化
 *   - /change-password /offline.html            无收录价值
 * 首页 /#pub-labs 已包含实验室名称、照片、容量与安全标签，无需单列二维码页。
 *
 * 发布新成果后重跑本脚本并重新构建 web 镜像即可；构建期不依赖网络。
 */
import { writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const DEFAULT_OUT = resolve(HERE, '..', 'public', 'sitemap.xml');

function arg(name, fallback) {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 && process.argv[i + 1] ? process.argv[i + 1] : fallback;
}

const BASE = (arg('base', process.env.KC_BASE || 'https://dt.ty2c.com')).replace(/\/+$/, '');
const OUT = resolve(arg('out', DEFAULT_OUT));
const TODAY = new Date().toISOString().slice(0, 10);

const esc = (s) =>
  String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&apos;');

const dayOf = (v) => {
  const d = v ? new Date(v) : null;
  return d && !Number.isNaN(d.valueOf()) ? d.toISOString().slice(0, 10) : TODAY;
};

async function publicOverview() {
  const url = `${BASE}/api/v1/public/overview`;
  const res = await fetch(url, {
    headers: { Accept: 'application/json' },
    signal: AbortSignal.timeout(15000),
  });
  if (!res.ok) throw new Error(`公开接口 ${url} 返回 HTTP ${res.status}`);
  const json = await res.json();
  // 响应拦截器包成 { code, data, message }；也兼容直接返回 data 的情形
  const data = json && typeof json === 'object' && 'data' in json ? json.data : json;
  if (!data || typeof data !== 'object') throw new Error('公开接口响应缺少 data');
  return data;
}

function buildEntries(overview) {
  const entries = [
    { loc: `${BASE}/`, lastmod: TODAY, changefreq: 'weekly', priority: '1.0' },
    { loc: `${BASE}/login`, lastmod: TODAY, changefreq: 'monthly', priority: '0.6' },
    { loc: `${BASE}/register`, lastmod: TODAY, changefreq: 'monthly', priority: '0.6' },
  ];
  const showcases = Array.isArray(overview.showcases) ? overview.showcases : [];
  for (const item of showcases) {
    if (!item?.id) continue;
    entries.push({
      loc: `${BASE}/showcase/${encodeURIComponent(item.id)}`,
      lastmod: dayOf(item.published_at || item.publishedAt),
      changefreq: 'monthly',
      priority: '0.8',
    });
  }
  return entries;
}

function renderXml(entries) {
  const body = entries.map((e) => `  <url>
    <loc>${esc(e.loc)}</loc>
    <lastmod>${e.lastmod}</lastmod>
    <changefreq>${e.changefreq}</changefreq>
    <priority>${e.priority}</priority>
  </url>`).join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>
<!-- 生成：scripts/gen-sitemap.mjs | 日期：${TODAY} | 来源：${esc(BASE)}/api/v1/public/overview -->
<!-- 只列匿名公开且已发布的页面；私密 token 页与后台路径见 robots.txt -->
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${body}
</urlset>
`;
}

async function main() {
  const overview = await publicOverview();
  const entries = buildEntries(overview);
  const xml = renderXml(entries);
  // 自检：写盘前先确认没有把私密路径塞进去
  const forbidden = /\/(admin|teacher|student|kiosk|api)\/|\/v2\/(report|digest|consent)\//;
  for (const e of entries) {
    if (forbidden.test(new URL(e.loc).pathname)) {
      throw new Error(`sitemap 含禁止收录的路径：${e.loc}`);
    }
  }
  writeFileSync(OUT, xml, 'utf8');
  console.log(`SITEMAP_OK out=${OUT}`);
  console.log(`  基址=${BASE}  URL 数=${entries.length}  已发布成果=${entries.length - 3}`);
  for (const e of entries) console.log(`  ${e.priority}  ${e.loc}`);
}

main().catch((err) => {
  console.error(`SITEMAP_FAIL ${err instanceof Error ? err.message : String(err)}`);
  process.exit(1);
});
