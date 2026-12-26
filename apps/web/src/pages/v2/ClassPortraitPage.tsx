import { Tag } from 'antd';
import { ClassPortraitPanel } from './hub/ClassPortraitPanel';

/**
 * V2.4 / V2.6.5 · 班级成长画像（独立页面）
 *
 * 群体视角，不属于单个学生的成长档案，因此从成长工作台拆成侧边栏独立入口。
 *
 * 三种视角：
 *  · 教师 / 管理员 —— 可以选班，看分布与曲线；
 *  · 学生 —— 只看自己班，班级固定不可选，逐人明细隐藏，只留班级聚合与自己的曲线。
 *    「我们班长成什么样」本来就是学生关心的问题，把入口藏着等于把功能作废。
 *
 * 口径不变：不排榜、不给名次、不公布总分，只呈现分布与跟自己比的曲线。
 */
export function ClassPortraitPage(props: { mode?: 'staff' | 'student' } = {}) {
  const isStudent = props.mode === 'student';
  return (
    <div className="stack kc-enter">
      <div className="row" style={{ alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
        <h1 className="page-title" style={{ margin: 0 }}>
          {isStudent ? '我们班的成长画像' : '班级成长画像'}
        </h1>
        <Tag color="blue">V2.4</Tag>
      </div>
      <p className="muted" style={{ marginTop: 4 }}>
        {isStudent
          ? '看自己班的整体分布与曲线形状；不给总分、不排名次，也看不到同班同学的逐人明细。'
          : '看一个班整体的成长分布与曲线形状；不给总分、不排名次，不把学生横向比较成结论。'}
      </p>
      <ClassPortraitPanel mode={isStudent ? 'student' : 'staff'} />
    </div>
  );
}
