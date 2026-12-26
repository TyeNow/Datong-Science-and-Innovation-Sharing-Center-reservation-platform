import { Button, Empty, Spin } from 'antd';
import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { V2Head } from '../v2/V2Kit';
import { activitiesApi, type ActivityNotice } from '../../services/activities';
import { formatDateTime } from '../../lib/format';

/** 教师「活动与比赛」：查看面向老师的活动通知（只读）。 */
export function TeacherActivitiesPage() {
  const nav = useNavigate();
  const [items, setItems] = useState<ActivityNotice[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const data = await activitiesApi.list({ page: 1, limit: 50 });
      setItems(data.items);
      setError('');
    } catch (e) {
      setError(e instanceof Error ? e.message : '活动列表加载失败');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  return (
    <div className="stack">
      <V2Head
        eyebrow="活动与比赛"
        title="活动与比赛"
        desc="查看面向老师的活动通知。参赛提交由学生在活动页完成。"
      />
      {error ? <div className="v2-notice v2-notice--amber">{error}</div> : null}
      <Spin spinning={loading}>
        <div className="an-list">
          {items.length === 0 && !loading ? <Empty description="暂无活动通知" /> : null}
          {items.map((n) => (
            <article className="an-list-card" key={n.id}>
              <div className="an-list-card-head">
                <h3>{n.title}</h3>
              </div>
              <p className="muted">
                {n.deadline_at ? `截止 ${formatDateTime(n.deadline_at)}` : '时间不限'}
                {' · '}已提交作品 {n.submitted_count} 个
              </p>
              <Button size="small" onClick={() => nav(`/teacher/activities/${n.id}`)}>查看详情</Button>
            </article>
          ))}
        </div>
      </Spin>
    </div>
  );
}
