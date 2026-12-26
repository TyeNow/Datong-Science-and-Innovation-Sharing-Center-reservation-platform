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

  // 纯原创矢量插画：不使用任何真实活动照片或实验室实拍照片
  var A = function (name) { return PREFIX + '/demo-art/' + name + '.svg'; };
  var LAB_SVG = {
    'lab-101': 'lab-chem-a', 'lab-102': 'lab-chem-b', 'lab-103': 'lab-analytical',
    'lab-201': 'lab-bio-micro', 'lab-202': 'lab-molecular', 'lab-301': 'lab-physics-optics',
    'lab-302': 'lab-em', 'lab-401': 'lab-ai-robot', 'lab-402': 'lab-3d-print',
    'lab-501': 'lab-art', 'lab-502': 'lab-showcase'
  };
  var labs = [
    { id: 'lab-101', name: '化学探究实验室 A', room_code: '101', capacity: 48, open_status: 'open', verification_status: 'verified', subject: '化学', stage: '高中', advisor_name: '李老师', images: [], hazards: ['chem', 'glass'], hazard_labels: ['化学试剂', '玻璃器皿'] },
    { id: 'lab-102', name: '化学创新实验室 B', room_code: '102', capacity: 40, open_status: 'open', verification_status: 'verified', subject: '化学', stage: '高中', advisor_name: '王老师', images: [], hazards: ['chem'], hazard_labels: ['化学试剂'] },
    { id: 'lab-103', name: '分析化学实验室', room_code: '103', capacity: 36, open_status: 'maintenance', verification_status: 'verified', subject: '化学', stage: '高中', advisor_name: '李老师', images: [], hazards: ['chem'], hazard_labels: ['化学试剂'] },
    { id: 'lab-201', name: '生物显微实验室', room_code: '201', capacity: 42, open_status: 'open', verification_status: 'verified', subject: '生物', stage: '高中', advisor_name: '陈老师', images: [], hazards: ['bio'], hazard_labels: ['生物样本'] },
    { id: 'lab-202', name: '分子与细胞实验室', room_code: '202', capacity: 40, open_status: 'open', verification_status: 'verified', subject: '生物', stage: '高中', advisor_name: '陈老师', images: [], hazards: ['bio'], hazard_labels: ['生物样本'] },
    { id: 'lab-301', name: '力学与光学实验室', room_code: '301', capacity: 48, open_status: 'open', verification_status: 'verified', subject: '物理', stage: '高中', advisor_name: '赵老师', images: [], hazards: ['laser'], hazard_labels: ['激光防护'] },
    { id: 'lab-302', name: '电磁学实验中心', room_code: '302', capacity: 44, open_status: 'open', verification_status: 'verified', subject: '物理', stage: '高中', advisor_name: '赵老师', images: [], hazards: ['electric'], hazard_labels: ['用电安全'] },
    { id: 'lab-401', name: '人工智能与机器人教室', room_code: '401', capacity: 45, open_status: 'open', verification_status: 'verified', subject: '信息技术', stage: '高中', advisor_name: '刘老师', images: [], hazards: [], hazard_labels: [] },
    { id: 'lab-402', name: '创客工坊 · 3D 打印区', room_code: '402', capacity: 36, open_status: 'open', verification_status: 'verified', subject: '通用技术', stage: '高中', advisor_name: '刘老师', images: [], hazards: ['heat'], hazard_labels: ['高温设备'] },
    { id: 'lab-501', name: '数字艺术与装置空间', room_code: '501', capacity: 40, open_status: 'open', verification_status: 'verified', subject: '艺术', stage: '高中', advisor_name: '周老师', images: [], hazards: [], hazard_labels: [] },
    { id: 'lab-502', name: '科创路演与成果展厅', room_code: '502', capacity: 80, open_status: 'open', verification_status: 'verified', subject: '综合', stage: '高中', advisor_name: '周老师', images: [], hazards: [], hazard_labels: [] }
  ].map(function (l) {
    return Object.assign({}, l, { images: [A(LAB_SVG[l.id])], campus: '茶店子校区', display_name: l.name + '（' + l.advisor_name + '）' });
  });

  // 原有真实成果与真实活动照片已全部移除；以下为纯虚构、配原创 SVG 矢量插画的演示条目，
  // 便于展示首页成果横滚与图文详情页的完整视觉效果。访客自行新建的数据仍仅在内存中生效。
  function makeDemoShowcase(id, title, summary, cover, labArt, body1, body2, day) {
    var coverUrl = A(cover);
    return {
      id: id, title: title, summary: summary, cover_storage_key: coverUrl,
      published_at: '2026-12-' + day, status: 'published', visibility: 'internet_public',
      public_request: 'approved', consent_status: 'verified', author_id: null, images: [coverUrl],
      content: '',
      blocks: [
        { type: 'heading', text: '探究背景（虚拟演示内容）' },
        { type: 'paragraph', text: body1 },
        { type: 'image', src: A(labArt), caption: '实验场景与原理概念图（原创矢量插画）' },
        { type: 'heading', text: '方案设计与迭代过程' },
        { type: 'paragraph', text: body2 },
        { type: 'paragraph', text: '说明：本条为体验站内置的纯虚拟演示成果，人物、数据与图片均不来自真实学校活动。' }
      ]
    };
  }
  var showcases = [
    makeDemoShowcase('demo-sc-1', '循迹小车的六周进化（演示）', '从底盘重心、轮距配比到红外循迹阈值，用六组对照实验讲清小车跑偏的原因与调参方法。', 'cover-robot', 'lab-ai-robot',
      '本条目用于演示成果横滚卡片与图文详情页的呈现效果。假设小组在首周测试中发现小车在弯道频繁冲出轨道，于是把问题聚焦到传感器离地高度与左右轮差速校准上。',
      '同学们先固定底盘高度，再分别测试 3mm、5mm、8mm 三档探头间距下的识别准确率，并绘制转向响应曲线。最终选定 5mm 方案并加入弯道预减速逻辑，圈速与稳定性同步提升。', '20'),
    makeDemoShowcase('demo-sc-2', '叶片气孔密度观察图鉴（演示）', '用指甲油画印法观察向阳与背阴叶片下表皮气孔分布，比较两类叶片的适应策略。', 'cover-bio', 'lab-bio-micro',
      '虚拟实验设定校园同一树种向阳面与背阴面各取五片成熟叶片，统一滴加同等厚度指甲油，风干后用透明胶带完整揭取表皮制片。',
      '在显微镜 400 倍视野下随机选取五个不重叠视野计数，向阳面平均每视野 132 个、背阴面平均 98 个，与植物减少蒸腾的适应机制相互印证。', '18'),
    makeDemoShowcase('demo-sc-3', '走廊光感节能灯原型方案（演示）', '基于人体红外与光照度双传感器联动，设计人来灯亮、无人延时降亮的低功耗走廊照明原型。', 'cover-lights', 'lab-em',
      '演示原型针对教学楼走廊夜间长明灯耗电的问题，使用光敏电阻判断环境亮度，再用热释电传感器捕捉人体移动信号。',
      '通过单片机 PWM 调光把无人时段灯光维持在 20% 微亮待机，检测到有人经过后在 0.4 秒内升至全亮，模拟实测节电率约 62%。', '15'),
    makeDemoShowcase('demo-sc-4', '简易雨水多级过滤柱测试（演示）', '对比砂石、活性炭与滤纸组合层级，测试过滤前后水样浊度与 pH 值变化。', 'cover-water', 'lab-analytical',
      '演示项目用透明亚克力柱搭建五级填料，依次铺设纱布、石英砂、活性炭与滤棉，控制进水流量一致，记录每级滤液的清澈度。',
      '测试发现活性炭层对异色异味改善最明显，但单次大水量冲洗会导致细粉流失；改为分层固定并先小流量预湿后，出水 pH 稳定在 7.2 左右。', '12')
  ];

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
    if (method === 'GET' && (clean === '/showcases' || clean === '/showcases/admin' || clean === '/showcases/review')) {
      return { data: page(showcases, rawUrl) };
    }
    if (method === 'GET' && clean === '/stats/activity-counts') {
      return { data: { auto_count: 0, corrected_count: 0, correction: null } };
    }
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
    var demoProjects = [
      { id: 'demo-p-1', title: '探究 pH 对过氧化氢酶活性的影响（演示）', summary: '注射器法定量测定不同 pH 下产气速率', status: 'active', progress: 65, owner_name: '体验学生·林知远', class_name: '高二体验班', tags: ['演示', '化学'], updated_at: '2026-12-24T10:00:00+08:00', created_at: '2026-11-20T09:00:00+08:00' },
      { id: 'demo-p-2', title: '校园植物叶片气孔密度观察（演示）', summary: '比较向阳与背阴叶片的蒸腾适应结构', status: 'closed', progress: 100, owner_name: '体验学生·林知远', class_name: '高二体验班', tags: ['演示', '生物'], updated_at: '2026-12-18T15:00:00+08:00', created_at: '2026-11-05T09:00:00+08:00' },
      { id: 'demo-p-3', title: '循迹小车弯道稳定性优化（演示）', summary: '传感器间距与差速控制的参数整定', status: 'active', progress: 45, owner_name: '体验学生·林知远', class_name: '高二体验班', tags: ['演示', '机器人'], updated_at: '2026-12-25T11:00:00+08:00', created_at: '2026-12-01T09:00:00+08:00' }
    ];
    if (method === 'GET' && clean === '/v2-ext/overview') {
      return { data: {
        school_year: '2026-2027',
        cards: { projects: 3, active_projects: 2, records: 16, quick: 12, posts: 8, pending_posts: 2, scales: 12, shares: 2, comments: 24 },
        modules: [
          { key: 'session', label: '实验会话', hint: '签到、过程证据与实验小结', href: '' },
          { key: 'projects', label: '课题档案', hint: '版本化实验记录与迭代反思', href: '' },
          { key: 'stage', label: '课题流程', hint: '立项到结题的节点跟踪', href: '' },
          { key: 'data', label: '量表统计', hint: '前后测量表对比分析', href: '' },
          { key: 'report', label: '成长报告', hint: '自动汇总多维成长证据', href: '' },
          { key: 'cobuild', label: '班级共建', hint: '同学共享方法与资源', href: '' },
          { key: 'consent', label: '授权核验', hint: '公开成果的未成年人授权', href: '' },
          { key: 'funnel', label: '转化漏斗', hint: '从预约到成果的转化路径', href: '' }
        ],
        feed: [
          { title: '完成「循迹小车弯道稳定性优化」第 3 次实验记录（演示）', actor_name: '体验学生·林知远', created_at: '2026-12-25T16:30:00+08:00' },
          { title: '教师点评了酶活性探究的第 4 版方案（演示）', actor_name: '体验教师·周岚', created_at: '2026-12-24T10:20:00+08:00' },
          { title: '预约化学探究实验室 A 周五第 5–6 节（演示）', actor_name: '体验教师·周岚', created_at: '2026-12-23T09:10:00+08:00' },
          { title: '上传叶片气孔观察显微示意图（演示）', actor_name: '体验学生·林知远', created_at: '2026-12-22T15:00:00+08:00' }
        ],
        notices: [
          { title: '您的开放课报名已确认：开源硬件入门（演示）', is_read: false, created_at: '2026-12-26T08:30:00+08:00' },
          { title: '实验方案评审意见已发布，请查看流程节点（演示）', is_read: false, created_at: '2026-12-25T14:10:00+08:00' },
          { title: '实验室安全须知已完成年度确认', is_read: true, created_at: '2026-12-20T09:00:00+08:00' }
        ],
        scale_samples: 12
      } };
    }
    if (method === 'GET' && clean === '/v2-ext/projects') {
      return { data: { items: demoProjects, board: { active: demoProjects.filter(function (p) { return p.status === 'active'; }), archived: [], closed: demoProjects.filter(function (p) { return p.status === 'closed'; }) }, tags: [{ tag: '演示', count: 3 }, { tag: '化学', count: 1 }, { tag: '生物', count: 1 }, { tag: '机器人', count: 1 }], total: demoProjects.length } };
    }
    if (method === 'GET' && clean === '/v2-ext/feed') return { data: { items: [] } };
    if (method === 'GET' && clean === '/experiment-requests') {
      return { data: page([
        { id: 'demo-req-1', title: '过氧化氢酶活性测定自主实验申请（演示）', status: 'approved', created_at: '2026-12-20T10:00:00+08:00' },
        { id: 'demo-req-2', title: '叶表皮显微制片观察申请（演示）', status: 'pending', created_at: '2026-12-24T14:00:00+08:00' }
      ], rawUrl) };
    }
    if (method === 'GET' && clean === '/notifications/unread-count') return { data: { count: 2, unread: 2 } };
    if (method === 'GET' && clean === '/notifications') return { data: page([{ id: 'n1', title: '您的开放课报名已确认：开源硬件入门（演示）', body: '开课时间 12 月 30 日第 5–6 节', is_read: false, created_at: '2026-12-26T08:30:00+08:00' }, { id: 'n2', title: '实验方案评审意见已发布（演示）', body: '教师已给出第 4 版方案修改建议', is_read: false, created_at: '2026-12-25T14:10:00+08:00' }], rawUrl) };
    if (method === 'GET' && (clean === '/guide-contents' || clean === '/holidays' || clean === '/equipment' || clean === '/equipment/options' || clean === '/rosters' || clean === '/journal' || clean === '/growth' || clean === '/projects' || clean === '/feedback' || clean === '/showcase-deletion-requests')) {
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
      catch (e) { (window.__DEMO_ERRORS__ = window.__DEMO_ERRORS__ || []).push(String(e && e.stack || e)); result = { data: {} }; }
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
