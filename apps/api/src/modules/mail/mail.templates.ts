/**
 * V2.1 · 邮件模板
 *
 * 写给学校场景的文案，遵循两条原则：
 * 1. **说清"要做什么"**：老师收到邮件要知道去哪儿处理，别只写"您有一条新消息"。
 * 2. **信息密度适中**：手机上看邮件的场景很多，正文超过 5 行就该折叠成链接。
 *
 * 所有用户可控内容（姓名、课题标题等）都做 HTML 转义，
 * 否则一个叫 <script> 的课题名就能在老师邮箱里执行脚本。
 */

export function escapeHtml(input: unknown): string {
  return String(input ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/** 邮件外壳：统一的页眉页脚与按钮样式。 */
function shell(title: string, bodyHtml: string, siteUrl: string, cta?: { text: string; url: string }) {
  return `<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${escapeHtml(title)}</title></head>
<body style="margin:0;padding:0;background:#f4f6fa;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI','PingFang SC','Microsoft YaHei',sans-serif;color:#1f2430;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f4f6fa;padding:24px 12px;">
<tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border-radius:14px;overflow:hidden;box-shadow:0 2px 14px rgba(31,36,48,.06);">
  <tr><td style="background:linear-gradient(135deg,#1e5ea8,#2f86d6);padding:22px 26px;color:#fff;">
    <div style="font-size:15px;letter-spacing:.5px;opacity:.85;">成都二十中 · 高中教育技术保障中心</div>
    <div style="font-size:19px;font-weight:600;margin-top:4px;">${escapeHtml(title)}</div>
  </td></tr>
  <tr><td style="padding:24px 26px;font-size:14px;line-height:1.75;">
${bodyHtml}
${
  cta
    ? `<div style="margin:22px 0 4px;"><a href="${escapeHtml(cta.url)}" style="display:inline-block;background:#1e5ea8;color:#fff;text-decoration:none;padding:11px 22px;border-radius:8px;font-size:14px;font-weight:500;">${escapeHtml(cta.text)}</a></div>
       <div style="margin-top:10px;font-size:12px;color:#8b93a3;word-break:break-all;">${escapeHtml(cta.url)}</div>`
    : ""
}
  </td></tr>
  <tr><td style="padding:16px 26px 22px;border-top:1px solid #eef1f5;font-size:12px;color:#9aa1af;line-height:1.7;">
    本邮件由科创共享中心平台自动发送，请勿直接回复。<br>
    如不希望收到此类通知，可在「账号设置 → 邮件通知」中关闭。
  </td></tr>
</table>
</td></tr></table>
</body></html>`;
}

/** 管理员待审提醒（预约 / 自主实验 / 共建）。 */
export function adminPendingMail(input: {
  kind: "预约" | "自主实验" | "共建";
  applicant: string;
  detail: string;
  siteUrl: string;
}): { subject: string; html: string } {
  const subject = `【待审核】${input.applicant} 提交了${input.kind}申请`;
  const body = `
    <p style="margin:0 0 14px;">${escapeHtml(input.applicant)} 提交了一份${escapeHtml(input.kind)}申请，等待您审核。</p>
    <div style="background:#f7f9fc;border-left:3px solid #1e5ea8;padding:12px 14px;border-radius:0 6px 6px 0;font-size:13px;color:#3c4453;line-height:1.7;">
      ${escapeHtml(input.detail)}
    </div>
    <p style="margin:16px 0 0;font-size:13px;color:#6b7383;">请在管理员后台的「预约审核 / 申请审核」中处理。</p>`;
  return {
    subject,
    html: shell("有新的待审核事项", body, input.siteUrl, {
      text: "去处理",
      url: `${input.siteUrl}/admin/reservations`,
    }),
  };
}

/** 审核结果通知（通过 / 驳回），发给申请人。 */
export function reviewResultMail(input: {
  kind: "预约" | "自主实验" | "注册";
  applicant: string;
  approved: boolean;
  detail: string;
  siteUrl: string;
}): { subject: string; html: string } {
  const subject = input.approved
    ? `【已通过】你的${input.kind}申请已通过`
    : `【未通过】你的${input.kind}申请未通过`;
  const color = input.approved ? "#0f8a5f" : "#c2410c";
  const badge = input.approved ? "审核通过" : "审核未通过";
  const body = `
    <p style="margin:0 0 14px;">你好，${escapeHtml(input.applicant)}：</p>
    <div style="display:inline-block;background:${color};color:#fff;padding:4px 12px;border-radius:20px;font-size:12px;font-weight:500;">${badge}</div>
    <div style="background:#f7f9fc;border-left:3px solid ${color};padding:12px 14px;border-radius:0 6px 6px 0;font-size:13px;color:#3c4453;line-height:1.7;margin-top:14px;">
      ${escapeHtml(input.detail)}
    </div>
    ${
      input.approved
        ? `<p style="margin:16px 0 0;font-size:13px;color:#6b7383;">请按时到实验室，并携带必要的实验材料。</p>`
        : ""
    }`;
  return {
    subject,
    html: shell(subject.replace(/^【.*?】/, ""), body, input.siteUrl, {
      text: "查看详情",
      url: `${input.siteUrl}/login`,
    }),
  };
}

/** 实验会话开始提醒（预约当天 / 签到提醒）。 */
export function sessionReminderMail(input: {
  student: string;
  labName: string;
  sessionDate: string;
  periods: string;
  siteUrl: string;
}): { subject: string; html: string } {
  const subject = `【实验提醒】${input.sessionDate} ${input.labName}`;
  const body = `
    <p style="margin:0 0 14px;">你好，${escapeHtml(input.student)}：</p>
    <p style="margin:0 0 10px;font-size:13px;color:#6b7383;">你的实验会话即将开始，请确认以下信息：</p>
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="font-size:13px;border-collapse:collapse;">
      <tr><td style="padding:8px 0;color:#8b93a3;width:80px;">实验室</td><td style="padding:8px 0;font-weight:500;">${escapeHtml(input.labName)}</td></tr>
      <tr><td style="padding:8px 0;color:#8b93a3;">日期</td><td style="padding:8px 0;font-weight:500;">${escapeHtml(input.sessionDate)}</td></tr>
      <tr><td style="padding:8px 0;color:#8b93a3;">节次</td><td style="padding:8px 0;font-weight:500;">${escapeHtml(input.periods)}</td></tr>
    </table>
    <p style="margin:16px 0 0;font-size:13px;color:#6b7383;">到实验室后，请在「实验会话」面板扫码签到。</p>`;
  return {
    subject,
    html: shell("实验会话提醒", body, input.siteUrl, {
      text: "查看我的会话",
      url: `${input.siteUrl}/admin/v2/hub?tab=session`,
    }),
  };
}

/** 家长简报（学期成长报告）——发给家长订阅地址。 */
export function digestMail(input: {
  student: string;
  period: string;
  highlights: string[];
  siteUrl: string;
  digestUrl: string;
}): { subject: string; html: string } {
  const subject = `【成长简报】${input.student} ${input.period} 成长记录`;
  const items = input.highlights.length
    ? input.highlights
        .map(
          (h) =>
            `<li style="margin:0 0 8px;line-height:1.7;">${escapeHtml(h)}</li>`,
        )
        .join("")
    : `<li style="margin:0 0 8px;color:#8b93a3;">本阶段暂无记录。</li>`;
  const body = `
    <p style="margin:0 0 14px;">${escapeHtml(input.period)} 的成长简报已生成，记录了孩子的课堂实验与作品进展。</p>
    <ul style="margin:0;padding-left:20px;font-size:13px;color:#3c4453;">
      ${items}
    </ul>
    <p style="margin:16px 0 0;font-size:13px;color:#6b7383;">本简报只呈现孩子自己的成长轨迹，不含任何横向比较。</p>`;
  return {
    subject,
    html: shell("孩子的成长简报", body, input.siteUrl, {
      text: "查看完整简报",
      url: input.digestUrl,
    }),
  };
}

/** 邮箱绑定验证码。 */
export function verifyCodeMail(input: {
  email: string;
  code: string;
  siteUrl: string;
}): { subject: string; html: string } {
  const subject = "【验证码】科创共享中心邮箱绑定";
  const body = `
    <p style="margin:0 0 16px;">你正在绑定科创共享中心平台的邮箱通知地址：</p>
    <div style="background:#f7f9fc;padding:14px;border-radius:8px;text-align:center;margin-bottom:18px;">
      <span style="font-size:13px;color:#8b93a3;">${escapeHtml(input.email)}</span>
    </div>
    <p style="margin:0 0 8px;font-size:13px;color:#6b7383;">验证码（10 分钟内有效）：</p>
    <div style="font-size:32px;font-weight:600;letter-spacing:6px;text-align:center;background:#f7f9fc;padding:16px;border-radius:8px;color:#1e5ea8;">${escapeHtml(input.code)}</div>
    <p style="margin:16px 0 0;font-size:12px;color:#9aa1af;">如果这不是你本人的操作，忽略这封邮件即可。</p>`;
  return { subject, html: shell("邮箱绑定验证码", body, input.siteUrl) };
}

/** 通用兜底模板。 */
export function genericMail(input: {
  title: string;
  lines: string[];
  siteUrl: string;
}): { subject: string; html: string } {
  const body = input.lines
    .map((l) => `<p style="margin:0 0 10px;line-height:1.7;">${escapeHtml(l)}</p>`)
    .join("");
  return {
    subject: input.title,
    html: shell(input.title, body, input.siteUrl, {
      text: "前往平台",
      url: input.siteUrl,
    }),
  };
}

/**
 * V2.2 · 成果删除申请审核结果邮件。
 * 单独一个模板而不是复用 reviewResultMail：删除申请不是「预约通过/驳回」，
 * 通过后成果是进回收站（可恢复），文案必须说清，否则家长会以为成果被永久删除。
 */
export function showcaseDeletionMail(input: {
  applicant: string;
  showcaseTitle: string;
  approved: boolean;
  detail: string;
  siteUrl: string;
}): { subject: string; html: string } {
  const subject = input.approved
    ? `【已通过】成果删除申请已通过：${input.showcaseTitle}`
    : `【未通过】成果删除申请未通过：${input.showcaseTitle}`;
  const color = input.approved ? "#c2410c" : "#0f8a5f";
  const badge = input.approved ? "已通过删除" : "未通过删除";
  const body = `
    <p style="margin:0 0 14px;">你好，${escapeHtml(input.applicant)}：</p>
    <div style="display:inline-block;background:${color};color:#fff;padding:4px 12px;border-radius:20px;font-size:12px;font-weight:500;">${badge}</div>
    <div style="background:#f7f9fc;border-left:3px solid ${color};padding:12px 14px;border-radius:0 6px 6px 0;font-size:13px;color:#3c4453;line-height:1.7;margin-top:14px;">
      成果：${escapeHtml(input.showcaseTitle)}<br />
      ${escapeHtml(input.detail)}
    </div>
    ${
      input.approved
        ? `<p style="margin:16px 0 0;font-size:13px;color:#6b7383;">成果已移入回收站，管理员可随时恢复，不会被永久删除。</p>`
        : `<p style="margin:16px 0 0;font-size:13px;color:#6b7383;">成果继续正常展示；如需再次申请，可在成果页重新提交。</p>`
    }`;
  return {
    subject,
    html: shell(subject.replace(/^【.*?】/, ""), body, input.siteUrl, {
      text: "查看详情",
      url: `${input.siteUrl}/login`,
    }),
  };
}
