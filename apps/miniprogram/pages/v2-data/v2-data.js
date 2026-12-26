const { v2 } = require('../../utils/api');
const { getUser, toast } = require('../../utils/request');
const { fmtDate, guardLogin } = require('../../utils/v2');

const ROUND_TEXT = { pre: '前测', post: '后测' };

Page({
  data: {
    isAdmin: false,
    tab: 'scales',
    tabs: [
      { key: 'scales', label: '前后测' },
      { key: 'stats', label: '活动汇总' },
      { key: 'rubrics', label: '量规版本' },
    ],
    rounds: [{ key: 'pre', label: '前测' }, { key: 'post', label: '后测' }],
    terms: [{ key: '上', label: '上学期' }, { key: '下', label: '下学期' }],
    saving: false,
    // 前后测
    keyword: '',
    studentId: '',
    students: [],
    round: 'pre',
    instrument: 'TTCT 维度参照',
    dims: [],
    rawTotal: '',
    note: '',
    scales: [],
    // 汇总
    term: '上',
    className: '',
    experimentCount: '0',
    participationCount: '0',
    exhibitionCount: '0',
    stats: [],
    // 量规
    rubrics: [],
  },

  onLoad() {
    const user = getUser() || {};
    this.setData({ isAdmin: user.role === 'admin' });
  },

  onShow() {
    if (!guardLogin()) return;
    this.load();
  },

  load() {
    return Promise.all([v2.scales(), v2.stats(), v2.rubrics()])
      .then(([scales, stats, rubrics]) => {
        const published = (rubrics.items || []).find((x) => x.status === 'published') || (rubrics.items || [])[0];
        const dims = ((published && published.dimensions) || []).map((d) => ({ key: d.key, label: d.label, value: '' }));
        this.setData({
          scales: (scales || []).map((s) => ({
            ...s,
            round_label: ROUND_TEXT[s.round] || s.round,
            date_text: fmtDate(s.administered_at) || '—',
            dims_text: Object.keys(s.dimension_scores || {}).map((k) => `${k}:${s.dimension_scores[k]}`).join(' '),
          })),
          stats: (stats || []).map((s) => ({ ...s, class_label: s.class_name || '全校' })),
          rubrics: (rubrics.items || []).map((r) => ({
            ...r,
            published: r.status === 'published',
            status_label: r.status === 'published' ? '已发布' : r.status,
          })),
          dims: this.data.dims.length ? this.data.dims : dims,
        });
      })
      .catch((err) => toast(err.message || '数据加载失败'));
  },

  pickTab(e) { this.setData({ tab: e.currentTarget.dataset.key }); },
  pickRound(e) { this.setData({ round: e.currentTarget.dataset.key }); },
  pickTerm(e) { this.setData({ term: e.currentTarget.dataset.key }); },
  onKeyword(e) { this.setData({ keyword: e.detail.value }); },
  onInstrument(e) { this.setData({ instrument: e.detail.value }); },
  onRawTotal(e) { this.setData({ rawTotal: e.detail.value }); },
  onNote(e) { this.setData({ note: e.detail.value }); },
  onClassName(e) { this.setData({ className: e.detail.value }); },
  onExperiment(e) { this.setData({ experimentCount: e.detail.value }); },
  onParticipation(e) { this.setData({ participationCount: e.detail.value }); },
  onExhibition(e) { this.setData({ exhibitionCount: e.detail.value }); },

  onDimValue(e) {
    const idx = Number(e.currentTarget.dataset.index);
    const dims = this.data.dims.map((d, i) => (i === idx ? { ...d, value: e.detail.value } : d));
    this.setData({ dims });
  },

  searchStudent() {
    const q = (this.data.keyword || '').trim();
    if (!q) { toast('请输入姓名或学号'); return; }
    v2.studentSearch(q)
      .then((rows) => this.setData({ students: rows || [] }))
      .catch((err) => toast(err.message || '搜索失败'));
  },

  pickStudent(e) { this.setData({ studentId: e.currentTarget.dataset.id }); },

  saveScale() {
    if (this.data.saving) return;
    if (!this.data.studentId) { toast('请选择学生'); return; }
    const scores = {};
    this.data.dims.forEach((d) => {
      const v = String(d.value || '').trim();
      if (v !== '' && !isNaN(Number(v))) scores[d.key] = Number(v);
    });
    if (Object.keys(scores).length === 0) { toast('请至少填写一个维度分数'); return; }
    const raw = String(this.data.rawTotal || '').trim();
    this.setData({ saving: true });
    v2.createScale({
      student_id: this.data.studentId,
      round: this.data.round,
      instrument: (this.data.instrument || '').trim() || 'TTCT 维度参照',
      dimension_scores: scores,
      raw_total: raw === '' ? undefined : Number(raw),
      note: (this.data.note || '').trim() || undefined,
    })
      .then(() => {
        this.setData({
          saving: false, studentId: '', keyword: '', students: [], rawTotal: '', note: '',
          dims: this.data.dims.map((d) => ({ ...d, value: '' })),
        });
        toast('前后测结果已保存', 'success');
        return this.load();
      })
      .catch((err) => { this.setData({ saving: false }); toast(err.message || '保存失败'); });
  },

  saveStat() {
    if (this.data.saving) return;
    this.setData({ saving: true });
    v2.createStat({
      term: this.data.term,
      class_name: (this.data.className || '').trim() || undefined,
      experiment_count: Number(this.data.experimentCount) || 0,
      student_participation_count: Number(this.data.participationCount) || 0,
      exhibition_count: Number(this.data.exhibitionCount) || 0,
    })
      .then(() => {
        this.setData({ saving: false, className: '', experimentCount: '0', participationCount: '0', exhibitionCount: '0' });
        toast('汇总数据已保存', 'success');
        return this.load();
      })
      .catch((err) => { this.setData({ saving: false }); toast(err.message || '保存失败'); });
  },

  publish(e) {
    v2.publishRubric(e.currentTarget.dataset.id)
      .then(() => { toast('量规已发布', 'success'); return this.load(); })
      .catch((err) => toast(err.message || '发布失败'));
  },
});
