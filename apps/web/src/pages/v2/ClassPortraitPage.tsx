import { Tag } from 'antd';
import { ClassPortraitPanel } from './hub/ClassPortraitPanel';

/**
 * V2.4 · 班级成长画像（独立页面）
 *
 * 这是班主任 / 年级组长的群体视角，不属于单个学生的成长档案，
 * 因此从成长工作台的「支撑线」中拆出，改为教师与管理员侧边栏独立入口。
 * 学生端没有该路由，访问会退回首页。
 *
 * 口径不变：不排榜、不给名次、不公布总分，只呈现分布与跟自己比的曲线。
 */
export function ClassPortraitPage() {
  return (
    <div className="stack kc-enter">
      <div className="row" style={{ alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
        <h1 className="page-title" style={{ margin: 0 }}>班级成长画像</h1>
        <Tag color="blue">V2.4</Tag>
      </div>
      <p className="muted" style={{ marginTop: 4 }}>
        看一个班整体的成长分布与曲线形状；不给总分、不排名次，不把学生横向比较成结论。
      </p>
      <ClassPortraitPanel />
    </div>
  );
}
