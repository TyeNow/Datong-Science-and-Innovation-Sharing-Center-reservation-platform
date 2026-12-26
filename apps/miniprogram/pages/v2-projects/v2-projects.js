const { v2, asPage } = require('../../utils/api');
const { toast } = require('../../utils/request');
const { SOURCE_LABEL, fmtDate, guardLogin } = require('../../utils/v2');

const PAGE_SIZE = 20;

Page({
  data: {
    items: [],
    total: 0,
    page: 1,
    hasMore: false,
    loading: true,
    schoolYear: '',
    currentYear: '',
    showCreate: false,
    saving: false,
    form: { title: '', summary: '', school_year: '', class_name: '' },
  },

  onLoad() {
    v2.meta().then((m) => this.setData({ currentYear: m.school_year || '' })).catch(() => {});
  },

  onShow() {
    if (!guardLogin()) return;
    this.load();
  },

  onPullDownRefresh() {
    this.load().then(() => wx.stopPullDownRefresh());
  },

  onReachBottom() {
    if (this.data.hasMore) this.loadMore();
  },

  load() {
    this.setData({ loading: true, page: 1 });
    return this.fetch(1, false);
  },

  loadMore() {
    if (this.data.loading || !this.data.hasMore) return;
    this.fetch(this.data.page + 1, true);
  },

  fetch(page, append) {
    this.setData({ loading: true });
    return v2.projects({ page, limit: PAGE_SIZE, school_year: this.data.schoolYear || undefined })
      .then((data) => {
        const p = asPage(data);
        const rows = p.items.map((r) => ({
          ...r,
          source_label: SOURCE_LABEL[r.source] || r.source,
          status_label: r.status === 'closed' ? '已关闭' : '已归档',
          status_closed: r.status !== 'active',
          summary_text: r.summary || '还没有填写课题简介',
          class_label: r.class_name || '未分班',
          created_text: fmtDate(r.created_at),
        }));
        this.setData({
          loading: false,
          page,
          total: p.total,
          hasMore: Boolean(p.hasMore),
          items: append ? this.data.items.concat(rows) : rows,
        });
      })
      .catch((err) => {
        this.setData({ loading: false });
        toast(err.message || '课题加载失败');
      });
  },

  onYear(e) { this.setData({ schoolYear: e.detail.value }); },
  onTitle(e) { this.setData({ 'form.title': e.detail.value }); },
  onSummary(e) { this.setData({ 'form.summary': e.detail.value }); },
  onFormYear(e) { this.setData({ 'form.school_year': e.detail.value }); },
  onClass(e) { this.setData({ 'form.class_name': e.detail.value }); },
  noop() {},

  openCreate() { this.setData({ showCreate: true }); },
  closeCreate() { this.setData({ showCreate: false }); },

  create() {
    if (this.data.saving) return;
    const f = this.data.form;
    if ((f.title || '').trim().length < 2) {
      toast('课题名称至少 2 个字');
      return;
    }
    this.setData({ saving: true });
    v2.createProject({
      title: f.title.trim(),
      summary: (f.summary || '').trim() || undefined,
      school_year: (f.school_year || '').trim() || undefined,
      class_name: (f.class_name || '').trim() || undefined,
    })
      .then(() => {
        this.setData({
          saving: false,
          showCreate: false,
          form: { title: '', summary: '', school_year: '', class_name: '' },
        });
        toast('课题已创建', 'success');
        return this.load();
      })
      .catch((err) => {
        this.setData({ saving: false });
        toast(err.message || '创建失败');
      });
  },

  relay(e) {
    const id = e.currentTarget.dataset.id;
    v2.relayProject(id, {})
      .then((row) => {
        toast('已接力', 'success');
        wx.navigateTo({ url: `/pages/v2-project/v2-project?id=${row.id}` });
      })
      .catch((err) => toast(err.message || '接力失败'));
  },

  goDetail(e) {
    wx.navigateTo({ url: `/pages/v2-project/v2-project?id=${e.currentTarget.dataset.id}` });
  },

  goQuick() {
    wx.navigateTo({ url: '/pages/v2-quick/v2-quick' });
  },
});
