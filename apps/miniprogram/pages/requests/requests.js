const { requests, reservations, periods, asPage } = require('../../utils/api');
const { formatDateTime, formatDate, timeRange, today, weekLabel } = require('../../utils/format');
const { getToken, getUser, confirm, toast } = require('../../utils/request');
const { sourceLabel } = require('../../utils/status');

const app = getApp();

Page({
  data: {
    loggedIn: false,
    user: null,
    loading: true,
    error: '',
    tab: 'upcoming', // upcoming | history
    upcoming: [],
    history: [],
    unread: 0,
    counts: { pending: 0, approved: 0 },
  },

  onShow() {
    const loggedIn = Boolean(getToken());
    this.setData({ loggedIn, user: getUser() });
    if (!loggedIn) {
      this.setData({ loading: false, upcoming: [], history: [] });
      return;
    }
    this.load();
  },

  onPullDownRefresh() {
    if (!this.data.loggedIn) {
      wx.stopPullDownRefresh();
      return;
    }
    this.load().then(() => wx.stopPullDownRefresh());
  },

  load() {
    this.setData({ loading: this.data.upcoming.length === 0, error: '' });
    return Promise.all([
      requests.list({ page: 1, limit: 30 }),
      reservations.list({ page: 1, limit: 30 }),
      periods.list(),
    ])
      .then(([reqPage, resPage, periodList]) => {
        const periodMap = {};
        (periodList || []).forEach((p) => {
          periodMap[p.id] = p.name;
        });
        const day = today();

        const reqs = asPage(reqPage).items.map((r) => ({
          ...r,
          kind: 'request',
          date_text: r.due_at ? `反馈期限 ${formatDate(r.due_at)}` : '',
          title_text: r.title,
          place: r.lab ? `${r.lab.name}（${r.lab.room_code}）` : '',
          overdue: r.sla_overdue && r.status === 'pending',
        }));

        const ress = asPage(resPage)
          // 学生视角里开放课的名额已由报名页承载，这里去掉同一条占用，避免重复条目
          .items.filter((r) => !(r.source === 'open_course' && getUser() && getUser().role === 'student'))
          .map((r) => ({
            ...r,
            kind: 'reservation',
            title_text: r.lab ? r.lab.name : '实验室',
            place: `${r.date || formatDate(r.starts_at)} ${weekLabel(r.date || r.starts_at)} ${timeRange(r.starts_at, r.ends_at)}`,
            period_text: (r.period_ids || []).map((id) => periodMap[id]).filter(Boolean).join('、'),
            source_text: sourceLabel(r.source),
            date_text: '',
          }));

        const all = [...reqs, ...ress];
        const isOpen = (row) =>
          row.status === 'pending' ||
          (row.status === 'approved' && new Date(String(row.ends_at || row.due_at)).getTime() >= Date.now());
        const upcoming = all
          .filter(isOpen)
          .sort((a, b) => new Date(a.starts_at || a.due_at) - new Date(b.starts_at || b.due_at));
        const history = all.filter((r) => !isOpen(r));

        this.setData({
          loading: false,
          upcoming,
          history,
          counts: {
            pending: all.filter((r) => r.status === 'pending').length,
            approved: all.filter((r) => r.status === 'approved').length,
          },
        });
        this.refreshUnread();
      })
      .catch((err) => {
        this.setData({ loading: false, error: err.message || '加载失败，下拉重试' });
      });
  },

  refreshUnread() {
    const { notifications } = require('../../utils/api');
    notifications
      .unread()
      .then((res) => this.setData({ unread: res.count || 0 }))
      .catch(() => {});
  },

  switchTab(e) {
    this.setData({ tab: e.currentTarget.dataset.tab });
  },

  goLogin() {
    wx.navigateTo({ url: '/pages/login/login' });
  },

  goDetail(e) {
    const { id, kind } = e.currentTarget.dataset;
    if (kind === 'request') {
      wx.navigateTo({ url: `/pages/request-detail/request-detail?id=${id}` });
    }
  },

  goNotifications() {
    if (!this.data.loggedIn) {
      this.goLogin();
      return;
    }
    wx.navigateTo({ url: '/pages/notifications/notifications' });
  },

  goNewRequest() {
    if (!this.data.loggedIn) {
      this.goLogin();
      return;
    }
    wx.navigateTo({ url: '/pages/request-new/request-new' });
  },

  goBooking() {
    if (!this.data.loggedIn) {
      this.goLogin();
      return;
    }
    wx.navigateTo({ url: '/pages/booking/booking' });
  },

  /** 撤回：仅待审的自主实验可撤回，教师预约走取消 */
  withdraw(e) {
    const id = e.currentTarget.dataset.id;
    confirm('撤回后该时段会立即释放，确定撤回这份申请吗？', '撤回申请').then((ok) => {
      if (!ok) return;
      requests
        .withdraw(id)
        .then(() => {
          toast('已撤回', 'success');
          this.load();
        })
        .catch((err) => toast(err.message || '撤回失败'));
    });
  },

  cancelReservation(e) {
    const id = e.currentTarget.dataset.id;
    confirm('确定取消这条预约吗？已通过的预约取消前请先与实验员沟通。', '取消预约').then((ok) => {
      if (!ok) return;
      reservations
        .cancel(id)
        .then(() => {
          toast('已取消', 'success');
          this.load();
        })
        .catch((err) => toast(err.message || '取消失败'));
    });
  },
});
