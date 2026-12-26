const { request, upload, download } = require('./request');

/** 与 Web 端 services/resources.ts 一一对应，只包小程序用得到的接口。 */

const auth = {
  /** 小程序一键登录：已绑定直接给令牌，未绑定返回 { need_bind: true } */
  wxLogin: (code) => request('/auth/wx/login', { method: 'POST', data: { code }, auth: false, silent: true }),
  wxBind: (code, phone) =>
    request('/auth/wx/bind', { method: 'POST', data: { code, phone }, auth: false, silent: true }),
  /** 新注册账号没有手机号，用账号 + 密码自证身份后绑定微信 */
  wxBindByAccount: (code, principal, password) =>
    request('/auth/wx/bind-by-account', {
      method: 'POST',
      data: { code, principal, password },
      auth: false,
      silent: true,
    }),
  wxUnbind: () => request('/auth/wx/unbind', { method: 'POST' }),
  /** 账号密码登录：教师 18 位身份证号，学生「班级 姓名」 */
  login: (principal, password) =>
    request('/auth/login', { method: 'POST', data: { principal, password }, auth: false, silent: true }),
  /** 小程序自助注册：学生班级+姓名（名单内免审核），教师 18 位身份证号 */
  register: (body) =>
    request('/auth/register', { method: 'POST', data: body, auth: false, silent: true }),
  me: () => request('/auth/me'),
  changePassword: (old_password, new_password) =>
    request('/auth/change-password', { method: 'POST', data: { old_password, new_password } }),
};

const labs = {
  list: (query = {}) => request(`/labs${qs({ page: 1, limit: 50, ...query })}`),
};

const periods = {
  list: () => request('/periods'),
};

const reservations = {
  list: (query = {}) => request(`/reservations${qs({ page: 1, limit: 50, ...query })}`),
  create: (body) => request('/reservations', { method: 'POST', data: body }),
  cancel: (id) => request(`/reservations/${id}`, { method: 'DELETE' }),
};

const requests = {
  list: (query = {}) => request(`/experiment-requests${qs({ page: 1, limit: 50, ...query })}`),
  get: (id) => request(`/experiment-requests/${id}`),
  create: (body) => request('/experiment-requests', { method: 'POST', data: body }),
  withdraw: (id) => request(`/experiment-requests/${id}/withdraw`, { method: 'POST' }),
};

const courses = {
  list: (query = {}) => request(`/courses${qs({ page: 1, limit: 20, ...query })}`),
  get: (id) => request(`/courses/${id}`),
  enroll: (id, client_token) => request(`/courses/${id}/enrollments`, { method: 'POST', data: { client_token } }),
  cancelEnrollment: (courseId, enrollmentId) =>
    request(`/courses/${courseId}/enrollments/${enrollmentId}`, { method: 'DELETE' }),
};

const notifications = {
  list: (query = {}) => request(`/notifications${qs({ page: 1, limit: 20, ...query })}`),
  unread: () => request('/notifications/unread-count'),
  read: (id) => request(`/notifications/${id}/read`, { method: 'POST' }),
  readAll: () => request('/notifications/read-all', { method: 'POST' }),
};

const showcases = {
  list: (query = {}) => request(`/showcases${qs({ page: 1, limit: 10, ...query })}`),
  /** 成果博客详情：图文块 + 正文 */
  get: (id) => request(`/showcases/${id}`, { auth: false }),
};

/** AI 助手：与网页端共用同一套公开接口，密钥只在服务器 */
const ai = {
  status: () => request('/ai/status', { auth: false, silent: true }),
  // 助手仅对已登录师生开放：带 token 由服务端强制鉴权
  chat: (messages) =>
    request('/ai/chat', { method: 'POST', data: { messages }, auth: true, silent: true }),
};

const publicApi = {
  overview: () => request('/public/overview', { auth: false, silent: true }),
};

/**
 * V2.0 科创成长证据平台：与 Web 端 services/v2.ts 一一对应。
 * 全部接口默认带 token；家长分享报告是服务端唯一匿名可读的 /v2 接口。
 */
const v2 = {
  meta: () => request('/v2/meta'),
  /** 教师 / 管理员查成长报告时按姓名或学号选学生 */
  studentSearch: (q) => request(`/users/students/search${qs({ q })}`),

  // 课题
  projects: (query = {}) => request(`/v2/projects${qs({ page: 1, limit: 20, ...query })}`),
  createProject: (data) => request('/v2/projects', { method: 'POST', data }),
  project: (id) => request(`/v2/projects/${id}`),
  updateProject: (id, data) => request(`/v2/projects/${id}`, { method: 'PATCH', data }),
  relayProject: (id, data = {}) => request(`/v2/projects/${id}/relay`, { method: 'POST', data }),

  // 实验档案
  createRecord: (projectId, data) => request(`/v2/projects/${projectId}/records`, { method: 'POST', data }),
  record: (id) => request(`/v2/records/${id}`),
  updateRecord: (id, data) => request(`/v2/records/${id}`, { method: 'PATCH', data }),
  assessments: (recordId) => request(`/v2/records/${recordId}/assessments`),

  // 附件：Word / Excel / PDF / 文本 / 图片，最大 10MB
  uploadAttachment: (recordId, filePath) => upload(`/v2/records/${recordId}/attachments`, filePath),
  downloadAttachment: (id) => download(`/v2/attachments/${id}/file`),
  deleteAttachment: (id) => request(`/v2/attachments/${id}`, { method: 'DELETE' }),

  // 量规与三方评分
  rubrics: () => request('/v2/rubrics'),
  publishRubric: (id) => request(`/v2/rubrics/${id}/publish`, { method: 'POST' }),
  createAssessment: (data) => request('/v2/assessments', { method: 'POST', data }),

  // 前后测与活动汇总统计
  scales: (query = {}) => request(`/v2/scales${qs(query)}`),
  createScale: (data) => request('/v2/scales', { method: 'POST', data }),
  stats: (query = {}) => request(`/v2/stats${qs(query)}`),
  createStat: (data) => request('/v2/stats', { method: 'POST', data }),

  // 班级共建
  cobuild: (query = {}) => request(`/v2/cobuild${qs({ page: 1, limit: 20, ...query })}`),
  createCobuild: (data) => request('/v2/cobuild', { method: 'POST', data }),
  reviewCobuild: (id, action) => request(`/v2/cobuild/${id}/review`, { method: 'POST', data: { action } }),

  // 成长报告与家长限时只读链接
  report: (query = {}) => request(`/v2/report${qs(query)}`),
  createShare: (data = {}) => request('/v2/report/share', { method: 'POST', data }),
  publicReport: (token) => request(`/v2/report/${token}`, { auth: false }),

  // 随手记
  quickRecords: () => request('/v2/quick-records'),
  createQuickRecord: (data) => request('/v2/quick-records', { method: 'POST', data }),
};

function qs(obj) {
  const parts = [];
  Object.keys(obj).forEach((k) => {
    const v = obj[k];
    if (v === undefined || v === null || v === '') return;
    parts.push(`${encodeURIComponent(k)}=${encodeURIComponent(v)}`);
  });
  return parts.length ? `?${parts.join('&')}` : '';
}

/** 后端分页信封：{ items, total, page, limit, hasMore } */
function asPage(data) {
  if (Array.isArray(data)) return { items: data, total: data.length, page: 1, hasMore: false };
  return {
    items: (data && data.items) || [],
    total: (data && data.total) || 0,
    page: (data && data.page) || 1,
    hasMore: Boolean(data && data.hasMore),
  };
}

module.exports = {
  auth,
  labs,
  periods,
  reservations,
  requests,
  courses,
  notifications,
  showcases,
  ai,
  publicApi,
  v2,
  asPage,
  qs,
};
