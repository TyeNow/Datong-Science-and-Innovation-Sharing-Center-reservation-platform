/**
 * 全站开发者署名。
 *
 * 点击跳转博客 www.ty2c.com，悬停提示与读屏描述统一为「跳转博客」。
 * 两种形态：
 *   pill   —— 首页 / 成果文章页 / 后台页脚的胶囊；
 *   inline —— v2 分享页的单行版权文字。
 *
 * 收成一个组件，避免以后新增页面时又漏掉一处静态文字。
 */

export const BLOG_URL = 'https://www.ty2c.com';

const linkProps = {
  href: BLOG_URL,
  target: '_blank',
  rel: 'noopener noreferrer',
  title: '跳转博客',
  'aria-label': '开发者 TyeNow，跳转博客',
} as const;

export function DeveloperCredit({ variant = 'pill' }: { variant?: 'pill' | 'inline' }) {
  const label = (
    <>
      开发者 <strong>TyeNow</strong>
    </>
  );

  if (variant === 'inline') {
    return (
      <span className="dev-credit-inline">
        <a {...linkProps}>{label}</a> · Copyright © 成都市第二十中学校
      </span>
    );
  }

  return (
    <a className="footer-dev" {...linkProps}>
      {label}
    </a>
  );
}
