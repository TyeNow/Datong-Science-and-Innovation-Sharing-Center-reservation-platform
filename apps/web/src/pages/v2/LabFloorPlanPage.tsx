import { Tag } from 'antd';
import { getUser } from '../../stores/session';
import { LabFloorPlanPanel, LabFloorPlanHistoryPanel } from './hub/LabFloorPlanPanel';

/**
 * V2.4 · 实验室实时占用平面图（独立页面）
 *
 * 原来挂在成长工作台的「记录线」里，但它是「实验室资源此刻的现状」，
 * 不是任何一位学生的成长证据，和课题档案、成长报告挤在同一排页签里
 * 会让值班老师找入口绕远路。现在改为侧边栏独立入口，学生仍可查看
 * 「有没有人」，快照回看依旧只对教师与管理员开放。
 */
export function LabFloorPlanPage() {
  const role = getUser()?.role ?? 'student';
  return (
    <div className="stack kc-enter">
      <div className="row" style={{ alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
        <h1 className="page-title" style={{ margin: 0 }}>实验室实时占用平面图</h1>
        <Tag color="blue">V2.4</Tag>
      </div>
      <p className="muted" style={{ marginTop: 4 }}>
        按楼层看哪间实验室现在有人、哪间空着；颜色只反映状态，不折算分数、不排名次。
        学生端只显示「有人 / 没人」，不显示当前使用人。
      </p>
      {role === 'admin' ? (
        <div className="safety-note safety-note--compact" role="note">
          <span className="safety-note-icon" aria-hidden="true">!</span>
          <p>
            <strong>直接设置状态</strong>
            点平面图上的格子，就能把这间实验室设为「开放预约 / 未开放 / 维护中」，
            或标一个带生效期的「即将使用」临时预留，不必再去「实验室与节次」翻表格。
            「维护中」和「未开放」会立即拦下新预约；使用中、待审核、空闲仍由当天预约自动判定。
          </p>
        </div>
      ) : null}
      <LabFloorPlanPanel />
      {role !== 'student' ? <LabFloorPlanHistoryPanel /> : null}
    </div>
  );
}
