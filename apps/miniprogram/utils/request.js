const config = require('../config');

const TOKEN_KEY = `${config.storagePrefix}token`;
const USER_KEY = `${config.storagePrefix}user`;

/** 错误码到人话的映射，与 Web 端 lib/http.ts 保持同一套口径，避免两端提示不一致。 */
const CODE_MESSAGE = {
  40001: '请求不合法',
  40101: '登录已失效，请重新登录',
  40102: '微信登录凭证失效，请重新进入小程序',
  40301: '没有权限执行该操作',
  40401: '记录不存在',
  40909: '该时段已占用',
  40910: '名额已满',
  40911: '已经报名或候补，请勿重复提交',
  40913: '同一提交令牌已用于不同内容，请刷新后重试',
  40914: '相同请求正在处理中',
  42902: '尝试过多，请稍后',
  50301: '小程序登录尚未启用',
};

function getToken() {
  return wx.getStorageSync(TOKEN_KEY) || '';
}

function getUser() {
  return wx.getStorageSync(USER_KEY) || null;
}

function setSession(token, user) {
  wx.setStorageSync(TOKEN_KEY, token);
  wx.setStorageSync(USER_KEY, user);
}

function clearSession() {
  wx.removeStorageSync(TOKEN_KEY);
  wx.removeStorageSync(USER_KEY);
}

/**
 * 统一请求。后端所有响应都是 { code, data, message } 信封，
 * code!==0 一律当失败，绝不让调用方自己判断。
 */
function request(path, options = {}) {
  const { method = 'GET', data, auth = true, silent = false } = options;
  const header = { 'Content-Type': 'application/json' };
  const token = getToken();
  if (auth && token) header.Authorization = `Bearer ${token}`;

  return new Promise((resolve, reject) => {
    wx.request({
      url: `${config.baseUrl}${path}`,
      method,
      data,
      header,
      timeout: config.requestTimeout,
      success(res) {
        const body = res.data;
        if (!body || typeof body !== 'object' || !('code' in body)) {
          reject(makeError('服务器响应异常', 50000));
          return;
        }
        if (body.code !== 0) {
          if (body.code === 40101) clearSession();
          const err = makeError(
            CODE_MESSAGE[body.code] || body.message || '请求失败',
            body.code,
            body.data,
          );
          if (!silent) toast(err.message);
          reject(err);
          return;
        }
        resolve(body.data);
      },
      fail() {
        const err = makeError('当前无法连接校园网，请稍后重试', 0);
        if (!silent) toast(err.message);
        reject(err);
      },
    });
  });
}

/**
 * V2 附件上传：小程序不能用 wx.request 传二进制，必须走 uploadFile。
 * 后端仍是 { code, data, message } 信封，这里统一拆包，调用方拿到的就是 data。
 */
function upload(path, filePath, field = 'file') {
  const token = getToken();
  return new Promise((resolve, reject) => {
    wx.uploadFile({
      url: `${config.baseUrl}${path}`,
      filePath,
      name: field,
      header: token ? { Authorization: `Bearer ${token}` } : {},
      timeout: config.requestTimeout,
      success(res) {
        let body = null;
        try { body = JSON.parse(res.data); } catch (e) { body = null; }
        if (!body || typeof body !== 'object' || !('code' in body)) {
          const err = makeError('服务器响应异常', 50000);
          toast(err.message);
          reject(err);
          return;
        }
        if (body.code !== 0) {
          const err = makeError(CODE_MESSAGE[body.code] || body.message || '上传失败', body.code, body.data);
          toast(err.message);
          reject(err);
          return;
        }
        resolve(body.data);
      },
      fail() {
        const err = makeError('上传失败，请检查网络', 0);
        toast(err.message);
        reject(err);
      },
    });
  });
}

/** V2 附件下载：返回临时文件路径，配合 wx.openDocument 打开 Word / Excel / PDF。 */
function download(path) {
  const token = getToken();
  return new Promise((resolve, reject) => {
    wx.downloadFile({
      url: `${config.baseUrl}${path}`,
      header: token ? { Authorization: `Bearer ${token}` } : {},
      timeout: config.requestTimeout,
      success(res) {
        if (res.statusCode === 200) resolve(res.tempFilePath);
        else reject(makeError('附件下载失败', res.statusCode));
      },
      fail() { reject(makeError('附件下载失败，请检查网络', 0)); },
    });
  });
}

function makeError(message, code, data) {
  const err = new Error(message);
  err.code = code;
  err.data = data || null;
  return err;
}

function toast(title, icon = 'none') {
  wx.showToast({ title, icon, duration: 2200 });
}

function confirm(content, title = '确认操作') {
  return new Promise((resolve) => {
    wx.showModal({
      title,
      content,
      confirmColor: '#184870',
      success: (res) => resolve(Boolean(res.confirm)),
      fail: () => resolve(false),
    });
  });
}

/** 幂等令牌：网络抖动重试时必须复用同一个，否则会重复下单。 */
function clientToken() {
  const hex = [];
  for (let i = 0; i < 32; i += 1) hex.push(Math.floor(Math.random() * 16).toString(16));
  const h = hex.join('');
  // 版本位与变体位必须合规，否则后端 @IsUUID 会拒
  const v = `4${h.slice(13, 16)}`;
  const variant = ((parseInt(h[16], 16) & 0x3) | 0x8).toString(16);
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${v}-${variant}${h.slice(17, 20)}-${h.slice(20, 32)}`;
}

module.exports = {
  request,
  upload,
  download,
  getToken,
  getUser,
  setSession,
  clearSession,
  toast,
  confirm,
  clientToken,
  makeError,
};
