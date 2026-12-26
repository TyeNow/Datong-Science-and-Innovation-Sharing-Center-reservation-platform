import {
  SAFETY_NOTICE_DATE,
  SAFETY_NOTICE_FOOTER,
  SAFETY_NOTICE_INTRO,
  SAFETY_NOTICE_SECTIONS,
  SAFETY_NOTICE_VERSION,
} from '../constants/safety-notice';

/**
 * 安全须知正文。学生自主实验申请页与一体机报名弹窗共用，
 * 只保留一个内容源，避免两处文案各自维护后不一致。
 */
export function SafetyNoticeContent() {
  return (
    <div className="safety-notice">
      <p className="safety-notice-intro">{SAFETY_NOTICE_INTRO}</p>
      {SAFETY_NOTICE_SECTIONS.map((section) => (
        <section className="safety-notice-section" key={section.title}>
          <h4>{section.title}</h4>
          <ol>
            {section.items.map((text) => (
              <li key={text}>{text}</li>
            ))}
          </ol>
        </section>
      ))}
      <p className="safety-notice-footer">
        {SAFETY_NOTICE_FOOTER}（{SAFETY_NOTICE_VERSION} · {SAFETY_NOTICE_DATE}）
      </p>
    </div>
  );
}
