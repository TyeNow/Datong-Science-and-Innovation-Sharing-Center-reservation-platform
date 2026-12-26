const { v2 } = require('../../utils/api');
const { getUser } = require('../../utils/request');
const { RECORD_FIELDS, fmtDateTime, guardLogin } = require('../../utils/v2');

const LEVEL_KEYS = ['L1', 'L2', 'L3', 'L4'];
const LEVEL_NAMES = { L1: '起步', L2: '发展', L3: '熟练', L4: '拓展' };

Page({
  data: {
    user: null,
    canManage: false,
    meta: {},
    loading: true,
    recent: [],
    rubricOpen: false,
    rubricVersion: 'v0.1',
    rubricNote: '',
    rubricDims: [],
  },

  onLoad() {
    const user = getUser() || null;
    this.setData({ user, canManage: Boolean(user && user.role !== 'student') });
  },

  onShow() {
    if (!guardLogin()) return;
    this.load();
  },

  onPullDownRefresh() {
    this.load().then(() => wx.stopPullDownRefresh());
  },

  load() {
    this.setData({ loading: true });
    return Promise.all([v2.meta(), v2.quickRecords(), v2.rubrics()])
      .then(([meta, records, rubrics]) => {
        const recent = (records || []).slice(0, 3).map((r) => {
          const hits = RECORD_FIELDS.filter((f) => r[f.key]);
          return {
            id: r.id,
            version_no: r.version_no,
            title: hits.length ? hits[0].label : '实验记录',
            date_text: fmtDateTime(r.created_at),
            preview: hits.length ? r[hits[0].key] : '（未填写正文）',
          };
        });
        const published = (rubrics.items || []).find((x) => x.status === 'published') || (rubrics.items || [])[0];
        const dims = ((published && published.dimensions) || []).map((d) => ({
          key: d.key,
          label: d.label,
          source: d.source,
          what: d.what,
          levelList: LEVEL_KEYS.map((k) => ({ key: k, label: LEVEL_NAMES[k], text: d.levels[k] || '' })),
        }));
        this.setData({
          loading: false,
          meta: {
            ...(meta || {}),
            school_year_text: (meta && meta.school_year) || '—',
            project_count_text: (meta && meta.project_count) || 0,
            record_count_text: (meta && meta.record_count) || 0,
          },
          recent,
          rubricVersion: published ? published.version_label : 'v0.1',
          rubricNote: (published && published.framework_note) || '',
          rubricDims: dims,
        });
      })
      .catch((err) => {
        this.setData({ loading: false });
        wx.showToast({ title: err.message || '加载失败', icon: 'none' });
      });
  },

  toggleRubric() {
    this.setData({ rubricOpen: !this.data.rubricOpen });
  },

  goQuick() { wx.navigateTo({ url: '/pages/v2-quick/v2-quick' }); },
  goProjects() { wx.navigateTo({ url: '/pages/v2-projects/v2-projects' }); },
  goCobuild() { wx.navigateTo({ url: '/pages/v2-cobuild/v2-cobuild' }); },
  goReport() { wx.navigateTo({ url: '/pages/v2-report/v2-report' }); },
  goData() { wx.navigateTo({ url: '/pages/v2-data/v2-data' }); },
});
