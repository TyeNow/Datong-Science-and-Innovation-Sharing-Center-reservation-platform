const { v2, asPage } = require('../../utils/api');
const { toast } = require('../../utils/request');
const { RECORD_FIELDS, fmtDateTime, recordFields, guardLogin } = require('../../utils/v2');

function blankFields() {
  return RECORD_FIELDS.map((f) => ({ ...f, value: '' }));
}

Page({
  data: {
    fields: blankFields(),
    saving: false,
    loading: true,
    items: [],
    projectNames: ['不指定（自动归入我的随手记）'],
    projectIds: [''],
    projectIndex: 0,
  },

  onLoad() {
    this.loadProjects();
  },

  onShow() {
    if (!guardLogin()) return;
    this.load();
  },

  loadProjects() {
    v2.projects({ page: 1, limit: 50 })
      .then((data) => {
        const rows = asPage(data).items || [];
        this.setData({
          projectNames: ['不指定（自动归入我的随手记）'].concat(rows.map((p) => p.title)),
          projectIds: [''].concat(rows.map((p) => p.id)),
        });
      })
      .catch(() => {});
  },

  load() {
    this.setData({ loading: true });
    return v2.quickRecords()
      .then((rows) => {
        this.setData({
          loading: false,
          items: (rows || []).map((r) => ({
            ...r,
            date_text: fmtDateTime(r.created_at),
            blocks: recordFields(r),
          })),
        });
      })
      .catch((err) => {
        this.setData({ loading: false });
        toast(err.message || '加载失败');
      });
  },

  onInput(e) {
    const idx = Number(e.currentTarget.dataset.index);
    const fields = this.data.fields.map((f, i) => (i === idx ? { ...f, value: e.detail.value } : f));
    this.setData({ fields });
  },

  onProjectChange(e) {
    this.setData({ projectIndex: Number(e.detail.value) });
  },

  save() {
    if (this.data.saving) return;
    const body = {};
    this.data.fields.forEach((f) => {
      const v = (f.value || '').trim();
      if (v) body[f.key] = v;
    });
    if (Object.keys(body).length === 0) {
      toast('至少写一项，随手记才有价值');
      return;
    }
    const projectId = this.data.projectIds[this.data.projectIndex];
    if (projectId) body.project_id = projectId;
    this.setData({ saving: true });
    v2.createQuickRecord(body)
      .then(() => {
        this.setData({ saving: false, fields: blankFields(), projectIndex: 0 });
        toast('已记下', 'success');
        return this.load();
      })
      .catch((err) => {
        this.setData({ saving: false });
        toast(err.message || '保存失败');
      });
  },

  goProjects() {
    wx.navigateTo({ url: '/pages/v2-projects/v2-projects' });
  },
});
