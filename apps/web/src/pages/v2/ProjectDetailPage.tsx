import {
  Button,
  Collapse,
  Empty,
  Input,
  Modal,
  Select,
  Spin,
  Tag,
  Upload,
  message,
} from 'antd';
import { useCallback, useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import {
  ArrowLeftOutlined,
  DeleteOutlined,
  DownloadOutlined,
  EditOutlined,
  PlusOutlined,
  SolutionOutlined,
  StarOutlined,
  UploadOutlined,
} from '../../icons';
import { formatDate, formatDateTime } from '../../lib/format';
import { v2Api } from '../../services/v2';
import { getUser } from '../../stores/session';
import type {
  RecordFieldKey,
  V2ProjectDetail,
  V2RecordBody,
  V2RecordDetail,
  V2RubricDimension,
} from '../../types/v2';
import { LEVELS, LEVEL_TEXT, ROLE_TEXT, ROUND_TEXT, V2Head, V2Notice, v2Base } from './V2Kit';

const FIELDS: { key: RecordFieldKey; label: string; placeholder: string }[] = [
  { key: 'question', label: '问题', placeholder: '这次想弄清楚什么？' },
  { key: 'hypothesis', label: '假设', placeholder: '我猜……因为……，可以用什么来检验' },
  { key: 'plan', label: '方案与变量', placeholder: '步骤、自变量/因变量、控制条件、器材' },
  { key: 'failure_note', label: '失败笔记', placeholder: '哪里没成功、此路不通的做法与原因' },
  { key: 'iteration_note', label: '迭代记录', placeholder: '基于什么证据改了什么，改前改后差别' },
  { key: 'reflection', label: '反思', placeholder: '结论的边界、还有什么没解决' },
];

const EMPTY_RECORD: V2RecordBody = {
  question: '', hypothesis: '', plan: '', failure_note: '', iteration_note: '', reflection: '',
};

export function ProjectDetailPage() {
  const { id = '' } = useParams();
  const nav = useNavigate();
  const user = getUser();
  const isStudent = user?.role === 'student';
  const [project, setProject] = useState<V2ProjectDetail | null>(null);
  const [details, setDetails] = useState<Record<string, V2RecordDetail>>({});
  const [rubric, setRubric] = useState<V2RubricDimension[]>([]);
  const [loading, setLoading] = useState(false);
  const [recordModal, setRecordModal] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [recordForm, setRecordForm] = useState<V2RecordBody>(EMPTY_RECORD);
  const [saving, setSaving] = useState(false);
  const [scoreModal, setScoreModal] = useState<string | null>(null);
  const [scoreRole, setScoreRole] = useState('self');
  const [scoreRound, setScoreRound] = useState('process');
  const [scores, setScores] = useState<Record<string, string>>({});
  const [scoreComment, setScoreComment] = useState('');
  const [savingScore, setSavingScore] = useState(false);
  const [rubricOpen, setRubricOpen] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [p, r] = await Promise.all([v2Api.project(id), v2Api.rubrics()]);
      setProject(p);
      const published = r.items.find((x) => x.status === 'published') ?? r.items[0];
      setRubric((published?.dimensions as V2RubricDimension[]) ?? []);
      const pairs = await Promise.all(
        p.records.map(async (rec) => [rec.id, await v2Api.record(rec.id)] as const),
      );
      setDetails(Object.fromEntries(pairs));
    } catch (e) {
      message.error(e instanceof Error ? e.message : '课题加载失败');
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => { void load(); }, [load]);

  function openRecord(record?: V2RecordDetail) {
    setEditingId(record?.id ?? null);
    setRecordForm(record ? {
      question: record.question ?? '', hypothesis: record.hypothesis ?? '',
      plan: record.plan ?? '', failure_note: record.failure_note ?? '',
      iteration_note: record.iteration_note ?? '', reflection: record.reflection ?? '',
    } : EMPTY_RECORD);
    setRecordModal(true);
  }

  async function saveRecord() {
    const body = Object.fromEntries(
      Object.entries(recordForm).map(([k, v]) => [k, (v ?? '').trim()]),
    ) as V2RecordBody;
    if (!Object.values(body).some(Boolean)) {
      message.warning('至少填写一项内容');
      return;
    }
    setSaving(true);
    try {
      if (editingId) await v2Api.updateRecord(editingId, body);
      else await v2Api.createRecord(id, body);
      message.success(editingId ? '档案已更新' : '新版本已记录');
      setRecordModal(false);
      await load();
    } catch (e) {
      message.error(e instanceof Error ? e.message : '保存失败');
    } finally {
      setSaving(false);
    }
  }

  function openScore(recordId: string) {
    setScoreModal(recordId);
    setScoreRole(isStudent ? 'self' : 'teacher');
    setScoreRound('process');
    setScores({});
    setScoreComment('');
  }

  async function saveScore() {
    if (!scoreModal) return;
    const picked = Object.fromEntries(Object.entries(scores).filter(([, v]) => v));
    if (Object.keys(picked).length === 0) {
      message.warning('请至少评价一个维度');
      return;
    }
    setSavingScore(true);
    try {
      await v2Api.createAssessment({
        record_id: scoreModal,
        assessor_role: scoreRole as 'teacher' | 'self' | 'peer',
        round: scoreRound as 'pre' | 'post' | 'process',
        dimension_scores: picked,
        comment: scoreComment.trim() || undefined,
      });
      message.success('评价已保存');
      setScoreModal(null);
      await load();
    } catch (e) {
      message.error(e instanceof Error ? e.message : '评价失败');
    } finally {
      setSavingScore(false);
    }
  }

  async function upload(recordId: string, file: File) {
    try {
      await v2Api.upload(recordId, file);
      message.success('附件已上传');
      await load();
    } catch (e) {
      message.error(e instanceof Error ? e.message : '上传失败');
    }
  }

  async function removeAttachment(attachmentId: string) {
    try {
      await v2Api.deleteAttachment(attachmentId);
      message.success('附件已删除');
      await load();
    } catch (e) {
      message.error(e instanceof Error ? e.message : '删除失败');
    }
  }

  return (
    <div className="v2-page">
      <div className="v2-back">
        <Button type="link" icon={<ArrowLeftOutlined />} onClick={() => nav(`${v2Base()}/v2/hub?tab=projects`)}>
          返回课题档案
        </Button>
      </div>
      <Spin spinning={loading}>
        <V2Head
          eyebrow="V2.0 · 课题档案"
          title={project?.title ?? '课题详情'}
          desc={project?.summary || '每一版实验记录都是一份过程证据；失败与迭代和成功同样重要。'}
          extra={<Button type="primary" icon={<PlusOutlined />} onClick={() => openRecord()}>新增档案版本</Button>}
        />
        <div className="v2-detail-meta">
          <span>学年 {project?.school_year ?? '—'}</span>
          <span>班级 {project?.class_name ?? '未分班'}</span>
          <span>负责人 {project?.owner_name ?? '—'}</span>
          <span>指导教师 {project?.advisor_name ?? '待指定'}</span>
          <span>{project?.records.length ?? 0} 个版本</span>
          <Button size="small" icon={<SolutionOutlined />} onClick={() => setRubricOpen(true)}>查看量规</Button>
        </div>
        <V2Notice>
          按<strong>创新思维评价量规 v0.1</strong> 的六个维度记录过程；评分由教师、自评、同伴三方并列呈现，不合成单一分数。
        </V2Notice>

        {project && project.records.length === 0 ? (
          <div className="v2-empty"><Empty description="还没有实验档案，点「新增档案版本」开始" /></div>
        ) : (
          <div className="v2-timeline">
            {project?.records.map((rec) => {
              const d = details[rec.id];
              return (
                <div key={rec.id} className="v2-record kc-fade-up">
                  <div className="v2-record-rail"><span>v{rec.version_no}</span></div>
                  <div className="v2-record-body">
                    <div className="v2-record-head">
                      <div>
                        <strong>第 {rec.version_no} 版实验档案</strong>
                        <span className="v2-record-date">{formatDateTime(rec.created_at)}</span>
                      </div>
                      <div className="v2-record-actions">
                        <Button size="small" icon={<EditOutlined />} onClick={() => openRecord(d ?? { ...rec, attachments: [], assessments: [] })}>编辑</Button>
                        <Button size="small" icon={<StarOutlined />} onClick={() => openScore(rec.id)}>评价</Button>
                        <Upload
                          showUploadList={false}
                          beforeUpload={(file) => { void upload(rec.id, file as File); return false; }}
                        >
                          <Button size="small" icon={<UploadOutlined />}>传附件</Button>
                        </Upload>
                      </div>
                    </div>

                    <div className="v2-field-grid">
                      {FIELDS.map((f) => {
                        const value = rec[f.key];
                        return value ? (
                          <div key={f.key} className={`v2-field ${f.key === 'failure_note' ? 'v2-field--warn' : ''}`}>
                            <span>{f.label}</span>
                            <p>{value}</p>
                          </div>
                        ) : null;
                      })}
                    </div>

                    {d?.attachments.length ? (
                      <div className="v2-attach-list">
                        {d.attachments.map((a) => (
                          <div key={a.id} className="v2-attach">
                            <span title={a.file_name}>{a.file_name}</span>
                            <small>{(a.size_bytes / 1024).toFixed(0)} KB · {formatDate(a.created_at)}</small>
                            <Button size="small" type="text" icon={<DownloadOutlined />} onClick={() => void v2Api.download(a)} />
                            <Button size="small" type="text" danger icon={<DeleteOutlined />} onClick={() => void removeAttachment(a.id)} />
                          </div>
                        ))}
                      </div>
                    ) : null}

                    {d?.assessments.length ? (
                      <div className="v2-assess-list">
                        {d.assessments.map((a) => (
                          <div key={a.id} className="v2-assess">
                            <Tag color={a.assessor_role === 'teacher' ? 'blue' : a.assessor_role === 'self' ? 'gold' : 'green'}>
                              {ROLE_TEXT[a.assessor_role] ?? a.assessor_role}
                            </Tag>
                            <span>{a.assessor_name} · {ROUND_TEXT[a.round] ?? a.round}</span>
                            <span className="v2-assess-dims">
                              {Object.entries(a.dimension_scores).map(([k, v]) => (
                                <em key={k}>{rubric.find((x) => x.key === k)?.label ?? k} {LEVEL_TEXT[v] ?? v}</em>
                              ))}
                            </span>
                            {a.comment ? <p>{a.comment}</p> : null}
                          </div>
                        ))}
                      </div>
                    ) : null}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </Spin>

      <Modal
        title={editingId ? '编辑实验档案' : '新增档案版本'}
        open={recordModal}
        onCancel={() => setRecordModal(false)}
        onOk={() => void saveRecord()}
        okText="保存"
        confirmLoading={saving}
        width={720}
        destroyOnHidden
      >
        <div className="v2-form">
          {FIELDS.map((f) => (
            <div key={f.key}>
              <label>{f.label}</label>
              <Input.TextArea
                rows={f.key === 'plan' ? 4 : 2}
                maxLength={f.key === 'plan' ? 8000 : 4000}
                placeholder={f.placeholder}
                value={recordForm[f.key] ?? ''}
                onChange={(e) => setRecordForm({ ...recordForm, [f.key]: e.target.value })}
              />
            </div>
          ))}
        </div>
      </Modal>

      <Modal
        title="按量规评价"
        open={!!scoreModal}
        onCancel={() => setScoreModal(null)}
        onOk={() => void saveScore()}
        okText="提交评价"
        confirmLoading={savingScore}
        width={640}
        destroyOnHidden
      >
        <div className="v2-form">
          <div className="v2-form-row">
            <div>
              <label>评价身份</label>
              <Select
                value={scoreRole}
                onChange={setScoreRole}
                style={{ width: '100%' }}
                options={isStudent
                  ? [{ value: 'self', label: '学生自评' }, { value: 'peer', label: '同伴互评' }]
                  : [{ value: 'teacher', label: '教师评价' }]}
              />
            </div>
            <div>
              <label>轮次</label>
              <Select
                value={scoreRound}
                onChange={setScoreRound}
                style={{ width: '100%' }}
                options={[
                  { value: 'process', label: '过程性' },
                  { value: 'pre', label: '前测' },
                  { value: 'post', label: '后测' },
                ]}
              />
            </div>
          </div>
          <label>维度等级（可只评有证据的维度）</label>
          {rubric.map((d) => (
            <div key={d.key} className="v2-score-row">
              <span title={d.what}>{d.label}</span>
              <Select
                allowClear
                placeholder="未评价"
                value={scores[d.key] || undefined}
                onChange={(v) => setScores({ ...scores, [d.key]: v ?? '' })}
                style={{ width: 150 }}
                options={LEVELS.map((l) => ({ value: l, label: `${l} ${LEVEL_TEXT[l]}` }))}
              />
            </div>
          ))}
          <label>评语</label>
          <Input.TextArea
            rows={3}
            maxLength={2000}
            placeholder="写明依据的具体证据，避免只给等级"
            value={scoreComment}
            onChange={(e) => setScoreComment(e.target.value)}
          />
        </div>
      </Modal>

      <Modal title="创新思维评价量规 v0.1" open={rubricOpen} onCancel={() => setRubricOpen(false)} footer={null} width={760}>
        <V2Notice>教研组已确认。D1–D3 对应新课标科学思维，D4–D6 借 TTCT 维度迁移；平台不提供 TTCT 题目、不限时施测、不自动计分。</V2Notice>
        <Collapse
          items={rubric.map((d) => ({
            key: d.key,
            label: `${d.key} ${d.label} · ${d.source}`,
            children: (
              <div className="v2-rubric-detail">
                <p className="v2-rubric-what">{d.what}</p>
                {LEVELS.map((l) => (
                  <p key={l}><strong>{l} {LEVEL_TEXT[l]}</strong> {d.levels[l]}</p>
                ))}
              </div>
            ),
          }))}
        />
      </Modal>
    </div>
  );
}
