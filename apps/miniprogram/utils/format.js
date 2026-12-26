const WEEK = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];

const pad = (n) => String(n).padStart(2, '0');

/** 后端时间是带时区的 ISO，小程序 iOS 只认 yyyy/MM/dd 形式，这里统一替换。 */
function parse(value) {
  if (!value) return null;
  const normalized = String(value).replace(/-/g, '/').replace('T', ' ').replace(/\..*$/, '');
  const d = new Date(normalized.replace(/\/0(\d)/g, '/$1'));
  if (Number.isNaN(d.getTime())) return null;
  return d;
}

function formatDateTime(value) {
  const d = parse(value);
  if (!d) return '待定';
  return `${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${WEEK[d.getDay()]} ${pad(d.getHours())}:${pad(
    d.getMinutes(),
  )}`;
}

function formatDate(value) {
  if (!value) return '';
  const raw = String(value);
  const m = raw.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  const d = parse(raw);
  return d ? `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}` : '';
}

function timeRange(start, end) {
  const s = parse(start);
  const e = parse(end);
  if (!s || !e) return '';
  return `${pad(s.getHours())}:${pad(s.getMinutes())}-${pad(e.getHours())}:${pad(e.getMinutes())}`;
}

function today() {
  const d = new Date();
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function addDays(dateStr, days) {
  const d = parse(dateStr);
  if (!d) return dateStr;
  d.setDate(d.getDate() + days);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** 生成从今天起 N 天的日期条，用于选日期。 */
function dateStrip(days = 14) {
  const out = [];
  const base = today();
  for (let i = 0; i < days; i += 1) {
    const d = parse(addDays(base, i));
    out.push({
      value: addDays(base, i),
      label: i === 0 ? '今天' : i === 1 ? '明天' : WEEK[d.getDay()],
      sub: `${pad(d.getMonth() + 1)}/${pad(d.getDate())}`,
    });
  }
  return out;
}

function weekLabel(dateStr) {
  const d = parse(dateStr);
  return d ? WEEK[d.getDay()] : '';
}

module.exports = {
  WEEK,
  parse,
  formatDateTime,
  formatDate,
  timeRange,
  today,
  addDays,
  dateStrip,
  weekLabel,
};
