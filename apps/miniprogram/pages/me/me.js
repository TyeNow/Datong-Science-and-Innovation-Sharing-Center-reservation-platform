const { auth, notifications } = require('../../utils/api');
const { getToken, getUser, clearSession, confirm, toast } = require('../../utils/request');

const ROLE_LABEL = { student: '学生', teacher: '教师', admin: '实验员 / 管理员' };

Page({
  data: {
    loggedIn: false,
    user: null,
    roleLabel: '',
    unread: 0,
    showChange: false,
    oldPassword: '',
    newPassword: '',
    confirmPassword: '',
    changing: false,
    version: '2.0.0',
  },

  onShow() {
    const loggedIn = Boolean(getToken());
    const user = getUser();
    // 免审核注册的学生首次登录必须改密：小程序自带改密，直接展开，不再推给电脑端。
    // 此期间后端只允许 /auth/me 与 /auth/change-password，别去打别的接口吃 403。
    const mustChange = Boolean(user && user.must_change_password);
    this.setData({
      loggedIn,
      user,
      roleLabel: user ? ROLE_LABEL[user.role] || user.role : '',
      showChange: mustChange ? true : this.data.showChange,
    });
    if (loggedIn && !mustChange) this.loadUnread();
    if (loggedIn && mustChange) this.noticeChange();
  },

  noticeChange() {
    const app = getApp();
    if (app.globalData.changeNoticeShown) return;
    app.globalData.changeNoticeShown = true;
    wx.showModal({
      title: '请先修改初始密码',
      content: '账号已开通，为安全起见请先设置自己的新密码；改完重新登录即可使用全部功能。',
      showCancel: false,
      confirmColor: '#184870',
    });
  },

  loadUnread() {
    notifications
      .unread()
      .then((res) => this.setData({ unread: res.count || 0 }))
      .catch(() => {});
  },

  goLogin() {
    wx.navigateTo({ url: '/pages/login/login' });
  },

  goRequests() {
    if (!this.data.loggedIn) return this.goLogin();
    wx.switchTab({ url: '/pages/requests/requests' });
  },

  goCourses() {
    wx.switchTab({ url: '/pages/courses/courses' });
  },

  goNotifications() {
    if (!this.data.loggedIn) return this.goLogin();
    wx.navigateTo({ url: '/pages/notifications/notifications' });
  },

  goBooking() {
    if (!this.data.loggedIn) return this.goLogin();
    wx.navigateTo({ url: '/pages/booking/booking' });
  },

  goV2() {
    if (!this.data.loggedIn) return this.goLogin();
    wx.navigateTo({ url: '/pages/v2-home/v2-home' });
  },

  toggleChange() {
    this.setData({ showChange: !this.data.showChange });
  },

  onOld(e) {
    this.setData({ oldPassword: e.detail.value });
  },

  onNew(e) {
    this.setData({ newPassword: e.detail.value });
  },

  onConfirm(e) {
    this.setData({ confirmPassword: e.detail.value });
  },

  submitChange() {
    const { oldPassword, newPassword, confirmPassword, changing } = this.data;
    if (changing) return;
    if (!oldPassword || newPassword.length < 8) {
      toast('新密码至少 8 位');
      return;
    }
    if (newPassword !== confirmPassword) {
      toast('两次输入的新密码不一致');
      return;
    }
    this.setData({ changing: true });
    auth
      .changePassword(oldPassword, newPassword)
      .then(() => {
        // 改密会顶掉旧令牌（token_ver 自增），这里必须重新登录
        clearSession();
        this.setData({
          changing: false,
          showChange: false,
          loggedIn: false,
          user: null,
          oldPassword: '',
          newPassword: '',
          confirmPassword: '',
        });
        wx.showModal({
          title: '密码已修改',
          content: '为安全起见已退出登录，请用新密码重新登录。',
          showCancel: false,
          confirmColor: '#184870',
          success: () => wx.navigateTo({ url: '/pages/login/login' }),
        });
      })
      .catch((err) => {
        this.setData({ changing: false });
        toast(err.message || '修改失败');
      });
  },

  logout() {
    confirm('退出后需要重新登录才能预约，确定退出吗？', '退出登录').then((ok) => {
      if (!ok) return;
      clearSession();
      this.setData({ loggedIn: false, user: null, unread: 0 });
      toast('已退出', 'success');
    });
  },

  unbindWx() {
    confirm('解绑后，这个微信下次登录需要重新核对账号。确定解绑吗？', '解绑微信').then((ok) => {
      if (!ok) return;
      auth
        .wxUnbind()
        .then(() => {
          toast('已解绑', 'success');
          clearSession();
          this.setData({ loggedIn: false, user: null });
        })
        .catch((err) => toast(err.message || '解绑失败'));
    });
  },
});
