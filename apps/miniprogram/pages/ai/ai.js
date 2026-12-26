const { ai } = require('../../utils/api');
const { getToken } = require('../../utils/request');

const FALLBACK_ASKS = ['如何预约实验室？', '开放实验课怎么报名？', '学生注册要审核吗？'];
const FALLBACK_WELCOME = '你好，我是科创助手。关于实验室预约、开放课和成果展示，都可以问我。';

Page({
  data: {
    enabled: false,
    loggedIn: false,
    providerName: '',
    welcome: FALLBACK_WELCOME,
    messages: [],
    input: '',
    busy: false,
    error: '',
    quickAsks: FALLBACK_ASKS,
  },

  onLoad() {
    this.refreshStatus();
  },

  // 从登录页返回后立刻刷新登录态，不用手动重进页面
  onShow() {
    this.setData({ loggedIn: Boolean(getToken()) });
  },

  refreshStatus() {
    ai.status()
      .then((s) => {
        this.setData({
          enabled: Boolean(s.enabled),
          providerName: s.provider_name || '',
          welcome: s.welcome || FALLBACK_WELCOME,
          quickAsks: s.quick_asks && s.quick_asks.length ? s.quick_asks : FALLBACK_ASKS,
        });
      })
      .catch(() => {});
  },

  onInput(e) {
    this.setData({ input: e.detail.value });
  },

  newChat() {
    if (this.data.busy) return;
    this.setData({ messages: [], input: '', error: '' });
  },

  goLogin() {
    wx.navigateTo({ url: '/pages/login/login' });
  },

  send(e) {
    const text = (e && e.currentTarget.dataset.q) || this.data.input;
    const question = String(text || '').trim();
    if (!question || this.data.busy || !this.data.enabled || !this.data.loggedIn) return;
    const messages = [...this.data.messages, { role: 'user', content: question }];
    this.setData({ messages, input: '', busy: true, error: '' });
    ai.chat(messages.slice(-12))
      .then((res) => {
        this.setData({
          messages: [...this.data.messages, { role: 'assistant', content: res.content }],
          busy: false,
        });
        wx.pageScrollTo({ selector: '#ai-end', duration: 200 });
      })
      .catch((err) => {
        const raw = (err && err.message) || '暂时无法回答，请稍后重试';
        const unauthorized = /401|未登录|登录|令牌|token/i.test(raw);
        this.setData({
          messages: messages.slice(0, -1),
          busy: false,
          loggedIn: unauthorized ? false : this.data.loggedIn,
          error: unauthorized ? '登录状态已失效，请重新登录后继续使用' : raw,
        });
      });
  },
});
