import { Button } from 'antd';
import { useEffect, useState } from 'react';
import { EmptyState } from '../../components/EmptyState';
import { LabImagesModal } from '../../components/LabImagesModal';
import { labsApi } from '../../services/resources';
import type { Lab } from '../../types/api';

/** 教师维护实验室实拍图；保存后公开主页立即展示。 */
export function TeacherLabsPage() {
  const [labs, setLabs] = useState<Lab[]>([]);
  const [editing, setEditing] = useState<Lab | null>(null);
  const [error, setError] = useState('');

  async function load() {
    try {
      const page = await labsApi.list({ page: 1, limit: 100 });
      setLabs(page.items);
      setError('');
    } catch {
      setError('实验室列表加载失败');
    }
  }

  useEffect(() => {
    void load();
  }, []);

  return (
    <div className="stack">
      <h1 className="page-title">实验室实拍图</h1>
      <p className="meta">
        教师与实验员都可以上传、排序和删除实验室照片。保存后访客在公开主页「实验室」区就能看到房间实景。
      </p>
      <div className="safety-note safety-note--compact" role="note">
        <span className="safety-note-icon" aria-hidden="true">
          !
        </span>
        <p>
          <strong>安全提示</strong>
          实验室涉及危化品等安全隐患，须在教师或实验员指导下按规程使用；拍摄实拍图时请勿违反现场安全要求。
        </p>
      </div>
      {error ? (
        <EmptyState text={error} action={{ label: '重新加载', onClick: () => void load() }} />
      ) : labs.length === 0 ? (
        <EmptyState text="暂无可维护的实验室。" />
      ) : (
        <div className="lab-photo-cards">
          {labs.map((lab) => (
            <article className="surface lab-photo-card" key={lab.id}>
              {lab.images?.[0] ? (
                <img className="lab-photo-card-img" src={lab.images[0]} alt={`${lab.name} 实拍`} loading="lazy" />
              ) : (
                <div className="lab-photo-placeholder">暂无实拍图</div>
              )}
              <div className="lab-photo-card-body">
                <span className="mono meta">{lab.room_code}</span>
                <strong>{lab.name}</strong>
                <span className="meta">{(lab.images?.length ?? 0)} 张照片</span>
                <Button className="touch" size="small" onClick={() => setEditing(lab)}>
                  管理实拍图
                </Button>
              </div>
            </article>
          ))}
        </div>
      )}
      <LabImagesModal
        open={Boolean(editing)}
        lab={editing}
        onClose={() => setEditing(null)}
        onOk={() => void load()}
      />
    </div>
  );
}
