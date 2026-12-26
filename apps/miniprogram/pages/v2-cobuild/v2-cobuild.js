const { v2, asPage } = require('../../utils/api');
const { getUser, toast } = require('../../utils/request');
const { STATUS_LABEL, fmtDate, guardLogin } = require('../../utils/v2');

const FALLBACK_TYPES = [
  { key: 'topic', label: '课题库', note: '值得继续做的选题与背景资料' },
  { key: 'plan', label: '实验方案', note: '可复用的方案、步骤与器材清单' },
  { key: 'failure_note', label: '失败笔记', note: '此路不通的做法与原因，最有价值' },
  { key: 'knowledge', label: '知识库', note: '原理、公式、操作要点与常见误区' },
];

const STATUS_CLASS = {
  pending: 'v2-tag-gold',
  approved: 'v2-tag-green',
  rejected: 'v2-tag-red',
};

Page({
  data: {
    canReview: false,
    loading: true,
    items: [],
    total: 0,
    page: 1,
    hasMore: false,
    typeOptions: [{ key: '', label: '全部' }],
    postTypes: FALLBACK_TYPES,
    typeKey: '',
    statusOptions: [
      { key: '', label: '全部' },
      { key: 'pending', label: '待审核' },
      { key: 'approved', label: '已通过' },
    ],
    statusKey: '',
    showCreate: false,
    saving: false,
    form: { post_type: 'topic', title: '', body: '', display_name: '' },
  },

  onLoad() {
    const user = getUser() || {};
    const canReview = user.role !== 'student';
    this.setData({ canReview, statusKey: canReview ? '' : 'approved' });
    v2.meta()
      .then((m) => {
        const types = (m.cobuild_types || FALLBACK_TYPES).map((t) => ({ key: t.key, label: t.label, note: t.note }));
        this.setData({ postTypes: types, typeOptions: [{ key: '', label: '全部' }].concat(types) });
      })
      .catch(() => {});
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

  load() { return this.fetch(1, false); },
  loadMore() {
    if (this.data.loading || !this.data.hasMore) return;
    this.fetch(this.data.page + 1, true);
  },

  fetch(page, append) {
    this.setData({ loading: true });
    return v2.cobuild({
      page, limit: 20,
      post_type: this.data.typeKey || undefined,
      status: this.data.statusKey || undefined,
    })
      .then((data) => {
        const p = asPage(data);
        const rows = p.items.map((r) => ({
          ...r,
          status_label: STATUS_LABEL[r.review_status] || r.review_status,
          status_class: STATUS_CLASS[r.review_status] || 'v2-tag-gray',
          created_text: fmtDate(r.created_at),
          can_review: this.data.canReview && r.review_status === 'pending',
        }));
        this.setData({
          loading: false, page, total: p.total, hasMore: Boolean(p.hasMore),
          items: append ? this.data.items.concat(rows) : rows,
        });
      })
      .catch((err) => {
        this.setData({ loading: false });
        toast(err.message || '加载失败');
      });
  },

  pickType(e) { this.setData({ typeKey: e.currentTarget.dataset.key }, () => this.load()); },
  pickStatus(e) { this.setData({ statusKey: e.currentTarget.dataset.key }, () => this.load()); },
  pickPostType(e) { this.setData({ 'form.post_type': e.currentTarget.dataset.key }); },
  onTitle(e) { this.setData({ 'form.title': e.detail.value }); },
  onBody(e) { this.setData({ 'form.body': e.detail.value }); },
  onNick(e) { this.setData({ 'form.display_name': e.detail.value }); },
  noop() {},

  openCreate() { this.setData({ showCreate: true }); },
  closeCreate() { this.setData({ showCreate: false }); },

  create() {
    if (this.data.saving) return;
    const f = this.data.form;
    if ((f.title || '').trim().length < 2) {
      toast('标题至少 2 个字');
      return;
    }
    this.setData({ saving: true });
    v2.createCobuild({
      post_type: f.post_type,
      title: f.title.trim(),
      body: (f.body || '').trim() || undefined,
      display_name: (f.display_name || '').trim() || undefined,
    })
      .then(() => {
        this.setData({
          saving: false, showCreate: false,
          form: { post_type: 'topic', title: '', body: '', display_name: '' },
        });
        toast(this.data.canReview ? '已发布' : '已提交，等待教师审核', 'success');
        return this.load();
      })
      .catch((err) => {
        this.setData({ saving: false });
        toast(err.message || '发布失败');
      });
  },

  review(e, action) {
    v2.reviewCobuild(e.currentTarget.dataset.id, action)
      .then(() => { toast(action === 'approve' ? '已通过' : '已驳回', 'success'); return this.load(); })
      .catch((err) => toast(err.message || '操作失败'));
  },
  approve(e) { this.review(e, 'approve'); },
  reject(e) { this.review(e, 'reject'); },
});
