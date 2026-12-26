import { MyShowcasePanel } from '../v2/hub/MyShowcasePanel';
import { V2Head } from '../v2/V2Kit';

/**
 * V2.6.4 · 学生「我的成果」独立页
 *
 * 学生的成果专属展示页：自己的全部成果（含未公开的），
 * 可以勾选申请公开、等老师或管理员审核，被驳回时直接看到原因。
 *
 * 与首页成果墙是两份数据 —— 那是管理员发布的公开成果，
 * 学生成果在审核通过前只出现在这里。
 */
export function StudentMyShowcasesPage() {
  return (
    <div className="stack">
      <V2Head
        eyebrow="V2.6.4 · 成果公开"
        title="我的成果"
        desc="你发布过的全部成果都在这里。勾选后申请公开，由本班老师或管理员审核；通过后才会按审核人指定的范围公开。"
      />
      <MyShowcasePanel />
    </div>
  );
}
