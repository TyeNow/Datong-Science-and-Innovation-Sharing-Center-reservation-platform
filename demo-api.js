(function () {
  'use strict';
  var REPO = "Datong-Science-and-Innovation-Sharing-Center-reservation-platform";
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
