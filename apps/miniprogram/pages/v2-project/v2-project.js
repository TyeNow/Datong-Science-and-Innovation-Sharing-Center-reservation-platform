const { v2 } = require('../../utils/api');
const { toast, confirm } = require('../../utils/request');
const {
  RECORD_FIELDS, LEVELS, LEVEL_LABEL, ROLE_LABEL, ROUND_LABEL,
  fmtDateTime, recordFields, guardLogin,
} = require('../../utils/v2');

const LEVEL_KEYS = ['L1', 'L2', 'L3', 'L4'];
const LEVEL_NAMES = { L1: '起步', L2: '发展', L3: '熟练', L4: '拓展' };
const IMAGE_EXT = ['png', 'jpg', 'jpeg', 'webp', 'gif'];
const DOC_TYPE = { doc: 'doc', docx: 'docx', xls: 'xls', xlsx: 'xlsx', pdf: 'pdf' };

function blankFields() {
  return RECORD_FIELDS.map((f) => ({ key: f.key, label: f.label, placeholder: f.placeholder, value: '' }));
}

function ext(name) {
  const parts = String(name || '').split('.');
  return parts.length > 1 ? parts[parts.length - 1].toLowerCase() : '';
}

Page({
  data: {
    id: '',
    project: {},
    records: [],
    loading: true,
    saving: false,
    // 档案弹层
    showRecord: false,
    editingId: '',
    fields: blankFields(),
    // 评分弹层
    showScore: false,
    scoreRecordId: '',
    scoreRole: 'self',
    scoreRound: 'process',
    scoreDims: [],
    scoreComment: '',
    roleOptions: [],
    roundOptions: [
      { key: 'process', label: '过程性' },
      { key: 'pre', label: '前测' },
      { key: 'post', label: '后测' },
    ],
    // 量规弹层
    showRubric: false,
    rubricVersion: 'v0.1',
    rubricDims: [],
  },

  onLoad(options) {
    const user = require('../../utils/request').getUser() || {};
    const isStudent = user.role === 'student';
    this.setData({
      id: options.id || '',
      scoreRole: isStudent ? 'self' : 'teacher',
      roleOptions: isStudent
        ? [{ key: 'self', label: '学生自评' }, { key: 'peer', label: '同伴互评' }]
        : [{ key: 'teacher', label: '教师评价' }],
    });
  },

  onShow() {
    if (!guardLogin()) return;
    if (this.data.id) this.load();
  },

  load() {
    this.setData({ loading: true });
    return Promise.all([v2.project(this.data.id), v2.rubrics()])
      .then(([p, rubrics]) => {
        const published = (rubrics.items || []).find((x) => x.status === 'published') || (rubrics.items || [])[0];
        const dims = ((published && published.dimensions) || []);
        const rubricDims = dims.map((d) => ({
          key: d.key,
          label: d.label,
          source: d.source,
          what: d.what,
          levelList: LEVEL_KEYS.map((k) => ({ key: k, label: LEVEL_NAMES[k], text: d.levels[k] || '' })),
        }));
        this.setData({
          rubricVersion: published ? published.version_label : 'v0.1',
          rubricDims,
          project: {
            ...p,
            summary_text: p.summary || '每一版实验记录都是一份过程证据；失败与迭代和成功同样重要。',
            class_label: p.class_name || '未分班',
            record_count: (p.records || []).length,
          },
        });
        return Promise.all((p.records || []).map((r) => v2.record(r.id).catch(() => null)));
      })
      .then((details) => {
        const base = this.data.project.records || [];
        const records = base.map((r, i) => {
          const d = details[i];
          return {
            ...r,
            created_text: fmtDateTime(r.created_at),
            blocks: recordFields(r),
            attachments: ((d && d.attachments) || []).map((a) => ({
              ...a,
              is_img: IMAGE_EXT.indexOf(ext(a.file_name)) >= 0,
            })),
            assessments: ((d && d.assessments) || []).map((s) => ({
              ...s,
              role_label: ROLE_LABEL[s.assessor_role] || s.assessor_role,
              round_label: ROUND_LABEL[s.round] || s.round,
              scores_text: Object.keys(s.dimension_scores || {})
                .map((k) => `${k} ${LEVEL_LABEL[s.dimension_scores[k]] || s.dimension_scores[k]}`)
                .join(' · '),
            })),
          };
        });
        this.setData({ loading: false, records });
      })
      .catch((err) => {
        this.setData({ loading: false });
        toast(err.message || '课题加载失败');
      });
  },

  // ---------------------------------------------------------- 档案
  openRecord() {
    this.setData({ showRecord: true, editingId: '', fields: blankFields() });
  },

  editRecord(e) {
    const id = e.currentTarget.dataset.id;
    const r = this.data.records.find((x) => x.id === id);
    if (!r) return;
    this.setData({
      showRecord: true,
      editingId: id,
      fields: blankFields().map((f) => ({ ...f, value: r[f.key] || '' })),
    });
  },

  closeRecord() { this.setData({ showRecord: false }); },
  noop() {},

  onFieldInput(e) {
    const idx = Number(e.currentTarget.dataset.index);
    const fields = this.data.fields.map((f, i) => (i === idx ? { ...f, value: e.detail.value } : f));
    this.setData({ fields });
  },

  saveRecord() {
    if (this.data.saving) return;
    const body = {};
    this.data.fields.forEach((f) => {
      const v = (f.value || '').trim();
      if (v) body[f.key] = v;
    });
    if (Object.keys(body).length === 0) {
      toast('至少填写一项内容');
      return;
    }
    this.setData({ saving: true });
    const req = this.data.editingId
      ? v2.updateRecord(this.data.editingId, body)
      : v2.createRecord(this.data.id, body);
    req.then(() => {
      this.setData({ saving: false, showRecord: false });
      toast('已保存', 'success');
      return this.load();
    }).catch((err) => {
      this.setData({ saving: false });
      toast(err.message || '保存失败');
    });
  },

  // ---------------------------------------------------------- 附件
  chooseFile(e) {
    const recordId = e.currentTarget.dataset.id;
    wx.chooseMessageFile({
      count: 1,
      type: 'file',
      extension: ['doc', 'docx', 'xls', 'xlsx', 'pdf', 'txt', 'csv', 'png', 'jpg', 'jpeg', 'webp', 'gif'],
      success: (res) => {
        const f = res.tempFiles && res.tempFiles[0];
        if (!f) return;
        if (f.size > 10 * 1024 * 1024) {
          toast('文件超过 10MB');
          return;
        }
        wx.showLoading({ title: '上传中' });
        v2.uploadAttachment(recordId, f.path)
          .then(() => {
            wx.hideLoading();
            toast('附件已上传', 'success');
            return this.load();
          })
          .catch((err) => {
            wx.hideLoading();
            toast(err.message || '上传失败');
          });
      },
      fail: () => toast('已取消选择'),
    });
  },

  openAttachment(e) {
    const { id, name, img } = e.currentTarget.dataset;
    wx.showLoading({ title: '打开中' });
    v2.downloadAttachment(id)
      .then((filePath) => {
        wx.hideLoading();
        if (img === true || img === 'true') {
          wx.previewImage({ urls: [filePath] });
          return;
        }
        const type = DOC_TYPE[ext(name)];
        if (!type) {
          toast('该格式请在网页端下载查看');
          return;
        }
        wx.openDocument({
          filePath,
          fileType: type,
          showMenu: true,
          fail: () => toast('打开失败，请在网页端下载'),
        });
      })
      .catch((err) => {
        wx.hideLoading();
        toast(err.message || '下载失败');
      });
  },

  deleteAttachment(e) {
    const id = e.currentTarget.dataset.id;
    confirm('删除后不可恢复，确定删除这个附件吗？', '删除附件').then((ok) => {
      if (!ok) return;
      v2.deleteAttachment(id)
        .then(() => { toast('已删除', 'success'); return this.load(); })
        .catch((err) => toast(err.message || '删除失败'));
    });
  },

  // ---------------------------------------------------------- 评分
  openScore(e) {
    const scoreDims = this.data.rubricDims.map((d) => {
      const levelOptions = LEVELS.map((l) => ({ key: l.key, label: l.label }));
      return { key: d.key, label: d.label, levelOptions, selected: '', anchorText: d.what };
    });
    this.setData({ showScore: true, scoreRecordId: e.currentTarget.dataset.id, scoreDims, scoreComment: '' });
  },

  closeScore() { this.setData({ showScore: false }); },
  pickRole(e) { this.setData({ scoreRole: e.currentTarget.dataset.key }); },
  pickRound(e) { this.setData({ scoreRound: e.currentTarget.dataset.key }); },
  onComment(e) { this.setData({ scoreComment: e.detail.value }); },

  pickLevel(e) {
    const idx = Number(e.currentTarget.dataset.index);
    const level = e.currentTarget.dataset.level;
    const scoreDims = this.data.scoreDims.map((d, i) =>
      i === idx ? { ...d, selected: d.selected === level ? '' : level } : d,
    );
    this.setData({ scoreDims });
  },

  saveScore() {
    if (this.data.saving) return;
    const scores = {};
    this.data.scoreDims.forEach((d) => { if (d.selected) scores[d.key] = d.selected; });
    if (Object.keys(scores).length === 0) {
      toast('请至少评价一个维度');
      return;
    }
    this.setData({ saving: true });
    v2.createAssessment({
      record_id: this.data.scoreRecordId,
      assessor_role: this.data.scoreRole,
      round: this.data.scoreRound,
      dimension_scores: scores,
      comment: (this.data.scoreComment || '').trim() || undefined,
    })
      .then(() => {
        this.setData({ saving: false, showScore: false });
        toast('评价已保存', 'success');
        return this.load();
      })
      .catch((err) => {
        this.setData({ saving: false });
        toast(err.message || '评价失败');
      });
  },

  openRubric() { this.setData({ showRubric: true }); },
  closeRubric() { this.setData({ showRubric: false }); },
});
