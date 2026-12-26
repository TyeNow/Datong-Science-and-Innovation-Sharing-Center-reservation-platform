const { getToken, getUser, clearSession } = require('./utils/request');
const { auth } = require('./utils/api');

App({
  globalData: {
    /** 首页概览，首页与「我的」共用，避免每次进 tab 都打一次接口 */
    overview: null,
    unread: 0,
    /** 首次登录强制改密的提示只弹一次，避免切 tab 反复打扰 */
    changeNoticeShown: false,
  },

  onLaunch() {
    // 静默刷新一次会话：令牌可能已过期或被改密顶掉，别让用户点进页面才发现 401。
    if (getToken()) this.refreshSession();
  },

  refreshSession() {
    return auth
      .me()
      .then((user) => {
        wx.setStorageSync(`${'dt.kc.'}user`, user);
        return user;
      })
      .catch(() => {
        clearSession();
        return null;
      });
  },

  /** 页面守卫：未登录直接跳登录页，并把目标页带上以便登录后回跳。 */
  requireLogin() {
    if (getToken() && getUser()) return true;
    const pages = getCurrentPages();
    const current = pages.length ? pages[pages.length - 1].route : '';
    wx.navigateTo({ url: `/pages/login/login?redirect=${encodeURIComponent(current)}` });
    return false;
  },
});
