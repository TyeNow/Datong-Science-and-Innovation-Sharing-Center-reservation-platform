const config = require('../../config');
const { v2 } = require('../../utils/api');
const { getUser, toast } = require('../../utils/request');
const { buildDims, guardLogin } = require('../../utils/v2');

const SITE_URL = config.baseUrl.replace(/\/api\/v1\/?$/, '');

Page({
  data: {
    isStudent: true,
    currentYear: '',
    schoolYear: '',
    keyword: '',
    studentId: '',
    students: [],
    report: null,
    dims: [],
    assessedCount: 0,
    baselineText: '',
    baselineClass: 'v2-tag-gray',
    postText: '',
    postClass: 'v2-tag-gray',
    loading: false,
    error: '',
    shareUrl: '',
  },

  onLoad() {
    const user = getUser() || {};
    const isStudent = user.role === 'student';
    this.setData({ isStudent, studentId: isStudent ? user.id : '' });
    v2.meta().then((m) => this.setData({ currentYear: m.school_year || '' })).catch(() => {});
  },

  onShow() {
    if (!guardLogin()) return;
    this.load();
  },

  onKeyword(e) { this.setData({ keyword: e.detail.value }); },
  onYear(e) { this.setData({ schoolYear: e.detail.value }); },

  searchStudent() {
    const q = (this.data.keyword || '').trim();
    if (!q) { toast('请输入姓名或学号'); return; }
    v2.studentSearch(q)
      .then((rows) => this.setData({ students: rows || [] }))
      .catch((err) => toast(err.message || '搜索失败'));
  },

  pickStudent(e) {
    this.setData({ studentId: e.currentTarget.dataset.id }, () => this.load());
  },

  load() {
    if (!this.data.isStudent && !this.data.studentId) {
      this.setData({ report: null, dims: [], error: '请先搜索并选择学生', loading: false });
      return Promise.resolve();
    }
    this.setData({ loading: true, error: '' });
    return v2.report({
      student_id: this.data.isStudent ? undefined : this.data.studentId,
      school_year: this.data.schoolYear || undefined,
    })
      .then((r) => {
        this.setData({
          loading: false,
          report: { ...r, class_label: (r.student && r.student.class_name) || '未分班' },
          dims: buildDims(r.dimensions),
          assessedCount: (r.dimensions || []).filter((d) => d.teacher).length,
          baselineText: r.has_baseline ? '已有前测基线' : '暂无前测基线',
          baselineClass: r.has_baseline ? 'v2-tag-green' : 'v2-tag-gray',
          postText: r.has_post ? '已有后测' : '暂无后测',
          postClass: r.has_post ? 'v2-tag-green' : 'v2-tag-gray',
        });
      })
      .catch((err) => {
        this.setData({ loading: false, report: null, dims: [], error: err.message || '报告加载失败' });
      });
  },

  createShare() {
    v2.createShare({
      student_id: this.data.isStudent ? undefined : this.data.studentId,
      school_year: this.data.schoolYear || undefined,
      expires_in_days: 14,
    })
      .then((d) => {
        this.setData({ shareUrl: `${SITE_URL}${d.url}` });
        wx.showModal({
          title: '家长链接已生成',
          content: `${SITE_URL}${d.url}`,
          showCancel: false,
          confirmText: '复制',
          confirmColor: '#184870',
          success: () => this.copyShare(),
        });
      })
      .catch((err) => toast(err.message || '生成失败'));
  },

  copyShare() {
    if (!this.data.shareUrl) return;
    wx.setClipboardData({
      data: this.data.shareUrl,
      success: () => toast('链接已复制', 'success'),
    });
  },
});
