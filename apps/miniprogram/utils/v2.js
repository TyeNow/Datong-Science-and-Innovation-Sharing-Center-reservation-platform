/** V2 页面共享的字段、量规等级与显示格式化；WXML 不能跑 JS，所有展示值在页面里预处理好。 */

const RECORD_FIELDS = [
  { key: 'question', label: '问题', placeholder: '这次想弄清楚什么？' },
  { key: 'hypothesis', label: '假设', placeholder: '我猜……因为……，怎么检验' },
  { key: 'plan', label: '方案与变量', placeholder: '步骤、自变量/因变量、控制条件、器材' },
  { key: 'failure_note', label: '失败笔记', placeholder: '哪里没成功、此路不通的原因', warn: true },
  { key: 'iteration_note', label: '迭代记录', placeholder: '基于什么证据改了什么，前后差别' },
  { key: 'reflection', label: '反思', placeholder: '结论的边界、还有什么没解决' },
];

const LEVELS = [
  { key: 'L1', label: '起步' },
  { key: 'L2', label: '发展' },
  { key: 'L3', label: '熟练' },
  { key: 'L4', label: '拓展' },
];

const LEVEL_LABEL = { L1: '起步', L2: '发展', L3: '熟练', L4: '拓展' };
const ROLE_LABEL = { teacher: '教师评价', self: '学生自评', peer: '同伴互评' };
const ROUND_LABEL = { pre: '前测', post: '后测', process: '过程性' };
const STATUS_LABEL = { pending: '待审核', approved: '已通过', rejected: '未通过' };
const SOURCE_LABEL = { new: '新建课题', relayed: '接力课题', quick: '随手记' };

function pad(n) { return n < 10 ? `0${n}` : String(n); }

function fmtDate(value) {
  if (!value) return '';
  const d = new Date(value);
  if (isNaN(d.getTime())) return '';
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function fmtDateTime(value) {
  if (!value) return '';
  const d = new Date(value);
  if (isNaN(d.getTime())) return '';
  return `${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function levelNo(v) {
  if (!v) return 0;
  const n = Number(String(v).replace(/^L/i, ''));
  return isNaN(n) ? 0 : Math.max(0, Math.min(4, n));
}

/** 把报告维度转成 WXML 直接可渲染的进度条数据，避免模板里写表达式。 */
function buildDims(dimensions) {
  return (dimensions || []).map((d) => {
    const rows = [
      { role: 'teacher', label: '教师', cls: 'v2-bar-teacher' },
      { role: 'self', label: '自评', cls: 'v2-bar-self' },
      { role: 'peer', label: '同伴', cls: 'v2-bar-peer' },
    ].map((r) => {
      const v = d[r.role];
      const n = levelNo(v);
      return {
        role: r.role,
        roleLabel: r.label,
        cls: r.cls,
        width: `${n * 25}%`,
        valueLabel: v ? `${v} ${LEVEL_LABEL[v] || ''}` : '未评价',
      };
    });
    const anchor = d.teacher || d.self || d.peer;
    return {
      key: d.key,
      label: d.label,
      source: d.source,
      rows,
      anchorKey: anchor || '',
      anchorText: anchor && d.levels && d.levels[anchor]
        ? `${anchor} ${LEVEL_LABEL[anchor] || ''}：${d.levels[anchor]}`
        : '该维度还没有评价，完成实验档案后由指导教师按量规给出。',
      evidence: d.evidence || '',
    };
  });
}

/** 把记录里非空的六段正文抽成 WXML 可遍历的数组。 */
function recordFields(record) {
  return RECORD_FIELDS.filter((f) => record[f.key]).map((f) => ({
    key: f.key,
    label: f.label,
    text: record[f.key],
    warn: Boolean(f.warn),
  }));
}

function guardLogin() {
  const app = getApp();
  return app.requireLogin();
}

module.exports = {
  RECORD_FIELDS,
  LEVELS,
  LEVEL_LABEL,
  ROLE_LABEL,
  ROUND_LABEL,
  STATUS_LABEL,
  SOURCE_LABEL,
  fmtDate,
  fmtDateTime,
  levelNo,
  buildDims,
  recordFields,
  guardLogin,
};
