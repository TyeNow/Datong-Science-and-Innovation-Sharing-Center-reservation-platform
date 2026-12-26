import { ShowcaseReviewPanel } from './hub/ShowcaseReviewPanel';
import { V2Head } from './V2Kit';

/**
 * V2.6.4 · 学生成果审核页（教师 / 管理员）
 *
 * 教师看到的是本班学生的成果与公开申请，管理员看到全部。
 * 成长工作台里的「我的成果」面板复用同一个组件，这里是独立入口。
 */
export function StudentShowcasesReviewPage(props: { role: string }) {
  return (
    <div className="stack">
      <V2Head
        eyebrow="V2.6.4 · 成果公开审核"
        title="学生成果"
        desc={
          props.role === 'teacher'
            ? '本班学生的成果与公开申请：可以查看全部成果，也可以审核他们「申请公开」的请求。'
            : '全校学生的成果与公开申请：支持按班级、申请状态、可见性与关键词筛选。'
        }
      />
      <ShowcaseReviewPanel role={props.role} />
    </div>
  );
}
