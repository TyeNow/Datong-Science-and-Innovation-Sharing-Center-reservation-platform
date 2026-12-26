const { labs, periods, reservations, requests, asPage } = require('../../utils/api');
const { formatDate, timeRange, dateStrip, weekLabel } = require('../../utils/format');
const { getToken, getUser, clientToken, confirm, toast } = require('../../utils/request');

/**
 * 教师预约实验室。学生没有直接占用实验室的权限（后端 create 对学生 403），
 * 所以学生进入时明确提示改走自主实验申请，并把入口指过去。
 */
Page({
  data: {
    loggedIn: false,
    role: '',
    blocked: '',
    loading: true,
    error: '',
    labs: [],
    labIndex: 0,
    periods: [],
    picked: [],
    dates: [],
    date: '',
    remark: '',
    submitting: false,
    token: '',
  },

  onLoad() {
    const user = getUser();
    const loggedIn = Boolean(getToken());
    let blocked = '';
    if (!loggedIn) blocked = '登录后可预约实验室';
    else if (user && user.role === 'student') blocked = '学生请在「实验」里提交自主实验申请，由实验员统一安排实验室';
    this.setData({
      loggedIn,
      role: (user && user.role) || '',
      blocked,
      dates: dateStrip(14),
      date: dateStrip(1)[0].value,
      token: clientToken(),
    });
    if (!blocked) this.load();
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
      .catch((err) => {
        this.setData({ loading: false, error: err.message || '加载失败' });
      });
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

  onRemark(e) {
    this.setData({ remark: e.detail.value });
  },

  goLogin() {
    wx.navigateTo({ url: '/pages/login/login' });
  },

  goNewRequest() {
    wx.navigateTo({ url: '/pages/request-new/request-new' });
  },

  submit() {
    if (this.data.submitting) return;
    const { labs, labIndex, picked, date, remark, token } = this.data;
    if (!labs.length) {
      toast('还没有可预约的实验室，请联系实验员');
      return;
    }
    if (picked.length === 0) {
      toast('请至少选择一个节次');
      return;
    }
    const lab = labs[labIndex];
    const names = this.data.periods.filter((p) => picked.indexOf(p.id) >= 0).map((p) => p.name);
    confirm(
      `${lab.name}（${lab.room_code}）\n${date} ${weekLabel(date)} ${names.join('、')}\n提交后需实验员审核。`,
      '确认预约',
    ).then((ok) => {
      if (!ok) return;
      this.setData({ submitting: true });
      reservations
        .create({
          lab_id: lab.id,
          date,
          period_ids: picked,
          remark: remark.trim() || undefined,
          client_token: token,
        })
        .then(() => {
          this.setData({ submitting: false, picked: [], remark: '' });
          // 令牌用完必须换新，否则下一次预约会被判成"同令牌不同内容"
          this.setData({ token: clientToken() });
          wx.showModal({
            title: '已提交',
            content: '预约已提交，实验员审核后会通过通知告知。',
            showCancel: false,
            confirmColor: '#184870',
            success: () => wx.switchTab({ url: '/pages/requests/requests' }),
          });
        })
        .catch((err) => {
          this.setData({ submitting: false });
          toast(err.message || '提交失败');
        });
    });
  },
});
