import { V2Head } from '../v2/V2Kit';

/**
 * 教师端 · 活动通知页
 *
 * 转发区教科院「人工智能教育教学案例作品征集评选」通知，供本校教师查看与下载材料。
 * 关键边界：正式报送在金牛智慧教育云平台完成，本页只做校内通知与材料下载，
 * 不接报名接口，避免老师误以为在本平台报名即完成报送。
 */
const FORM_URL = '/activity/ai-case-2026/申报表.docx';
const NOTICE_URL = '/activity/ai-case-2026/征集通知.pdf';
const OFFICIAL_SITE = 'https://smartedu.jnei.cn';

const DIRECTIONS = [
  {
    title: '交互教学课件',
    desc: '用人工智能制作交互式课件、学科演示工具，把抽象概念、微观过程或复杂原理变成可观察、可操作的内容。',
  },
  {
    title: '教学资源工具',
    desc: '围绕学科教学、项目化学习、人工智能教育，用轻量化应用支撑资料整理、教学设计、任务规划与资源配置。',
  },
  {
    title: '教研及管理工具',
    desc: '依据课程标准与授权资料，辅助教研整理、课堂观察、听评课、命题分析、教学反思与自主学习等。',
  },
];

const MATERIALS = [
  {
    name: '案例作品',
    detail:
      '原则上离线可运行：单个自包含 HTML，或 HTML 加配套素材打包为压缩文件，主文件命名 index.html、素材用相对路径，双击即可运行。确需联网的提供公开免登录链接（需登录则附账号密码）。',
  },
  {
    name: '作品演示视频',
    detail:
      '5 分钟以内 MP4，画面清晰、声音清楚，建议配解说与字幕，按「解决的问题—搭建配置—实景演示—实际成效」顺序呈现。',
  },
  {
    name: '作品申报表（附件 2）',
    detail:
      '文字 1500 字以内，配图 3—5 张且须含操作过程截图，完整体现人工智能辅助开发过程。需提交可编辑电子版与盖章扫描件。',
  },
];

export function TeacherActivityNoticePage() {
  return (
    <div className="stack activity-notice">
      <V2Head
        eyebrow="活动通知"
        title="人工智能教育教学案例作品征集评选"
        desc="成都市金牛区教育科学研究院面向全区中小学教师、教研员与教育管理人员征集人工智能教育教学案例作品。本页汇总通知要点与申报材料，供本校教师查看和下载。"
      />

      <div className="v2-notice v2-notice--amber" role="status">
        <strong>报送渠道与时间：</strong>
        正式报送请登录金牛智慧教育云平台（{OFFICIAL_SITE}），
        依次进入「资源应用 → 展评中心 → 赛事活动 → 金牛区 2026 年中小学教师人工智能教育教学案例作品征集评选」，
        在线上传三项材料。<strong>截止 2026 年 11 月 30 日（星期一）17:00</strong>。
        本页仅作校内通知与材料下载，在此查看或下载不等于完成报送。
      </div>

      <section className="an-panel">
        <h2>申报材料下载</h2>
        <p className="muted">下载后按通知要求填写，可编辑电子版与盖章扫描件均需在官方平台上传。</p>
        <div className="an-downloads">
          <a className="an-download" href={FORM_URL} download>
            <span className="an-download-icon" aria-hidden="true">表</span>
            <span className="an-download-body">
              <strong>人工智能教育教学案例作品申报表</strong>
              <span className="muted">附件 2 · Word 文档（.docx）· 可编辑</span>
            </span>
            <span className="an-download-action">下载</span>
          </a>
          <a className="an-download" href={NOTICE_URL} download>
            <span className="an-download-icon an-download-icon--pdf" aria-hidden="true">知</span>
            <span className="an-download-body">
              <strong>关于组织征集评选的通知</strong>
              <span className="muted">通知原文 · PDF · 含时间安排与报送方式</span>
            </span>
            <span className="an-download-action">下载</span>
          </a>
        </div>
      </section>

      <section className="an-panel">
        <h2>征集方向</h2>
        <p className="muted">申报作品限选一个方向。单纯由人工智能生成的教学设计、课件、图片、视频等非应用类作品不在征集范围。</p>
        <div className="an-grid">
          {DIRECTIONS.map((item) => (
            <article className="an-card" key={item.title}>
              <h3>{item.title}</h3>
              <p>{item.desc}</p>
            </article>
          ))}
        </div>
      </section>

      <section className="an-panel">
        <h2>需提交的三项材料</h2>
        <ol className="an-list">
          {MATERIALS.map((item) => (
            <li key={item.name}>
              <strong>{item.name}</strong>
              <p>{item.detail}</p>
            </li>
          ))}
        </ol>
      </section>

      <section className="an-panel">
        <h2>申报要求</h2>
        <ul className="an-list an-list--plain">
          <li>作品须为本人或团队真实原创，已在教育教学中实际应用并取得实效，无知识产权争议。</li>
          <li>遵守个人信息保护、未成年人网络保护及中小学生生成式人工智能使用相关规定；严禁输入学生姓名、身份证号、成绩、未公开试题等敏感信息，涉及学生肖像、声音、作品的须取得监护人知情同意并脱敏。</li>
          <li>每个作品作者不超过 3 人，每人只能申报一项，每个作品只能申报一个方向。</li>
          <li>评审坚持安全合规一票否决；存在数据安全、学生隐私、意识形态、内容导向等问题的作品直接取消资格。</li>
          <li>凡参与活动的作者，视为同意主办方对作品拥有非营利性宣传推广使用权；活动不收取任何费用。</li>
        </ul>
      </section>

      <section className="an-panel">
        <h2>咨询方式</h2>
        <p>联系人：钟志刚，联系电话：18980406538</p>
        <p className="muted">未尽事宜请与成都市金牛区教育科学研究院联系。</p>
      </section>
    </div>
  );
}
