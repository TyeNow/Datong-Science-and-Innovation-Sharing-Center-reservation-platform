const { notifications, asPage } = require('../../utils/api');
const { formatDateTime } = require('../../utils/format');
const { toast } = require('../../utils/request');

Page({
  data: {
    loading: true,
    error: '',
    items: [],
    unreadOnly: false,
  },

  onLoad() {
    this.load();
  },

  onPullDownRefresh() {
    this.load().then(() => wx.stopPullDownRefresh());
  },

  load() {
    this.setData({ loading: this.data.items.length === 0, error: '' });
    const query = { page: 1, limit: 30 };
    if (this.data.unreadOnly) query.unread_only = true;
    return notifications
      .list(query)
      .then((page) => {
        const items = asPage(page).items.map((n) => ({
          ...n,
          time_text: formatDateTime(n.created_at),
          unread: !n.read_at,
        }));
        this.setData({ loading: false, items });
      })
      .catch((err) => this.setData({ loading: false, error: err.message || '加载失败' }));
  },

  toggleUnread() {
    this.setData({ unreadOnly: !this.data.unreadOnly, items: [] }, () => this.load());
  },

  markRead(e) {
    const { id, unread } = e.currentTarget.dataset;
    if (!unread) return;
    notifications
      .read(id)
      .then(() => {
        const items = this.data.items.map((n) => (n.id === id ? { ...n, read_at: new Date().toISOString(), unread: false } : n));
        this.setData({ items });
      })
      .catch(() => {});
  },

  readAll() {
    notifications
      .readAll()
      .then(() => {
        toast('已全部标为已读', 'success');
        this.load();
      })
      .catch((err) => toast(err.message || '操作失败'));
  },

  openItem(e) {
    const { type, rid } = e.currentTarget.dataset;
    if (type === 'experiment_request' && rid) {
      wx.navigateTo({ url: `/pages/request-detail/request-detail?id=${rid}` });
    } else if (type === 'course' && rid) {
      wx.navigateTo({ url: `/pages/course-detail/course-detail?id=${rid}` });
    }
  },
});
