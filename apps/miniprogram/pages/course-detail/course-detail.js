const { courses, labs, periods } = require('../../utils/api');
const { formatDateTime, timeRange, parse } = require('../../utils/format');
const { getToken, getUser, clientToken, confirm, toast } = require('../../utils/request');
const { courseStatusLabel } = require('../../utils/status');

Page({
  data: {
    id: '',
    loading: true,
    error: '',
    course: null,
    labName: '',
    periodText: '',
    timeText: '',
    rangeText: '',
    windowText: '',
    remaining: 0,
    canEnroll: false,
    blockedReason: '',
    enrolling: false,
    statusText: '',
    isStudent: false,
    loggedIn: false,
    /** 幂等令牌在页面生命周期内保持不变：用户手抖点两次不会重复占名额 */
    token: '',
  },

  onLoad(query) {
    this.setData({ id: query.id || '', token: clientToken() });
    this.load();
  },

  onShow() {
    const user = getUser();
    this.setData({ loggedIn: Boolean(getToken()), isStudent: Boolean(user && user.role === 'student') });
  },

  load() {
    const { id } = this.data;
    if (!id) {
      this.setData({ loading: false, error: '缺少课程编号' });
      return;
    }
    this.setData({ loading: true, error: '' });
    Promise.all([courses.get(id), labs.list(), periods.list()])
      .then(([c, labPage, periodList]) => {
        const lab = (labPage.items || []).find((l) => l.id === c.lab_id);
        const periodMap = {};
        (periodList || []).forEach((p) => {
          periodMap[p.id] = p.name;
        });
        const now = new Date();
        const openAt = parse(c.signup_open_at);
        const closeAt = parse(c.signup_close_at);
        const remaining =
          typeof c.remaining === 'number' ? c.remaining : Math.max(0, c.capacity - c.enrolled_count);

        let blocked = '';
        if (c.status !== 'published') blocked = courseStatusLabel(c.status);
        else if (openAt && now < openAt) blocked = '报名尚未开始';
        else if (closeAt && now >= closeAt) blocked = '报名已截止';

        this.setData({
          loading: false,
          course: c,
          labName: lab ? `${lab.name}（${lab.room_code}）` : '待定',
          periodText: (c.period_ids || []).map((pid) => periodMap[pid]).filter(Boolean).join('、'),
          timeText: formatDateTime(c.starts_at),
          rangeText: timeRange(c.starts_at, c.ends_at),
          windowText: `${formatDateTime(c.signup_open_at)} 至 ${formatDateTime(c.signup_close_at)}`,
          remaining,
          canEnroll: !blocked,
          blockedReason: blocked,
          statusText: courseStatusLabel(c.status),
        });
      })
      .catch((err) => {
        this.setData({ loading: false, error: err.message || '课程加载失败' });
      });
  },

  goLogin() {
    // 带 id 回跳，登录后回到同一门课，而不是掉到空白详情
    const back = `pages/course-detail/course-detail?id=${this.data.id}`;
    wx.navigateTo({ url: `/pages/login/login?redirect=${encodeURIComponent(back)}` });
  },

  enroll() {
    const { id, token, enrolling, course } = this.data;
    if (enrolling) return;
    if (!this.data.loggedIn) {
      this.goLogin();
      return;
    }
    if (!this.data.isStudent) {
      toast('仅学生可报名开放课');
      return;
    }
    const tip =
      this.data.remaining > 0
        ? `确认为「${course.title}」报名？`
        : '名额已满，确认加入候补？有同学退出时会自动转正。';
    confirm(tip, '报名确认').then((ok) => {
      if (!ok) return;
      this.setData({ enrolling: true });
      courses
        .enroll(id, token)
        .then((res) => {
          this.setData({ enrolling: false });
          toast(res.status === 'waitlisted' ? '已进入候补' : '报名成功', 'success');
          this.load();
        })
        .catch((err) => {
          this.setData({ enrolling: false });
          toast(err.message || '报名失败');
        });
    });
  },
});
