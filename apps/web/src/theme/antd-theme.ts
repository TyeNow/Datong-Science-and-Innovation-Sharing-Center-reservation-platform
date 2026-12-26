/**
 * V2.6.2 · antd 主题跟随记录纸亮暗
 * --------------------------------------------------------------------------
 * 背景：此前 ConfigProvider 用的是 docs/design-tokens.json 里那套**静态浅色**
 * 蓝晒 token。CSS 层虽然把卡片背景换成了纸色，但 antd 自己渲染的
 * `.ant-card-head-title`、`.ant-steps-item-title`、`.ant-collapse-header-text`
 * 等仍按浅色主题取色（深蓝 #16243A / 半透明黑），落在暗色纸上等于隐形 ——
 * 这就是「暗色模式下教程显示不出来」的根因。
 *
 * 做法：把 antd 的 theme 改成随 <html data-theme> 切换的动态值，
 * 两套都用记录纸的 --rp-* 色（暗色走 antd 的 darkAlgorithm），
 * 而不是另造一套蓝晒色。
 */

import { theme as antdThemeApi, type ThemeConfig } from 'antd';

/** 记录纸亮色：与 record-paper.css 的 :root 一致。 */
const LIGHT = {
  bg: '#f2eee4',
  surface: '#eae4d6',
  head: '#e9e3d5',
  ink: '#1d2a2c',
  muted: '#5e6f70',
  line: '#d2cab6',
  lineStrong: '#b4aa94',
  seal: '#a4472f',
  blue: '#2f5c6a',
};

/** 记录纸暗色（暗房）：与 record-paper.css 的 html[data-theme='dark'] 一致。 */
const DARK = {
  bg: '#1a1d1b',
  surface: '#242824',
  head: '#202420',
  ink: '#ece7d9',
  muted: '#a3aca2',
  line: '#3b433d',
  lineStrong: '#596259',
  seal: '#d08063',
  blue: '#9dbcc0',
};

export type PaperTheme = 'light' | 'dark';

/** 造一套基于记录纸的 antd theme。dark 走 antd 自带暗色算法，保证内置组件也翻转。 */
export function buildAntdTheme(mode: PaperTheme): ThemeConfig {
  const c = mode === 'dark' ? DARK : LIGHT;
  return {
    algorithm: mode === 'dark' ? antdThemeApi.darkAlgorithm : antdThemeApi.defaultAlgorithm,
    token: {
      colorPrimary: c.seal,
      colorSuccess: '#4f7d5f',
      colorWarning: '#a9803a',
      colorError: '#c2410c',
      colorInfo: c.blue,
      colorText: c.ink,
      colorTextSecondary: c.muted,
      colorTextTertiary: c.muted,
      colorTextQuaternary: c.muted,
      colorBorder: c.line,
      colorBorderSecondary: c.line,
      colorBgLayout: c.bg,
      colorBgContainer: c.surface,
      colorBgElevated: c.surface,
      colorBgContainerDisabled: c.head,
      colorFillSecondary: c.head,
      colorFillTertiary: c.head,
      colorFillQuaternary: c.head,
      borderRadius: 8,
      fontFamily:
        '"Source Sans 3", "Noto Sans SC", "Source Han Sans SC", "PingFang SC", "Microsoft YaHei", sans-serif',
      fontFamilyCode: '"IBM Plex Mono", "Noto Sans SC", ui-monospace, monospace',
      controlHeight: 36,
      lineWidth: 1,
      // 暗色下 antd 默认的禁用态文字太淡，抬到能看清
      colorTextDisabled: mode === 'dark' ? 'rgba(236,231,217,0.42)' : 'rgba(29,42,44,0.42)',
    },
    components: {
      Button: { primaryShadow: 'none', defaultShadow: 'none', borderRadius: 8, paddingInline: 16 },
      Layout: { siderBg: c.head, headerBg: c.surface, bodyBg: c.bg },
      Menu: {
        darkItemBg: c.head,
        darkItemColor: c.muted,
        darkItemSelectedBg: 'transparent',
        darkItemSelectedColor: c.ink,
      },
      Table: { headerBg: c.head },
      Card: { headerBg: c.head, headerFontSize: 14 },
      Steps: {
        titleLineHeight: 22,
        colorText: c.ink,
        colorTextDescription: c.muted,
        navArrowColor: c.muted,
      },
      Collapse: { headerBg: 'transparent', contentBg: 'transparent' },
      Segmented: {
        itemSelectedBg: c.ink,
        itemSelectedColor: c.bg,
        itemColor: c.muted,
        trackBg: c.head,
      },
      Divider: {},
      Empty: { colorTextDescription: c.muted },
      Tour: { colorBgContainer: c.surface },
      Tabs: { itemColor: c.muted, itemSelectedColor: c.ink, inkBarColor: c.seal },
      Descriptions: { labelBg: c.head, labelColor: c.muted, titleColor: c.ink },
      Alert: { colorBgContainer: c.surface },
      Tag: { defaultBg: c.head, defaultColor: c.muted },
    },
  };
}

/** 首屏脚本写入的 data-theme；SSR/测试环境退回亮色。 */
export function readPaperTheme(): PaperTheme {
  if (typeof document === 'undefined') return 'light';
  const t = document.documentElement.dataset.theme;
  return t === 'dark' ? 'dark' : 'light';
}
