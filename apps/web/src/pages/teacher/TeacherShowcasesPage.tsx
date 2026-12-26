import { ShowcaseReviewPanel } from '../v2/hub/ShowcaseReviewPanel';
import { V2Head } from '../v2/V2Kit';

/**
 * V2.6.5 · 教师「成果」页
 *
 * 成果这件事有三个角色三种视角，摆在同一个页面里：
 *  - 学生 —— 自己发布、在「我的成果」里申请公开；
 *  - 教师 —— 给本班学生记成果、审核他们的公开申请；
 *  - 管理员 —— 记给任意学生、审核全校的公开申请。
 *
 * 这一页是教师的那一份。与管理员的区别只有一个：后端按 teacher_classes
 * 把它锁在本班范围内，所以这里的「新建成果」只能选本班学生。
 */
export function TeacherShowcasesPage() {
  return (
    <div className="stack">
      <V2Head
        eyebrow="成果"
        title="成果"
        desc="给本班学生记录成果，审核他们「申请公开」的请求。归属学生的成果只出现在那个学生的「我的成果」里，要不要公开由学生申请、你定档。"
      />
      <ShowcaseReviewPanel role="teacher" />
    </div>
  );
}
