/**
 * 接口基址。微信要求 request 域名必须在「开发设置 - 服务器域名」里登记，
 * 且必须是备案过的 https 域名；IP 直连会被基础库直接拦下（不报错、只 fail）。
 * 换环境时只改这一处。
 */
const config = {
  /**
   * 默认线上域名。需要指向本机联调时只改这一行（改完记得别提交）。
   * 微信只允许 https 且已备案的域名作为 request 合法域名，本地地址必须
   * 在开发者工具「详情 - 本地设置」勾选"不校验合法域名"才通。
   */
  baseUrl: 'https://dt.ty2c.com/api/v1',
  requestTimeout: 15000,
  // 未装企业证书时用于真机排错：开发者工具「详情-本地设置」勾选不校验合法域名后直连
  storagePrefix: 'dt.kc.',
};

module.exports = config;
