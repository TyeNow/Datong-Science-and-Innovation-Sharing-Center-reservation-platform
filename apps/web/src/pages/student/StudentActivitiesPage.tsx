import { Button, Empty, Input, Pagination, Spin, Tag } from 'antd';
import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { V2Head } from '../v2/V2Kit';
import { activitiesApi, type ActivityNotice } from '../../services/activities';
import { formatDateTime } from '../../lib/format';

/** 学生「活动与比赛」：查看可见的活动通知，进入详情提交参赛信息。 */
export function StudentActivitiesPage() {
  const nav = useNavigate();
  const [items, setItems] = useState<ActivityNotice[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [keyword, setKeyword] = useState('');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const data = await activitiesApi.list({ page, limit: 10, q: search || undefined });
      setItems(data.items);
      setTotal(data.total);
      setError('');
    } catch (e) {
      setError(e instanceof Error ? e.message : '活动列表加载失败');
    } finally {
      setLoading(false);
    }
  }, [page, search]);

  useEffect(() => { void load(); }, [load]);

  return (
    <div className="stack">
      <V2Head
        eyebrow="活动与比赛"
        title="活动与比赛"
        desc="浏览面向学生的活动与比赛通知，进入详情查看要求并提交参赛信息。"
      />
      <Input.Search
        allowClear
        placeholder="搜索活动"
        value={keyword}
        onChange={(e) => setKeyword(e.target.value)}
        onSearch={(v) => { setSearch(v); setPage(1); }}
        style={{ maxWidth: 320 }}
      />
      {error ? <div className="v2-notice v2-notice--amber">{error}</div> : null}
      <Spin spinning={loading}>
        <div className="an-list">
          {items.length === 0 && !loading ? <Empty description="暂无可参加的活动" /> : null}
          {items.map((n) => (
            <article className="an-list-card" key={n.id}>
              <div className="an-list-card-head">
                <h3>{n.title}</h3>
                <Tag color={n.can_submit ? 'success' : 'default'}>
                  {n.can_submit ? '可报名' : n.status === 'off_shelf' ? '已下架' : '查看'}
                </Tag>
              </div>
              <p className="muted">
                {n.deadline_at ? `提交截止 ${formatDateTime(n.deadline_at)}` : '提交时间不限'}
                {' · '}已提交作品 {n.submitted_count} 个
              </p>
              <Button size="small" type="primary" onClick={() => nav(`/student/activities/${n.id}`)}>
                查看详情
              </Button>
            </article>
          ))}
        </div>
      </Spin>
      <Pagination
        style={{ marginTop: 16, textAlign: 'right' }}
        current={page}
        total={total}
        pageSize={10}
        showSizeChanger={false}
        onChange={setPage}
      />
    </div>
  );
}
