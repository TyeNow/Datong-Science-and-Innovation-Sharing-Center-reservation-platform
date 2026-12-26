const { requests, labs, periods } = require('../../utils/api');
const { formatDateTime, formatDate, timeRange } = require('../../utils/format');
const { confirm, toast } = require('../../utils/request');
const { rejectReasonLabel } = require('../../utils/status');

Page({
  data: {
    id: '',
    loading: true,
    error: '',
    item: null,
    labName: '',
    periodText: '',
    rangeText: '',
    dayText: '',
    dueText: '',
    rejectText: '',
    createdText: '',
    canWithdraw: false,
  },

  onLoad(query) {
    this.setData({ id: query.id || '' });
    this.load();
  },

  onPullDownRefresh() {
    this.load().then(() => wx.stopPullDownRefresh());
  },

  load() {
    const { id } = this.data;
    if (!id) {
      this.setData({ loading: false, error: '缺少申请编号' });
      return;
    }
    this.setData({ loading: true, error: '' });
    Promise.all([requests.get(id), labs.list({ page: 1, limit: 50 }), periods.list()])
      .then(([r, labPage, periodList]) => {
        const lab = (labPage.items || []).find((l) => l.id === r.lab_id);
        const periodMap = {};
        (periodList || []).forEach((p) => {
          periodMap[p.id] = p.name;
        });
        // 日期与节次由后端 mapper 从关联占用拍平上来（date / period_ids / starts_at）
        const periodIds = r.period_ids || [];
        this.setData({
          loading: false,
          item: r,
          labName: lab ? `${lab.name}（${lab.room_code}）` : r.lab ? `${r.lab.name}（${r.lab.room_code}）` : '待定',
          periodText: periodIds.map((pid) => periodMap[pid]).filter(Boolean).join('、'),
          rangeText: r.starts_at ? timeRange(r.starts_at, r.ends_at) : '',
          dayText: r.date || '',
          dueText: formatDateTime(r.due_at),
          createdText: r.created_at ? formatDateTime(r.created_at) : '',
          rejectText: r.reject_reason_code
            ? `${rejectReasonLabel(r.reject_reason_code)}${r.reject_reason_detail ? '：' + r.reject_reason_detail : ''}`
            : '',
          canWithdraw: r.status === 'pending',
        });
        wx.stopPullDownRefresh();
      })
      .catch((err) => {
        this.setData({ loading: false, error: err.message || '加载失败' });
        wx.stopPullDownRefresh();
      });
  },

  withdraw() {
    confirm('撤回后该时段会释放，确定撤回这份申请吗？', '撤回申请').then((ok) => {
      if (!ok) return;
      requests
        .withdraw(this.data.id)
        .then(() => {
          toast('已撤回', 'success');
          this.load();
        })
        .catch((err) => toast(err.message || '撤回失败'));
    });
  },

  backToList() {
    wx.switchTab({ url: '/pages/requests/requests' });
  },
});
