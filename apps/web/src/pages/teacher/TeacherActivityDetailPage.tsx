import { Button, Empty, Spin } from 'antd';
import { useCallback, useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { RichTextView } from '../../components/RichTextView';
import { V2Head } from '../v2/V2Kit';
import { activitiesApi, noticeAttachmentUrl, type ActivityNotice } from '../../services/activities';
import { formatDateTime } from '../../lib/format';

/** 教师活动详情：只读查看通知正文与参赛表格，教师不提交参赛信息。 */
export function TeacherActivityDetailPage() {
  const { id = '' } = useParams();
  const nav = useNavigate();
  const [notice, setNotice] = useState<ActivityNotice | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setNotice(await activitiesApi.detail(id));
      setError('');
    } catch (e) {
      setError(e instanceof Error ? e.message : '活动详情加载失败');
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => { void load(); }, [load]);

  if (loading) return <div className="stack"><Spin spinning /></div>;
  if (error || !notice) return <div className="stack"><Empty description={error || '活动不存在'} /></div>;

  return (
    <div className="stack">
      <V2Head
        eyebrow="活动与比赛"
        title={notice.title}
        desc={notice.deadline_at ? `截止 ${formatDateTime(notice.deadline_at)}` : '时间不限'}
      />
      <section className="an-panel">
        <h2>活动说明</h2>
        <RichTextView html={notice.content} className="blog-rich" />
      </section>
      {notice.attachments.length > 0 ? (
        <section className="an-panel">
          <h2>参赛表格</h2>
          <ul className="an-form-files">
            {notice.attachments.map((k) => (
              <li key={k}>
                <a href={noticeAttachmentUrl(notice.id, k)} target="_blank" rel="noreferrer">下载参赛表格</a>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      <Button onClick={() => nav('/teacher/activities')}>返回列表</Button>
    </div>
  );
}
