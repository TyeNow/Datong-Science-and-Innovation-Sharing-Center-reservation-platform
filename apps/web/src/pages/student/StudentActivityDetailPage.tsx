import { Button, Empty, Input, Spin, Tag, message } from 'antd';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useParams } from 'react-router-dom';
import { RichTextView } from '../../components/RichTextView';
import { V2Head } from '../v2/V2Kit';
import {
  activitiesApi,
  noticeAttachmentUrl,
  type ActivityNotice,
  type SubmitBody,
} from '../../services/activities';
import { uploadsApi } from '../../services/resources';
import { formatDateTime } from '../../lib/format';

type FormState = SubmitBody & { attachments: string[] };

const emptySubmit: FormState = {
  work_title: '',
  direction: '',
  description: '',
  contact: '',
  attachments: [],
};

/** 学生「活动与比赛」详情：富文本通知 + 参赛表格下载 + 内嵌提交表单。 */
export function StudentActivityDetailPage() {
  const { id = '' } = useParams();
  const [notice, setNotice] = useState<ActivityNotice | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [form, setForm] = useState<FormState>(emptySubmit);
  const [submitting, setSubmitting] = useState(false);
  const [uploading, setUploading] = useState(false);
  const inFlight = useRef(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const data = await activitiesApi.detail(id);
      setNotice(data);
      if (data.mine) {
        setForm({
          work_title: data.mine.work_title,
          direction: data.mine.direction,
          description: data.mine.description,
          contact: data.mine.contact ?? '',
          attachments: data.mine.attachments,
        });
      }
      setError('');
    } catch (e) {
      setError(e instanceof Error ? e.message : '活动详情加载失败');
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => { void load(); }, [load]);

  async function submit() {
    if (inFlight.current) return;
    if (!form.work_title.trim() || !form.direction.trim() || !form.description.trim()) {
      message.error('请填写作品名称、参赛方向与作品说明');
      return;
    }
    inFlight.current = true;
    setSubmitting(true);
    try {
      if (notice?.mine) await activitiesApi.updateSubmission(id, form);
      else await activitiesApi.submit(id, form);
      message.success(notice?.mine ? '参赛信息已更新' : '参赛信息已提交');
      await load();
    } catch (e) {
      message.error(e instanceof Error ? e.message : '提交失败');
    } finally {
      inFlight.current = false;
      setSubmitting(false);
    }
  }

  async function removeSubmission() {
    try {
      await activitiesApi.removeSubmission(id);
      message.success('已删除提交，可重新提交');
      setForm(emptySubmit);
      await load();
    } catch (e) {
      message.error(e instanceof Error ? e.message : '删除失败');
    }
  }

  async function uploadFile(file: File) {
    setUploading(true);
    try {
      const res = await uploadsApi.upload(file);
      setForm((f) => ({ ...f, attachments: [...(f.attachments ?? []), res.storage_key] }));
      message.success('附件已上传');
    } catch (e) {
      message.error(e instanceof Error ? e.message : '上传失败');
    } finally {
      setUploading(false);
    }
    return false;
  }

  if (loading) return <div className="stack"><Spin spinning /></div>;
  if (error || !notice) return <div className="stack"><Empty description={error || '活动不存在'} /></div>;

  return (
    <div className="stack">
      <V2Head
        eyebrow="活动与比赛"
        title={notice.title}
        desc={
          notice.deadline_at
            ? `提交截止 ${formatDateTime(notice.deadline_at)}`
            : '提交时间不限'
        }
      />

      <div className="v2-notice v2-notice--blue">
        <Tag color={notice.can_submit ? 'success' : 'default'}>
          {notice.can_submit ? '可提交' : '当前不可提交'}
        </Tag>
        {' '}已提交作品 {notice.submitted_count} 个
      </div>

      <section className="an-panel">
        <h2>活动说明</h2>
        <RichTextView html={notice.content} className="blog-rich" />
      </section>

      {notice.attachments.length > 0 ? (
        <section className="an-panel">
          <h2>参赛表格下载</h2>
          <p className="muted">下载表格填写后，在下方提交时作为附件上传。</p>
          <ul className="an-form-files">
            {notice.attachments.map((k) => (
              <li key={k}>
                <a href={noticeAttachmentUrl(notice.id, k)} target="_blank" rel="noreferrer">
                  下载参赛表格
                </a>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <section className="an-panel">
        <h2>{notice.mine ? '编辑我的参赛信息' : '提交参赛信息'}</h2>
        {notice.can_submit ? (
          <div className="an-form">
            <label className="an-form-label">作品名称</label>
            <Input
              value={form.work_title}
              maxLength={200}
              onChange={(e) => setForm((f) => ({ ...f, work_title: e.target.value }))}
            />
            <label className="an-form-label">参赛方向</label>
            <Input
              value={form.direction}
              maxLength={120}
              onChange={(e) => setForm((f) => ({ ...f, direction: e.target.value }))}
              placeholder="如：交互教学课件"
            />
            <label className="an-form-label">作品说明</label>
            <Input.TextArea
              value={form.description}
              rows={6}
              onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))}
              placeholder="作品背景、工具与搭建、操作应用、创新点与成效"
            />
            <label className="an-form-label">联系方式（可选）</label>
            <Input
              value={form.contact ?? ''}
              maxLength={200}
              onChange={(e) => setForm((f) => ({ ...f, contact: e.target.value }))}
            />
            <label className="an-form-label">参赛附件</label>
            <SpaceWrap>
              <input
                type="file"
                accept=".doc,.docx,.pdf,.xls,.xlsx,image/*"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) void uploadFile(file);
                  e.target.value = '';
                }}
              />
              {uploading ? <Spin size="small" /> : null}
            </SpaceWrap>
            {form.attachments.length > 0 ? (
              <ul className="an-form-files">
                {form.attachments.map((k) => (
                  <li key={k}>
                    <span>{k}</span>
                    <Button
                      size="small"
                      type="link"
                      danger
                      onClick={() => setForm((f) => ({ ...f, attachments: f.attachments.filter((x) => x !== k) }))}
                    >
                      移除
                    </Button>
                  </li>
                ))}
              </ul>
            ) : null}
            <div className="an-form-actions">
              <Button type="primary" loading={submitting} disabled={submitting} onClick={() => void submit()}>
                {notice.mine ? '保存修改' : '提交参赛信息'}
              </Button>
              {notice.mine ? (
                <Button danger onClick={() => void removeSubmission()}>删除提交</Button>
              ) : null}
            </div>
          </div>
        ) : (
          <p className="muted">当前活动不可提交（未发布、已下架、不在可见范围或已过截止）。</p>
        )}
      </section>
    </div>
  );
}

/** 轻量换行容器，避免在表单里引整个 Space 造成额外体积。 */
function SpaceWrap(props: { children: React.ReactNode }) {
  return <div className="an-form-files-upload">{props.children}</div>;
}
