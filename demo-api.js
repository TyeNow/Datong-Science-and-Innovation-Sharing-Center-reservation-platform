(function () {
  'use strict';
  var REPO = "Datong-Science-and-Innovation-Sharing-Center-reservation-platform";
  var PREFIX = '/' + REPO;
  var VERSION = "V2.9.10";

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

  // 原有成果已全部清空：不再预置艺术科技节、科创课程、科技节颁奖等旧成果。
  // 访客在体验过程中自行创建的成果仅 push 到此内存数组，刷新页面后恢复为空。
  var showcases = [];

  var courses = [
    { id: 'course-1', title: '开源硬件入门：从电路到原型', description: '认识常见传感器与单片机，完成一件可交互的小作品。', summary: '认识常见传感器与单片机，完成一件可交互的小作品。', lab_id: 'lab-402', course_date: '2026-12-30', period_ids: ['p5', 'p6'], period_names: ['第 5 节', '第 6 节'], starts_at: '2026-12-30T14:00:00+08:00', ends_at: '2026-12-30T16:00:00+08:00', signup_open_at: '2026-12-24T08:00:00+08:00', signup_close_at: '2026-12-29T18:00:00+08:00', signup_deadline: '2026-12-29T18:00:00+08:00', room: '402', lab_name: '创客工坊 · 3D 打印区', enrolled_count: 24, remaining: 12, capacity: 36, status: 'published' },
    { id: 'course-2', title: 'AI 视觉工作坊：让机器看懂世界', description: '使用公开数据集训练图像分类模型，并在机器人教室实测。', summary: '使用公开数据集训练图像分类模型，并在机器人教室实测。', lab_id: 'lab-401', course_date: '2027-01-06', period_ids: ['p3', 'p4'], period_names: ['第 3 节', '第 4 节'], starts_at: '2027-01-06T14:00:00+08:00', ends_at: '2027-01-06T16:30:00+08:00', signup_open_at: '2026-12-28T08:00:00+08:00', signup_close_at: '2027-01-05T18:00:00+08:00', signup_deadline: '2027-01-05T18:00:00+08:00', room: '401', lab_name: '人工智能与机器人教室', enrolled_count: 32, remaining: 8, capacity: 40, status: 'published' },
    { id: 'course-3', title: '化学实验安全与规范操作', description: '实验前必修课：防护用品、试剂取用与应急处置演练。', summary: '实验前必修课：防护用品、试剂取用与应急处置演练。', lab_id: 'lab-101', course_date: '2027-01-13', period_ids: ['p5'], period_names: ['第 5 节'], starts_at: '2027-01-13T15:00:00+08:00', ends_at: '2027-01-13T16:30:00+08:00', signup_open_at: '2027-01-06T08:00:00+08:00', signup_close_at: '2027-01-12T18:00:00+08:00', signup_deadline: '2027-01-12T18:00:00+08:00', room: '101', lab_name: '化学探究实验室 A', enrolled_count: 28, remaining: 20, capacity: 48, status: 'published' }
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

  var DEMO_PASSWORD = 'Demo@2026';
  var DEMO_ACCOUNTS = [
    { key: 'admin', label: '管理员 / 实验员', principal: 'demo_admin', password: DEMO_PASSWORD, token: 'demo-only-token-admin', user: { id: 'd0000001-0000-4000-8000-000000000101', principal: 'demo_admin', name: '体验管理员·陈可', role: 'admin', must_change_password: false, status: 'active', approval_status: 'approved', class_name: null } },
    { key: 'teacher', label: '指导教师', principal: 'demo_teacher', password: DEMO_PASSWORD, token: 'demo-only-token-teacher', user: { id: 'd0000001-0000-4000-8000-000000000102', principal: 'demo_teacher', name: '体验教师·周岚', role: 'teacher', must_change_password: false, status: 'active', approval_status: 'approved', class_name: '高二体验班' } },
    { key: 'student', label: '学生', principal: 'demo_student', password: DEMO_PASSWORD, token: 'demo-only-token-student', user: { id: 'd0000001-0000-4000-8000-000000000103', principal: 'demo_student', name: '体验学生·林知远', role: 'student', must_change_password: false, status: 'active', approval_status: 'approved', class_name: '高二体验班' } }
  ];
  window.__DEMO_ACCOUNTS__ = DEMO_ACCOUNTS.map(function (a) {
    return { role: a.user.role, label: a.label, principal: a.principal, password: a.password, name: a.user.name };
  });

  function currentAccountFromInit(init) {
    var token = '';
    try {
      var h = init && init.headers;
      if (h && typeof h.get === 'function') token = (h.get('Authorization') || '').replace(/^Bearer\s+/i, '');
    } catch (e) {}
    if (!token) {
      try { token = localStorage.getItem('kc.demo.token') || ''; } catch (e2) {}
    }
    return DEMO_ACCOUNTS.find(function (a) { return a.token === token; }) || null;
  }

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
  var DEMO_RESERVATIONS = [
    { id: 'demo-res-1', lab_id: 'lab-101', user_id: 'd0000001-0000-4000-8000-000000000102', user_name: '体验教师·周岚', date: '2026-12-30', period_ids: ['p1', 'p2'], status: 'approved', source: 'teacher', starts_at: '2026-12-30T08:00:00+08:00', ends_at: '2026-12-30T09:40:00+08:00' },
    { id: 'demo-res-2', lab_id: 'lab-401', user_id: 'd0000001-0000-4000-8000-000000000102', user_name: '体验教师·周岚', date: '2026-12-30', period_ids: ['p3'], status: 'approved', source: 'teacher', starts_at: '2026-12-30T10:00:00+08:00', ends_at: '2026-12-30T10:45:00+08:00' }
  ];
  var DEMO_WAITLIST = [];
  var demoClasses = [{ id: 'd0000001-0000-4000-8000-000000000001', name: '高二体验班', grade: '高二', school_year: '2026-2027', student_count: 1 }];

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
    var acc = currentAccountFromInit(init);
    var curUser = acc ? Object.assign({}, acc.user) : Object.assign({}, DEMO_ACCOUNTS[0].user);

    if (method === 'GET' && clean === '/auth/csrf') {
      try { document.cookie = 'csrftoken=demo-csrf-token; path=/; SameSite=Lax'; } catch (e) {}
      return { data: { csrf_token: 'demo-csrf-token' } };
    }
    if (method === 'POST' && clean === '/auth/login') {
      var principal = body && typeof body.principal === 'string' ? body.principal.trim() : '';
      var password = body && typeof body.password === 'string' ? body.password : '';
      var hit = DEMO_ACCOUNTS.find(function (a) { return a.principal === principal && a.password === password; });
      if (!hit) {
        return { __status: 401, code: 40101, message: '账号或密码不正确，请使用页面展示的演示账号与密码（或直接点击一键登录）' };
      }
      try { document.cookie = 'csrftoken=demo-csrf-token; path=/; SameSite=Lax'; } catch (e) {}
      try { localStorage.setItem('kc.demo.token', hit.token); } catch (e) {}
      return { data: { access_token: hit.token, token: hit.token, user: hit.user, must_change_password: false, token_type: 'bearer' } };
    }
    if (method === 'POST' && clean === '/auth/logout') {
      try { localStorage.removeItem('kc.demo.token'); } catch (e) {}
      return { data: { ok: true } };
    }
    if (method === 'GET' && clean === '/auth/me') return { data: curUser };
    if (method === 'GET' && clean === '/auth/registration/status') {
      return { data: { status: 'approved', message: '已通过', name: '体验访客', role: 'student', class_name: '高二体验班', submitted_at: '2026-11-01', reviewed_at: '2026-11-02' } };
    }

    if (method === 'GET' && clean === '/public/overview') return { data: overview };
    if (method === 'GET' && clean === '/public/labs') return { data: labs };
    if (method === 'GET' && clean.indexOf('/public/labs/') === 0) return { data: labs.find(function (l) { return l.id === clean.split('/')[3]; }) || labs[0] };

    if (method === 'GET' && clean === '/labs/hazard-presets') return { data: [] };
    if (method === 'GET' && clean === '/labs') return { data: page(labs, rawUrl) };
    if (method === 'GET' && clean.indexOf('/labs/') === 0) return { data: labs.find(function (l) { return l.id === clean.split('/')[2]; }) || labs[0] };
    if (method === 'GET' && clean === '/courses') return { data: page(courses, rawUrl) };
    if (method === 'GET' && clean.indexOf('/courses/') === 0) return { data: courses.find(function (c) { return c.id === clean.split('/')[2]; }) || courses[0] };

    // 成果：原有成果为空；显式列表路由先于 :id 匹配
    if (method === 'GET' && (clean === '/showcases/students' || clean === '/student-showcases')) {
      return { data: page(showcases, rawUrl) };
    }
    if (method === 'GET' && clean === '/showcases') return { data: page(showcases, rawUrl) };
    if (method === 'GET' && clean.indexOf('/showcases/') === 0) {
      var sc = showcases.find(function (s) { return s.id === clean.split('/')[2]; });
      if (!sc) return { __status: 404, code: 40401, message: '成果不存在（体验站已清空原有成果）' };
      return { data: Object.assign({}, sc, { images: sc.images || [] }) };
    }
    if (method === 'GET' && clean.indexOf('/student-showcases/') === 0) {
      var ssc = showcases.find(function (s) { return s.id === clean.split('/')[2]; });
      if (!ssc) return { __status: 404, code: 40401, message: '成果不存在' };
      return { data: ssc };
    }
    if (method === 'POST' && (clean === '/showcases' || clean === '/student-showcases')) {
      var newSc = Object.assign({
        id: 'demo-sc-' + Date.now(),
        status: 'pending_review',
        visibility: 'school_only',
        public_request: 'none',
        consent_status: 'verified',
        author_id: curUser.id,
        created_at: new Date().toISOString()
      }, body || {});
      showcases.push(newSc);
      return { data: newSc };
    }

    // 智能时段推荐：冷门节次优先，标记「荐」角标
    if (method === 'GET' && clean === '/v2-ext/suite/recommend-slots') {
      var slots = PERIODS.map(function (p, i) {
        return Object.assign({}, p, { period_id: p.id, bookings: i < 3 ? 0 : 1, recommended: i < 3, reason: i < 3 ? '近期预约较少，更容易申请成功' : '' });
      });
      return { data: { lab_id: 'lab-101', days: 30, slots: slots } };
    }
    if (method === 'GET' && clean === '/v2-ext/search') return { data: { items: [], total: 0 } };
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
    if (method === 'GET' && clean === '/periods') return { data: PERIODS };
    if (method === 'GET' && clean === '/reservations') return { data: page(DEMO_RESERVATIONS, rawUrl) };
    if (method === 'GET' && clean === '/users/students/search') {
      var su = DEMO_ACCOUNTS[2].user;
      return { data: [{ id: su.id, principal: su.principal, name: su.name, class_name: su.class_name }] };
    }
    if (method === 'GET' && clean === '/users') return { data: page(DEMO_ACCOUNTS.map(function (a) { return a.user; }), rawUrl) };
    if (method === 'GET' && clean === '/classes') return { data: page(demoClasses, rawUrl) };
    if (method === 'GET' && clean === '/feedback/stats') return { data: { unreplied: 0 } };
    if (method === 'GET' && clean === '/recycle-bin') {
      return { data: { items: [], modules: [{ key: 'experiment_request', label: '实验申请' }, { key: 'reservation', label: '实验室预约' }], retention_days: 30, student_scope: curUser.role === 'student', teacher_scope: curUser.role === 'teacher', actor_scope: curUser.role === 'admin' ? 'all' : 'self' } };
    }
    if (method === 'GET' && clean === '/v2-ext/class-portrait/classes') {
      return { data: { school_year: '2026-2027', items: [{ class_name: '高二体验班', students: 1, projects: 1, records: 4, equipment_kinds: 3 }] } };
    }
    if (method === 'GET' && clean === '/v2-ext/class-portrait/position') {
      return { data: { class_name: '高二体验班', records: 4, percentile: 50, note: '班级体验数据（分位仅作相对参考，非排名）' } };
    }
    if (method === 'GET' && clean === '/v2-ext/class-portrait') {
      var cpStudent = { student_id: 'd0000001-0000-4000-8000-000000000103', name: '体验学生·林知远', sessions: 3, records: 4, max_iteration: 4, failures: 3, projects: 1, equipment_kinds: 3, reports: 2 };
      return { data: {
        school_year: '2026-2027', class_name: '高二体验班', scope: curUser.role === 'student' ? 'class_aggregate' : 'full',
        aggregate: { students: 1, sessions: 3, records: 4, avg_records: 4, avg_iteration: 4, equipment_kinds: 3, failure_reflect_rate: 1, projects: 1, reports: 2, active_students: 1 },
        buckets: [{ label: '1–2 次', count: 0 }, { label: '3–5 次', count: 1 }, { label: '5 次以上', count: 0 }],
        dimensions: [
          { key: 'D1', avg_level: 3.2, samples: 1, score: 80 }, { key: 'D2', avg_level: 3.5, samples: 1, score: 86 },
          { key: 'D3', avg_level: 3.0, samples: 1, score: 75 }, { key: 'D4', avg_level: 3.6, samples: 1, score: 90 },
          { key: 'D5', avg_level: 3.1, samples: 1, score: 78 }, { key: 'D6', avg_level: 3.8, samples: 1, score: 94 }
        ],
        class_curve: [{ month: '2026-11', total: 1 }, { month: '2026-12', total: 4 }],
        students: curUser.role === 'student' ? [] : [cpStudent],
        curve: [],
        groups: [{
          project_id: 'demo-p-1', title: '探究 pH 对过氧化氢酶活性的影响（体验示例）', status: 'active',
          members: 1, stages: 4, stages_done: 2, records: 4, max_iteration: 4, equipment_kinds: 3,
          radar: { members: 60, stage_progress: 50, records: 80, iteration: 70, equipment: 45 }
        }]
      } };
    }
    if (method === 'GET' && clean === '/notifications/unread-count') return { data: { count: 0, unread: 0 } };
    if (method === 'GET' && (clean === '/notifications' || clean === '/guide-contents' || clean === '/holidays' || clean === '/equipment' || clean === '/equipment/options' || clean === '/rosters' || clean === '/journal' || clean === '/growth' || clean === '/projects' || clean === '/feedback' || clean === '/showcase-deletion-requests')) {
      return { data: page([], rawUrl) };
    }
    if (method === 'GET') return { data: {} };
    return { data: { id: 'demo-' + Date.now(), status: 'approved', ok: true } };
  }

  function methodLabel(init, input) {
    return (((init && init.method) || (input && input.method) || 'GET') + '').toUpperCase();
  }
  var originalFetch = window.fetch.bind(window);
  window.__DEMO_CALLS__ = [];
  window.fetch = function (input, init) {
    var url = typeof input === 'string' ? input : (input && input.url) || '';
    var m = url.match(/\/api\/v1(\/[^?#]*)/);
    if (m) {
      window.__DEMO_CALLS__.push(methodLabel(init, input) + ' ' + m[1]);
      var method = ((init && init.method) || (input && input.method) || 'GET').toUpperCase();
      var result;
      try { result = handle(m[1], method, init, url); }
      catch (e) { result = { data: {} }; }
      var status = result.__status || 200;
      var code = result.code != null ? result.code : (status === 200 ? 0 : 50000);
      var payload = { code: code, data: result.data !== undefined ? result.data : {}, message: result.message || (status === 200 ? 'ok' : '请求失败') };
      return Promise.resolve(new Response(JSON.stringify(payload), {
        status: status,
        headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }
      }));
    }
    // 兜底：把页面内偶发的根绝对路径资源请求改到体验站前缀
    if (url.charAt(0) === '/' && url.indexOf('//') !== 0 && /^\/(brand|fonts|gallery|assets)\//.test(url)) {
      return originalFetch(PREFIX + url, init);
    }
    return originalFetch.apply(window, arguments);
  };
  window.__DEMO_SITE__ = { repo: REPO, version: VERSION, mode: 'static-demo' };
})();
