import type { CapacitorConfig } from '@capacitor/cli';

/**
 * 大同科创共享中心预约平台 · iOS 原生工程配置（V2.4.36）
 *
 * 刻意用 server.url 远程加载生产站点，而不是把前端 dist 打进 App：
 * 平台前端是同源 `/api/v1` + CSRF 双提交 Cookie + SameSite 会话，
 * 一旦静态资源改从 capacitor://localhost 加载，登录态与 CSRF 立即跨域失效；
 * 要让它可用必须放宽生产站的 CORS / SameSite / CSRF 配置，属于安全降级。
 * 因此保持「App 内加载同一个 HTTPS 站点」，安全边界与网页端完全一致。
 *
 * 代价：这属于 App Store Review Guidelines 4.2 关注的「网站重打包」形态。
 * 上架风险、降险措施与更合适的学校内部分发路径见《移动端交付说明.md》第四章。
 */
const config: CapacitorConfig = {
  appId: 'com.dt2c.kechuang',
  appName: '大同科创',
  webDir: 'www',
  server: {
    url: 'https://dt.ty2c.com/',
    cleartext: false,
    allowNavigation: ['dt.ty2c.com', '*.ty2c.com'],
  },
  ios: {
    contentInset: 'always',
    preferredContentMode: 'mobile',
    backgroundColor: '#ffffff',
  },
};

export default config;
