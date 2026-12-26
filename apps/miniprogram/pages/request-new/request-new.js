const { requests, labs, periods, asPage } = require('../../utils/api');
const { dateStrip, formatDate, weekLabel } = require('../../utils/format');
const { getToken, getUser, clientToken, toast } = require('../../utils/request');

Page({
  data: {
    loggedIn: false,
    loading: true,
    error: '',
    labs: [],
    labIndex: 0,
    periods: [],
    picked: [],
    dates: [],
    date: '',
    title: '',
    description: '',
    submitting: false,
    token: '',
    titleError: '',
  },

  onLoad() {
    const loggedIn = Boolean(getToken());
    this.setData({
      loggedIn,
      dates: dateStrip(14),
      date: dateStrip(1)[0].value,
      token: clientToken(),
    });
    if (loggedIn) this.load();
  },

  load() {
    this.setData({ loading: true, error: '' });
    return Promise.all([labs.list({ page: 1, limit: 50 }), periods.list()])
      .then(([labPage, periodList]) => {
        this.setData({
          loading: false,
          labs: labPage.items || [],
          periods: (periodList || []).map((p) => ({
            ...p,
            range: `${p.starts_local}-${p.ends_local}`,
            picked: false, // WXML 不能调用 indexOf，选中态由 JS 直接写到每一项
          })),
        });
      })
      .catch((err) => this.setData({ loading: false, error: err.message || '加载失败' }));
  },

  pickLab(e) {
    this.setData({ labIndex: Number(e.detail.value) });
  },

  pickDate(e) {
    this.setData({ date: e.currentTarget.dataset.value });
  },

  togglePeriod(e) {
    const id = e.currentTarget.dataset.id;
    const picked = [...this.data.picked];
    const at = picked.indexOf(id);
    if (at >= 0) picked.splice(at, 1);
    else picked.push(id);
    const periods = this.data.periods.map((p) => ({ ...p, picked: picked.indexOf(p.id) >= 0 }));
    this.setData({ picked, periods });
  },

  onTitle(e) {
    this.setData({ title: e.detail.value, titleError: '' });
  },

  onDesc(e) {
    this.setData({ description: e.detail.value });
  },

  goLogin() {
    // 回跳到本页：表单尚未填写，重新进一次比"登录后白屏"体验好
    wx.navigateTo({ url: '/pages/login/login?redirect=' + encodeURIComponent('pages/request-new/request-new') });
  },

  submit() {
    if (this.data.submitting) return;
    const { labs, labIndex, picked, date, title, description, token } = this.data;
    if (!labs.length) {
      toast('暂无可申请的实验室');
      return;
    }
    if (!title.trim()) {
      this.setData({ titleError: '请填写实验名称，实验员按名称排期' });
      return;
    }
    if (picked.length === 0) {
      toast('请至少选择一个节次');
      return;
    }
    const user = getUser();
    const body = {
      lab_id: labs[labIndex].id,
      date,
      period_ids: picked,
      title: title.trim(),
      description: description.trim() || undefined,
      client_token: token,
    };
    // 教师替学生提交必须带 student_id；小程序不做代提交，这里显式提示避免 40001
    if (user && user.role !== 'student') {
      toast('教师请在网页端代学生提交申请');
      return;
    }
    this.setData({ submitting: true });
    requests
      .create(body)
      .then((created) => {
        this.setData({ submitting: false, token: clientToken(), picked: [], title: '', description: '' });
        wx.showModal({
          title: '已提交',
          content: '实验员会在 2 个工作日内反馈，结果会推送到通知。',
          showCancel: false,
          confirmColor: '#184870',
          success: () =>
            wx.redirectTo({ url: `/pages/request-detail/request-detail?id=${created.id}` }),
        });
      })
      .catch((err) => {
        this.setData({ submitting: false });
        toast(err.message || '提交失败');
      });
  },
});
