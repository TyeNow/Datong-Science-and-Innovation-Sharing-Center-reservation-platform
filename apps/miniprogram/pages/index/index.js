const { publicApi } = require('../../utils/api');
const { getToken, getUser } = require('../../utils/request');
const { formatDateTime } = require('../../utils/format');

const app = getApp();

Page({
  data: {
    loading: true,
    error: '',
    overview: null,
    courses: [],
    showcases: [],
    activityTotal: 0,
    labTotal: 0,
    user: null,
  },

  onLoad() {
    this.load();
  },

  onShow() {
    this.setData({ user: getUser() });
  },

  onPullDownRefresh() {
    this.load().then(() => wx.stopPullDownRefresh());
  },

  load() {
    this.setData({ loading: true, error: '' });
    return publicApi
      .overview()
      .then((data) => {
        app.globalData.overview = data;
        this.setData({
          loading: false,
          overview: data,
          labTotal: (data.labs && data.labs.total) || 0,
          courses: ((data.courses_upcoming || []) || []).map((c) => ({
            ...c,
            time_text: formatDateTime(c.starts_at),
            deadline_text: formatDateTime(c.signup_deadline),
          })),
          showcases: data.showcases || [],
          activityTotal: data.activity_total || 0,
        });
      })
      .catch(() => {
        this.setData({ loading: false, error: '暂时连不上服务器，下拉重试' });
      });
  },

  goCourses() {
    wx.switchTab({ url: '/pages/courses/courses' });
  },

  goCourse(e) {
    wx.navigateTo({ url: `/pages/course-detail/course-detail?id=${e.currentTarget.dataset.id}` });
  },

  goLogin() {
    wx.navigateTo({ url: '/pages/login/login' });
  },

  goAi() {
    wx.navigateTo({ url: '/pages/ai/ai' });
  },

  goV2() {
    if (!app.requireLogin()) return;
    wx.navigateTo({ url: '/pages/v2-home/v2-home' });
  },

  goShowcase(e) {
    wx.navigateTo({
      url: `/pages/showcase-detail/showcase-detail?id=${e.currentTarget.dataset.id}`,
    });
  },

  goRequest() {
    if (!app.requireLogin()) return;
    wx.navigateTo({ url: '/pages/request-new/request-new' });
  },

  goBooking() {
    if (!app.requireLogin()) return;
    wx.navigateTo({ url: '/pages/booking/booking' });
  },
});
