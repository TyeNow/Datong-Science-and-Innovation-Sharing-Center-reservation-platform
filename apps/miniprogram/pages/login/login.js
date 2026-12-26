const { auth } = require('../../utils/api');
const { setSession, getToken } = require('../../utils/request');

Page({
  data: {
    // 服务端未配置 WX_APPID / WX_SECRET 时，一键登录必然返回 50301。
    // 默认落在账号密码，保证现在打开小程序就能登录/注册；凭据配好后把这里改回 'wx' 即可。
    mode: 'password', // wx | password
    step: 'onekey', // onekey | bind
    /** account：账号密码（新注册账号无手机号，主路径）；phone：老账号手机号核对 */
    bindMode: 'account',
    loading: false,
    error: '',
    /** 绑定手机号阶段要复用的 code：wx.login 的 code 只能换一次，不能重新拿完后端又对不上 */
    bindCode: '',
    phone: '',
    bindPrincipal: '',
    bindPassword: '',
    principal: '',
    password: '',
    showPassword: false,
    redirect: '',
  },

  onLoad(query) {
    this.setData({ redirect: query.redirect ? decodeURIComponent(query.redirect) : '' });
    if (getToken()) this.finish();
  },

  switchMode(e) {
    this.setData({ mode: e.currentTarget.dataset.mode, error: '' });
  },

  switchBindMode(e) {
    this.setData({ bindMode: e.currentTarget.dataset.mode, error: '' });
  },

  /** 一键登录：已绑定的微信直接进来；没绑定的走身份核对。 */
  oneKeyLogin() {
    if (this.data.loading) return;
    this.setData({ loading: true, error: '' });
    wx.login({
      success: (res) => {
        if (!res.code) {
          this.setData({ loading: false, error: '未获取到微信登录凭证，请重试' });
          return;
        }
        auth
          .wxLogin(res.code)
          .then((data) => {
            if (data.need_bind) {
              this.setData({ loading: false, step: 'bind', bindCode: res.code });
              return;
            }
            this.persist(data);
          })
          .catch((err) => {
            // 服务端未配置小程序凭据时，直接给出可用的替代路径，而不是让人卡死
            const msg =
              err.code === 50301
                ? '服务端尚未启用微信登录，请先用账号密码登录'
                : err.message || '登录失败，请重试';
            this.setData({ loading: false, error: msg });
          });
      },
      fail: () => {
        this.setData({ loading: false, error: '无法调起微信登录，请重试' });
      },
    });
  },

  onPhoneInput(e) {
    this.setData({ phone: e.detail.value.replace(/\D/g, '').slice(0, 11) });
  },

  onBindPrincipalInput(e) {
    this.setData({ bindPrincipal: e.detail.value });
  },

  onBindPasswordInput(e) {
    this.setData({ bindPassword: e.detail.value });
  },

  /**
   * 身份核对后把微信绑到本人账号。
   * 新注册的学生/教师账号没有手机号，走账号密码；老账号仍可用手机号核对。
   */
  submitBind() {
    if (this.data.loading) return;
    const { bindMode, bindCode, phone, bindPrincipal, bindPassword } = this.data;
    this.setData({ loading: true, error: '' });
    let task;
    if (bindMode === 'phone') {
      if (!/^1\d{10}$/.test(phone)) {
        this.setData({ loading: false, error: '请填写 11 位手机号' });
        return;
      }
      task = auth.wxBind(bindCode, phone);
    } else {
      if (!bindPrincipal.trim() || bindPassword.length < 6) {
        this.setData({ loading: false, error: '请填写账号和密码' });
        return;
      }
      task = auth.wxBindByAccount(bindCode, bindPrincipal.trim(), bindPassword);
    }
    task
      .then((data) => this.persist(data))
      .catch((err) => {
        this.setData({ loading: false, error: err.message || '绑定失败，请核对账号信息' });
      });
  },

  onPrincipalInput(e) {
    this.setData({ principal: e.detail.value });
  },

  onPasswordInput(e) {
    this.setData({ password: e.detail.value });
  },

  togglePassword() {
    this.setData({ showPassword: !this.data.showPassword });
  },

  submitPassword() {
    if (this.data.loading) return;
    const { principal, password } = this.data;
    if (!principal.trim() || password.length < 6) {
      this.setData({ error: '请填写账号和密码（密码至少 6 位）' });
      return;
    }
    this.setData({ loading: true, error: '' });
    auth
      .login(principal.trim(), password)
      .then((data) => this.persist(data))
      .catch((err) => this.setData({ loading: false, error: err.message || '账号或密码错误' }));
  },

  persist(data) {
    const token = data.access_token || data.token;
    if (!token || !data.user) {
      this.setData({ loading: false, error: '登录返回异常，请重试' });
      return;
    }
    setSession(token, data.user);
    // 首次登录强制改密：小程序自带「我的」改密，直接把人带过去，不再推给电脑端网页
    const mustChange = data.must_change_password || (data.user && data.user.must_change_password);
    this.setData({ loading: false });
    if (mustChange) {
      wx.showModal({
        title: '请先修改初始密码',
        content: '为保障账号安全，请在「我的」里修改初始密码；改完重新登录即可使用全部功能。',
        showCancel: false,
        confirmColor: '#184870',
        success: () => wx.switchTab({ url: '/pages/me/me' }),
      });
      return;
    }
    this.finish();
  },

  goRegister() {
    wx.navigateTo({ url: '/pages/register/register' });
  },

  finish() {
    const { redirect } = this.data;
    if (redirect && redirect.indexOf('pages/') === 0) {
      // 直接 redirectTo 到普通页；若是 tabBar 页必须用 switchTab（且不能带参数），
      // 否则会静默失败、停在登录页——用户以为登录没成功。
      const tabPages = ['pages/index/index', 'pages/courses/courses', 'pages/requests/requests', 'pages/me/me'];
      const [page] = redirect.split('?');
      if (tabPages.indexOf(page) >= 0) {
        wx.switchTab({ url: `/${page}` });
        return;
      }
      wx.redirectTo({ url: `/${redirect}` });
      return;
    }
    const pages = getCurrentPages();
    if (pages.length > 1) {
      wx.navigateBack();
    } else {
      wx.switchTab({ url: '/pages/index/index' });
    }
  },
});
