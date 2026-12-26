const { auth } = require('../../utils/api');

Page({
  data: {
    role: 'student', // student | teacher
    class_name: '',
    name: '',
    principal: '',
    password: '',
    confirmPassword: '',
    showPassword: false,
    loading: false,
    error: '',
    success: null, // { autoApproved, principal, message }
  },

  switchRole(e) {
    this.setData({ role: e.currentTarget.dataset.role, error: '' });
  },

  onClass(e) {
    this.setData({ class_name: e.detail.value });
  },

  onName(e) {
    this.setData({ name: e.detail.value });
  },

  onPrincipal(e) {
    this.setData({ principal: e.detail.value.trim() });
  },

  onPassword(e) {
    this.setData({ password: e.detail.value });
  },

  onConfirm(e) {
    this.setData({ confirmPassword: e.detail.value });
  },

  togglePassword() {
    this.setData({ showPassword: !this.data.showPassword });
  },

  submit() {
    if (this.data.loading) return;
    const { role, class_name, name, principal, password, confirmPassword } = this.data;
    const isStudent = role === 'student';
    const realName = name.trim();
    const cls = class_name.trim();

    if (!realName) return this.fail('请填写真实姓名');
    if (isStudent && !cls) return this.fail('请填写班级');
    if (!isStudent && !/^\d{17}[\dXx]$/.test(principal)) {
      return this.fail('请填写 18 位身份证号码（不带 G 前缀）');
    }
    if (password.length < 8) return this.fail('密码至少 8 位');
    if (password !== confirmPassword) return this.fail('两次输入的密码不一致');

    const body = {
      role,
      name: realName,
      password,
      confirm_password: confirmPassword,
    };
    if (isStudent) body.class_name = cls;
    else body.principal = principal;

    this.setData({ loading: true, error: '' });
    auth
      .register(body)
      .then((data) => {
        const autoApproved = Boolean(data.auto_approved);
        this.setData({
          loading: false,
          success: {
            autoApproved,
            principal: isStudent ? `${cls} ${realName}` : principal.toUpperCase(),
            message: autoApproved
              ? '你已在学校名单中，账号已直接开通。首次登录会要求修改密码。'
              : '注册申请已提交，请等待实验员审核，通过后再登录。',
          },
        });
      })
      .catch((err) => {
        this.setData({ loading: false, error: err.message || '注册失败，请稍后重试' });
      });
  },

  fail(message) {
    this.setData({ error: message });
  },

  goLogin() {
    const pages = getCurrentPages();
    if (pages.length > 1) wx.navigateBack();
    else wx.redirectTo({ url: '/pages/login/login' });
  },
});
