#!/usr/bin/env node
/**
 * 独立体验站构建器（GitHub Pages 静态演示版）
 *
 * 输入：apps/web/dist（V2.9.7 真实前端构建产物）
 * 输出：.demo-site/（可直接推送到 gh-pages 分支）
 *
 * 与生产环境完全隔离：不引用 dt.ty2c.com，不请求真实后端，
 * 所有 /api/v1/* 由 demo-api.js 在浏览器内以演示数据应答。
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DIST = path.join(ROOT, 'apps/web/dist');
const OUT = path.join(ROOT, '.demo-site');
const REPO = 'Datong-Science-and-Innovation-Sharing-Center-reservation-platform';
const PREFIX = `/${REPO}`;

if (!fs.existsSync(path.join(DIST, 'index.html'))) {
  throw new Error('缺少 apps/web/dist/index.html，请先构建前端');
}

fs.rmSync(OUT, { recursive: true, force: true });
fs.mkdirSync(OUT, { recursive: true });

// 1. 复制静态资源（跳过 sitemap.xml：体验站不应声明生产域名）
for (const name of ['assets', 'brand', 'fonts', 'gallery']) {
  const src = path.join(DIST, name);
  if (fs.existsSync(src)) fs.cpSync(src, path.join(OUT, name), { recursive: true });
}
for (const name of ['manifest.webmanifest', 'offline.html', 'robots.txt']) {
  const src = path.join(DIST, name);
  if (fs.existsSync(src)) {
    let content = fs.readFileSync(src, 'utf8');
    if (name === 'manifest.webmanifest') {
      content = content.replaceAll('": "/', `": "${PREFIX}/`);
      content = content.replace('"name": "成都市第二十中学校 · 大同科创共享中心"', '"name": "大同科创共享中心（独立体验站）"');
    }
    if (name === 'robots.txt') content = `User-agent: *\nAllow: /\n# 独立体验站，不声明生产域名 sitemap\n`;
    fs.writeFileSync(path.join(OUT, name), content);
  }
}

// 2. 把构建产物里写死的根绝对路径改到 GitHub Pages 子路径下
for (const dir of ['assets']) {
  const walk = (d) => {
    for (const ent of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, ent.name);
      if (ent.isDirectory()) walk(p);
      else if (/\.(js|css)$/.test(ent.name)) {
        let s = fs.readFileSync(p, 'utf8');
        s = s.replaceAll('"/brand/', `"${PREFIX}/brand/`)
          .replaceAll('url(/brand/', `url(${PREFIX}/brand/`)
          .replaceAll('url(/fonts/', `url(${PREFIX}/fonts/`)
          .replaceAll('"/gallery/', `"${PREFIX}/gallery/`)
          .replaceAll("'/gallery/", `'${PREFIX}/gallery/`)
          .replaceAll('register("/sw.js",{scope:"/"})', 'register("sw.js",{scope:"./"})');
        fs.writeFileSync(p, s);
      }
    }
  };
  walk(path.join(OUT, dir));
}

// 3. demo-api.js：内置演示数据与 fetch 拦截
const DEMO_API = String.raw`(function () {
  'use strict';
  var REPO = ${JSON.stringify(REPO)};
  var PREFIX = '/' + REPO;

  // GitHub Pages 项目站 404.html 回跳：把 /<repo>/?/student/xxx 还原成真实路由
  try {
    var search = window.location.search;
    if (search.indexOf('?/') === 0) {
      var target = decodeURIComponent(search.slice(2));
      window.history.replaceState(null, '', PREFIX + '/' + target.replace(/^\/+/, ''));
    }
  } catch (e) {}

  var G = function (series, n) {
    return Array.from({ length: n }, function (_, i) {
      return PREFIX + '/gallery/' + series + '/' + String(i + 1).padStart(2, '0') + '.webp';
    });
  };
  var art = G('art-tech-festival', 17);
  var maker = G('maker-courses', 15);
  var awards = G('awards', 3);

  var LAB_IMAGES = [art[0], maker[0], maker[3], art[4], awards[0], maker[7], art[8], maker[10]];
  var labs = [
    { id: 'lab-101', name: '化学探究实验室 A', room_code: '101', capacity: 48, open_status: 'open', verification_status: 'verified', subject: '化学', stage: '高中', advisor_name: '李老师', images: [LAB_IMAGES[0]], hazards: ['chem', 'glass'], hazard_labels: ['化学试剂', '玻璃器皿'] },
    { id: 'lab-102', name: '化学创新实验室 B', room_code: '102', capacity: 40, open_status: 'open', verification_status: 'verified', subject: '化学', stage: '高中', advisor_name: '王老师', images: [LAB_IMAGES[4]], hazards: ['chem'], hazard_labels: ['化学试剂'] },
    { id: 'lab-103', name: '分析化学实验室', room_code: '103', capacity: 36, open_status: 'maintenance', verification_status: 'verified', subject: '化学', stage: '高中', advisor_name: '李老师', images: [LAB_IMAGES[1]], hazards: ['chem'], hazard_labels: ['化学试剂'] },
    { id: 'lab-201', name: '生物显微实验室', room_code: '201', capacity: 42, open_status: 'open', verification_status: 'verified', subject: '生物', stage: '高中', advisor_name: '陈老师', images: [LAB_IMAGES[2]], hazards: ['bio'], hazard_labels: ['生物样本'] },
    { id: 'lab-202', name: '分子与细胞实验室', room_code: '202', capacity: 40, open_status: 'open', verification_status: 'verified', subject: '生物', stage: '高中', advisor_name: '陈老师', images: [LAB_IMAGES[5]], hazards: ['bio'], hazard_labels: ['生物样本'] },
    { id: 'lab-301', name: '力学与光学实验室', room_code: '301', capacity: 48, open_status: 'open', verification_status: 'verified', subject: '物理', stage: '高中', advisor_name: '赵老师', images: [LAB_IMAGES[3]], hazards: ['laser'], hazard_labels: ['激光防护'] },
    { id: 'lab-302', name: '电磁学实验中心', room_code: '302', capacity: 44, open_status: 'open', verification_status: 'verified', subject: '物理', stage: '高中', advisor_name: '赵老师', images: [LAB_IMAGES[6]], hazards: ['electric'], hazard_labels: ['用电安全'] },
    { id: 'lab-401', name: '人工智能与机器人教室', room_code: '401', capacity: 45, open_status: 'open', verification_status: 'verified', subject: '信息技术', stage: '高中', advisor_name: '刘老师', images: [LAB_IMAGES[7]], hazards: [], hazard_labels: [] },
    { id: 'lab-402', name: '创客工坊 · 3D 打印区', room_code: '402', capacity: 36, open_status: 'open', verification_status: 'verified', subject: '通用技术', stage: '高中', advisor_name: '刘老师', images: [maker[12]], hazards: ['heat'], hazard_labels: ['高温设备'] },
    { id: 'lab-501', name: '数字艺术与装置空间', room_code: '501', capacity: 40, open_status: 'open', verification_status: 'verified', subject: '艺术', stage: '高中', advisor_name: '周老师', images: [art[5]], hazards: [], hazard_labels: [] },
    { id: 'lab-502', name: '科创路演与成果展厅', room_code: '502', capacity: 80, open_status: 'open', verification_status: 'verified', subject: '综合', stage: '高中', advisor_name: '周老师', images: [awards[1]], hazards: [], hazard_labels: [] }
  ].map(function (l) {
    return Object.assign({}, l, { campus: '茶店子校区', display_name: l.name + '（' + l.advisor_name + '）' });
  });

  var showcases = [
    { id: 'sc-1', title: '艺术科技节 · 创意作品展', summary: '学生创意作品集中亮相，机器人、机甲、生态造景与互动装置同场展示。', cover_storage_key: art[0], published_at: '2026-05-20' },
    { id: 'sc-2', title: '科创课程 · 课堂实录', summary: '从结构设计、电路调试到上机实践，记录同学们在科创课程里的动手过程。', cover_storage_key: maker[0], published_at: '2026-04-18' },
    { id: 'sc-3', title: '科技节 · 表彰与颁奖', summary: '同创 AI 工作坊聘书颁发，以及科技节一等奖、特等奖获奖学生表彰。', cover_storage_key: awards[0], published_at: '2026-05-22' },
    { id: 'sc-4', title: '机器人社团 · 机甲调试日记', summary: '从机械结构到控制算法，一组高中生用六周完成首台自主循迹机甲。', cover_storage_key: maker[5], published_at: '2026-03-29' },
    { id: 'sc-5', title: '生态造景 · 校园生物多样性观察', summary: '生物组同学结合显微观察与生态缸设计，记录校园季节变迁。', cover_storage_key: art[9], published_at: '2026-04-06' },
    { id: 'sc-6', title: '开源硬件 · 智能照明原型', summary: '基于传感器与低功耗控制，为走廊照明设计可验证的节能方案。', cover_storage_key: maker[10], published_at: '2026-05-08' }
  ];

  var courses = [
    { id: 'course-1', title: '开源硬件入门：从电路到原型', summary: '认识常见传感器与单片机，完成一件可交互的小作品。', starts_at: '2026-12-30T14:00:00+08:00', ends_at: '2026-12-30T16:00:00+08:00', signup_deadline: '2026-12-29T18:00:00+08:00', room: '402', lab_name: '创客工坊 · 3D 打印区', remaining: 12, capacity: 36 },
    { id: 'course-2', title: 'AI 视觉工作坊：让机器看懂世界', summary: '使用公开数据集训练图像分类模型，并在机器人教室实测。', starts_at: '2027-01-06T14:00:00+08:00', ends_at: '2027-01-06T16:30:00+08:00', signup_deadline: '2027-01-05T18:00:00+08:00', room: '401', lab_name: '人工智能与机器人教室', remaining: 8, capacity: 40 },
    { id: 'course-3', title: '化学实验安全与规范操作', summary: '实验前必修课：防护用品、试剂取用与应急处置演练。', starts_at: '2027-01-13T15:00:00+08:00', ends_at: '2027-01-13T16:30:00+08:00', signup_deadline: '2027-01-12T18:00:00+08:00', room: '101', lab_name: '化学探究实验室 A', remaining: 20, capacity: 48 }
  ];

  var overview = {
    center: {
      name: '大同科创共享中心',
      school: '成都市第二十中学校（茶店子高中部）',
      department: '高中教育技术保障中心',
      description: '面向本校高中学生开放实验室预约、开放实验课程与成果分享，让每一次动手都有据可循、有迹可查。'
    },
    labs: { total: labs.length, open_total: labs.filter(function (l) { return l.open_status === 'open'; }).length, items: labs },
    courses_upcoming: courses,
    showcases: showcases,
    activity_total: 1286
  };

  var DEMO_USER = { id: 'demo-admin', principal: 'DEMO-001', name: '体验访客', role: 'admin', must_change_password: false, status: 'active' };
  var TOKEN = 'demo-only-token-not-for-production';

  // V2.9.7 演示节次：与教师新建预约页的节次按钮一一对应
  var PERIODS = [
    { id: 'p1', name: '第 1 节', sort_no: 1, starts_local: '08:00', ends_local: '08:45' },
    { id: 'p2', name: '第 2 节', sort_no: 2, starts_local: '08:55', ends_local: '09:40' },
    { id: 'p3', name: '第 3 节', sort_no: 3, starts_local: '10:00', ends_local: '10:45' },
    { id: 'p4', name: '第 4 节', sort_no: 4, starts_local: '10:55', ends_local: '11:40' },
    { id: 'p5', name: '第 5 节', sort_no: 5, starts_local: '14:00', ends_local: '14:45' },
    { id: 'p6', name: '第 6 节', sort_no: 6, starts_local: '14:55', ends_local: '15:40' },
    { id: 'p7', name: '第 7 节', sort_no: 7, starts_local: '16:00', ends_local: '16:45' },
    { id: 'p8', name: '第 8 节', sort_no: 8, starts_local: '16:55', ends_local: '17:40' }
  ];
  // 仅占用少量时段，保证「荐」角标与候补入口都能在体验站看到
  var DEMO_RESERVATIONS = [
    { id: 'demo-res-1', lab_id: 'lab-101', user_id: 'demo-teacher', user_name: '李老师', date: '2026-12-30', period_ids: ['p1', 'p2'], status: 'approved', source: 'teacher', starts_at: '2026-12-30T08:00:00+08:00', ends_at: '2026-12-30T09:40:00+08:00' },
    { id: 'demo-res-2', lab_id: 'lab-401', user_id: 'demo-teacher', user_name: '刘老师', date: '2026-12-30', period_ids: ['p3'], status: 'approved', source: 'teacher', starts_at: '2026-12-30T10:00:00+08:00', ends_at: '2026-12-30T10:45:00+08:00' }
  ];
  var DEMO_WAITLIST = [];

  function page(items, url) {
    var p = 1, limit = 20;
    try {
      var u = new URL(url, location.origin);
      p = Number(u.searchParams.get('page') || 1);
      limit = Number(u.searchParams.get('limit') || 20);
    } catch (e) {}
    var total = items.length;
    return { items: items.slice((p - 1) * limit, p * limit), total: total, page: p, limit: limit, hasMore: p * limit < total };
  }

  function handle(path, method, init, rawUrl) {
    var clean = path.split('?')[0].replace(/\/+$/, '') || '/';
    var body = null;
    try { body = init && init.body ? JSON.parse(init.body) : null; } catch (e) {}

    if (method === 'GET' && clean === '/auth/csrf') return { data: { csrf_token: 'demo-csrf-token' } };
    if (method === 'POST' && clean === '/auth/login') {
      document.cookie = 'csrftoken=demo-csrf-token; path=/; SameSite=Lax';
      var role = (body && body.role) || 'admin';
      var u = Object.assign({}, DEMO_USER, { role: role === 'student' ? 'student' : role === 'teacher' ? 'teacher' : 'admin' });
      return { data: { access_token: TOKEN, token: TOKEN, user: u, must_change_password: false } };
    }
    if (method === 'GET' && clean === '/auth/me') return { data: DEMO_USER };
    if (method === 'GET' && clean === '/auth/registration/status') {
      return { data: { status: 'approved', message: '已通过', name: (body && body.name) || '体验访客', role: 'student', class_name: '高二（1）班', submitted_at: '2026-11-01', reviewed_at: '2026-11-02' } };
    }
    if (method === 'GET' && clean === '/public/overview') return { data: overview };
    if (method === 'GET' && clean === '/labs/hazard-presets') return { data: [] };
    if (method === 'GET' && clean === '/labs') return { data: page(labs, rawUrl) };
    if (method === 'GET' && clean.indexOf('/labs/') === 0) return { data: labs.find(function (l) { return l.id === clean.split('/')[2]; }) || labs[0] };
    if (method === 'GET' && clean === '/courses') return { data: page(courses, rawUrl) };
    if (method === 'GET' && clean.indexOf('/courses/') === 0) return { data: courses.find(function (c) { return c.id === clean.split('/')[2]; }) || courses[0] };
    if (method === 'GET' && clean.indexOf('/showcases/') === 0) {
      var sc = showcases.find(function (s) { return s.id === clean.split('/')[2]; }) || showcases[0];
      var gallery = { '艺术科技节 · 创意作品展': art, '科创课程 · 课堂实录': maker, '科技节 · 表彰与颁奖': awards }[sc.title] || [sc.cover_storage_key];
      return { data: Object.assign({}, sc, { images: gallery }) };
    }
    if (method === 'GET' && clean === '/showcases') return { data: page(showcases, rawUrl) };
    // V2.9.7 智能时段推荐：冷门节次优先，标记「荐」角标
    if (method === 'GET' && clean === '/v2-ext/suite/recommend-slots') {
      var slots = PERIODS.map(function (p, i) {
        return Object.assign({}, p, { period_id: p.id, bookings: i < 3 ? 0 : 1, recommended: i < 3, reason: i < 3 ? '近期预约较少，更容易申请成功' : '' });
      });
      return { data: { lab_id: (body && body.lab_id) || 'lab-101', days: 30, slots: slots } };
    }
    // V2.9.7 全局搜索（业务数据演示；功能入口由前端本地索引提供）
    if (method === 'GET' && clean === '/v2-ext/search') return { data: { items: [], total: 0 } };
    // V2.9.7 候补排队：状态仅 waiting/promoted/cancelled，无签到字段
    if (method === 'GET' && clean === '/reservations/waitlist') return { data: page(DEMO_WAITLIST, rawUrl) };
    if (method === 'POST' && clean === '/reservations/waitlist') {
      var wl = Object.assign({ id: 'demo-wl-' + Date.now(), status: 'waiting', created_at: new Date().toISOString() }, body || {});
      DEMO_WAITLIST.push(wl);
      return { data: wl };
    }
    if (method === 'POST' && clean.indexOf('/reservations/waitlist/') === 0) {
      var wid = clean.split('/')[3];
      DEMO_WAITLIST = DEMO_WAITLIST.filter(function (x) { return x.id !== wid; });
      return { data: { id: wid, status: 'cancelled' } };
    }
    // 节次列表：教师新建预约页期待直接数组
    if (method === 'GET' && clean === '/periods') return { data: PERIODS };
    // 预约列表：用于时段占用与「荐」角标免遮挡判断
    if (method === 'GET' && clean === '/reservations') return { data: page(DEMO_RESERVATIONS, rawUrl) };

    if (method === 'GET' && (clean === '/holidays' || clean === '/equipment' || clean === '/equipment/options' || clean === '/rosters' || clean === '/journal' || clean === '/growth' || clean === '/projects' || clean === '/feedback' || clean === '/notifications/unread-count')) {
      if (clean === '/notifications/unread-count') return { data: { unread: 0 } };
      return { data: page([], rawUrl) };
    }
    if (method === 'GET') return { data: Array.isArray([]) ? [] : {} };
    return { data: { id: 'demo-' + Date.now(), status: 'approved', ok: true } };
  }

  var originalFetch = window.fetch.bind(window);
  window.fetch = function (input, init) {
    var url = typeof input === 'string' ? input : (input && input.url) || '';
    var m = url.match(/\/api\/v1(\/[^?#]*)/);
    if (m) {
      var method = ((init && init.method) || (input && input.method) || 'GET').toUpperCase();
      var result;
      try { result = handle(m[1], method, init, url); }
      catch (e) { result = { data: {} }; }
      return Promise.resolve(new Response(JSON.stringify({ code: 0, data: result.data, message: 'ok' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json; charset=utf-8' }
      }));
    }
    // 兜底：把页面内偶发的根绝对路径资源请求改到体验站前缀
    if (url.charAt(0) === '/' && url.indexOf('//') !== 0 && /^\/(brand|fonts|gallery|assets)\//.test(url)) {
      return originalFetch(PREFIX + url, init);
    }
    return originalFetch.apply(window, arguments);
  };
  window.__DEMO_SITE__ = { repo: REPO, version: 'V2.9.7', mode: 'static-demo' };
})();
`;

fs.writeFileSync(path.join(OUT, 'demo-api.js'), DEMO_API);

// 4. 与生产 PWA 解耦的空 Service Worker
fs.writeFileSync(
  path.join(OUT, 'sw.js'),
  '/* 独立体验站：禁用离线缓存，避免影响 GitHub Pages 更新 */\nself.addEventListener("install", function () { self.skipWaiting(); });\nself.addEventListener("activate", function () { self.clients.claim(); });\n',
);

// 5. 处理 index.html
let index = fs.readFileSync(path.join(DIST, 'index.html'), 'utf8');
index = index
  .replace('<meta charset="UTF-8" />', `<meta charset="UTF-8" />\n    <base href="${PREFIX}/" />`)
  .replace('href="/manifest.webmanifest"', 'href="manifest.webmanifest"')
  .replace(/href="\/brand\//g, 'href="brand/')
  .replace(/src="\/assets\//g, 'src="assets/')
  .replace(/href="\/assets\//g, 'href="assets/')
  .replace('  </head>', `    <script src="demo-api.js"></script>\n    <style>html,body{background:#0b0f14}.demo-badge{position:fixed;left:14px;bottom:14px;z-index:9999;padding:7px 12px;border-radius:999px;background:rgba(11,15,20,.82);border:1px solid rgba(143,179,201,.35);color:#e6e9ee;font:500 11px/1.4 system-ui,sans-serif;letter-spacing:.04em;backdrop-filter:blur(8px);pointer-events:none}.demo-badge b{color:#8fb3c9;font-weight:600}</style>\n  </head>`)
  .replace('<div id="root"></div>', '<div id="root"></div>\n    <div class="demo-badge" aria-label="演示站点标识"><b>DEMO</b> · V2.9.7 演示数据</div>');

fs.writeFileSync(path.join(OUT, 'index.html'), index);

// 6. 404.html：SPA 深链回跳（GitHub Pages 无 rewrite）
const fallback = `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><title>跳转中…</title><script>
(function(){var prefix=${JSON.stringify(PREFIX)};var rest=location.pathname.slice(prefix.length);
location.replace(prefix+'/?/'+encodeURIComponent(rest+location.search+location.hash));})();
</script></head><body><p>正在打开体验站…</p></body></html>`;
fs.writeFileSync(path.join(OUT, '404.html'), fallback);

fs.writeFileSync(
  path.join(OUT, 'DEMO_README.md'),
  `# 大同科创共享中心预约平台 · 独立体验站

- 地址：https://tyenow.github.io/${REPO}/
- 版本：V2.9.7
- 说明：本体验站由真实前端构建产物 \`apps/web/dist\` 生成，所有 \`/api/v1/*\` 请求由 \`demo-api.js\` 在浏览器内以演示数据应答，**不连接生产数据库、不使用 dt.ty2c.com**。
- 登录：任意账号密码均可进入演示控制台（默认体验访客为实验员角色，可浏览各角色界面；写入操作只改变前端状态，不会持久化到服务器）。
- V2.9.7 新增功能演示：预约候补排队、智能时段推荐（「荐」角标）、成长档案导出入口、全局搜索（功能直达）、OpenAPI 文档说明；演示数据均为浏览器内模拟，与生产库无关。
- 重新生成：在本地源码根目录执行 \`node scripts/build-demo-site.mjs\`，再把 \`.demo-site/\` 内容推送到 \`gh-pages\` 分支。
`,
);

const count = (d) => fs.readdirSync(d, { withFileTypes: true }).reduce((n, e) => {
  const p = path.join(d, e.name);
  return n + (e.isDirectory() ? count(p) : 1);
}, 0);
console.log(`体验站生成完成：${OUT}，共 ${count(OUT)} 个文件`);
