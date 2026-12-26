const { courses, asPage, periods } = require('../../utils/api');
const { formatDateTime, timeRange } = require('../../utils/format');
const { getToken } = require('../../utils/request');

Page({
  data: {
    loading: true,
    error: '',
    items: [],
    periodMap: {},
  },

  onShow() {
    this.load();
  },

  onPullDownRefresh() {
    this.load().then(() => wx.stopPullDownRefresh());
  },

  load() {
    this.setData({ loading: this.data.items.length === 0, error: '' });
    return Promise.all([courses.list({ page: 1, limit: 20 }), periods.list()])
      .then(([page, periodList]) => {
        const periodMap = {};
        (periodList || []).forEach((p) => {
          periodMap[p.id] = p.name;
        });
        const items = asPage(page).items.map((c) => ({
          ...c,
          time_text: formatDateTime(c.starts_at),
          range_text: timeRange(c.starts_at, c.ends_at),
          period_text: (c.period_ids || []).map((id) => periodMap[id]).filter(Boolean).join('、'),
          remaining: typeof c.remaining === 'number' ? c.remaining : Math.max(0, c.capacity - c.enrolled_count),
          signup_open: getToken() ? true : true,
        }));
        this.setData({ loading: false, items, periodMap });
      })
      .catch(() => {
        this.setData({ loading: false, error: '加载失败，下拉重试' });
      });
  },

  goDetail(e) {
    wx.navigateTo({ url: `/pages/course-detail/course-detail?id=${e.currentTarget.dataset.id}` });
  },

  goLogin() {
    wx.navigateTo({ url: '/pages/login/login' });
  },
});
