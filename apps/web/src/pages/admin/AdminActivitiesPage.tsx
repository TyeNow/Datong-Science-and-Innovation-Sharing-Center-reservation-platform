import {
  Button,
  Empty,
  Input,
  Modal,
  Pagination,
  Popconfirm,
  Select,
  Space,
  Spin,
  Table,
  Tabs,
  Tag,
  message,
} from 'antd';
import { useCallback, useEffect, useState } from 'react';
import { RichTextEditor } from '../../components/RichTextEditor';
// 复用平台既有富文本编辑器（Tiptap），不新增编辑器
import { V2Head } from '../v2/V2Kit';
import { formatDateTime } from '../../lib/format';
import {
  activitiesApi,
  adminAttachmentUrl,
  type ActivityNotice,
  type ActivityStatus,
  type ActivityVisibility,
  type SaveNoticeBody,
  type SubmissionRecord,
} from '../../services/activities';
import { uploadsApi } from '../../services/resources';

const VISIBILITY_LABEL: Record<ActivityVisibility, string> = {
  teacher: '老师',
  student: '学生',
  both: '师生共建',
};
const STATUS_LABEL: Record<ActivityStatus, string> = {
  draft: '草稿',
  published: '已发布',
  off_shelf: '已下架',
};
const STATUS_COLOR: Record<ActivityStatus, string> = {
  draft: 'default',
  published: 'success',
  off_shelf: 'warning',
};

const emptyForm: SaveNoticeBody = {
  title: '',
  content: '',
  visibility: 'teacher',
  deadline_at: null,
  attachments: [],
};

/** 管理员「活动比赛管理」：通知 CRUD + 状态流转 + 提交记录查看/筛选/删除。 */
export function AdminActivitiesPage() {
  const [tab, setTab] = useState('notices');
  const [items, setItems] = useState<ActivityNotice[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [keyword, setKeyword] = useState('');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const [editing, setEditing] = useState<ActivityNotice | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [form, setForm] = useState<SaveNoticeBody>(emptyForm);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);

  const [records, setRecords] = useState<SubmissionRecord[]>([]);
  const [recordTotal, setRecordTotal] = useState(0);
  const [recordPage, setRecordPage] = useState(1);
  const [recordNotice, setRecordNotice] = useState<string | undefined>();
  const [recordKeyword, setRecordKeyword] = useState('');
  const [recordSearch, setRecordSearch] = useState('');

  const loadNotices = useCallback(async () => {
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

  const loadRecords = useCallback(async () => {
    setLoading(true);
    try {
      const data = await activitiesApi.listSubmissions({
        page: recordPage,
        limit: 10,
        notice_id: recordNotice,
        q: recordSearch || undefined,
      });
      setRecords(data.items);
      setRecordTotal(data.total);
      setError('');
    } catch (e) {
      setError(e instanceof Error ? e.message : '提交记录加载失败');
    } finally {
      setLoading(false);
    }
  }, [recordPage, recordNotice, recordSearch]);

  useEffect(() => {
    if (tab === 'notices') void loadNotices();
    else void loadRecords();
  }, [tab, loadNotices, loadRecords]);

  function openCreate() {
    setEditing(null);
    setForm({ ...emptyForm, attachments: [] });
    setFormOpen(true);
  }

  function openEdit(row: ActivityNotice) {
    setEditing(row);
    setForm({
      title: row.title,
      content: row.content,
      visibility: row.visibility,
      deadline_at: row.deadline_at,
      attachments: row.attachments,
    });
    setFormOpen(true);
  }

  async function save() {
    if (!form.title.trim() || !form.content.trim()) {
      message.error('请填写标题和正文');
      return;
    }
    setSaving(true);
    try {
      if (editing) await activitiesApi.update(editing.id, form);
      else await activitiesApi.create(form);
      message.success(editing ? '已保存，已发布内容需重新发布' : '草稿已创建');
      setFormOpen(false);
      await loadNotices();
    } catch (e) {
      message.error(e instanceof Error ? e.message : '保存失败');
    } finally {
      setSaving(false);
    }
  }

  async function changeStatus(row: ActivityNotice, status: ActivityStatus) {
    try {
      await activitiesApi.changeStatus(row.id, status);
      message.success(status === 'published' ? '已发布' : '已下架');
      await loadNotices();
    } catch (e) {
      message.error(e instanceof Error ? e.message : '状态变更失败');
    }
  }

  async function removeNotice(id: string) {
    try {
      await activitiesApi.remove(id);
      message.success('已删除');
      await loadNotices();
    } catch (e) {
      message.error(e instanceof Error ? e.message : '删除失败');
    }
  }

  async function removeRecord(id: string) {
    try {
      await activitiesApi.removeSubmissionByAdmin(id);
      message.success('提交记录已删除');
      await loadRecords();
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

  const noticeColumns = [
    { title: '标题', dataIndex: 'title', key: 'title' },
    {
      title: '可见对象',
      dataIndex: 'visibility',
      key: 'visibility',
      render: (v: ActivityVisibility) => <Tag>{VISIBILITY_LABEL[v] ?? v}</Tag>,
    },
    {
      title: '状态',
      dataIndex: 'status',
      key: 'status',
      render: (v: ActivityStatus) => <Tag color={STATUS_COLOR[v]}>{STATUS_LABEL[v] ?? v}</Tag>,
    },
    {
      title: '已提交作品',
      dataIndex: 'submitted_count',
      key: 'submitted_count',
      render: (v: number) => `${v} 个`,
    },
    {
      title: '发布时间',
      dataIndex: 'published_at',
      key: 'published_at',
      render: (v: string | null) => (v ? formatDateTime(v) : '—'),
    },
    {
      title: '操作',
      key: 'action',
      render: (_: unknown, row: ActivityNotice) => (
        <Space size="small" wrap>
          <Button size="small" onClick={() => openEdit(row)}>编辑</Button>
          {row.status !== 'published' ? (
            <Button size="small" type="primary" onClick={() => void changeStatus(row, 'published')}>发布</Button>
          ) : null}
          {row.status === 'published' ? (
            <Button size="small" onClick={() => void changeStatus(row, 'off_shelf')}>下架</Button>
          ) : null}
          <Popconfirm title="确认删除该通知？" onConfirm={() => void removeNotice(row.id)}>
            <Button size="small" danger>删除</Button>
          </Popconfirm>
        </Space>
      ),
    },
  ];

  const recordColumns = [
    { title: '作品名称', dataIndex: 'work_title', key: 'work_title' },
    { title: '参赛方向', dataIndex: 'direction', key: 'direction' },
    { title: '学生', dataIndex: 'student_name', key: 'student_name' },
    { title: '班级', dataIndex: 'class_name', key: 'class_name', render: (v: string | null) => v ?? '—' },
    { title: '所属活动', dataIndex: 'notice_title', key: 'notice_title' },
    {
      title: '附件',
      dataIndex: 'attachments',
      key: 'attachments',
      render: (keys: string[], row: SubmissionRecord) =>
        keys.length === 0 ? '—' : (
          <Space size={4} wrap>
            {keys.map((k) => (
              <a key={k} href={adminAttachmentUrl(row.notice_id, k)} target="_blank" rel="noreferrer">
                下载
              </a>
            ))}
          </Space>
        ),
    },
    {
      title: '提交时间',
      dataIndex: 'created_at',
      key: 'created_at',
      render: (v: string) => formatDateTime(v),
    },
    {
      title: '操作',
      key: 'action',
      render: (_: unknown, row: SubmissionRecord) => (
        <Popconfirm title="确认删除该提交记录？" onConfirm={() => void removeRecord(row.id)}>
          <Button size="small" danger>删除</Button>
        </Popconfirm>
      ),
    },
  ];

  return (
    <div className="stack">
      <V2Head
        eyebrow="活动比赛管理"
        title="活动比赛管理"
        desc="新建并发布活动通知，按老师 / 学生 / 师生共建控制可见范围；查看与管理学生提交的参赛信息。"
      />
      <Tabs
        activeKey={tab}
        onChange={(k) => { setTab(k); setError(''); }}
        items={[
          {
            key: 'notices',
            label: '活动通知',
            children: (
              <>
                <Space style={{ marginBottom: 16 }} wrap>
                  <Input.Search
                    allowClear
                    placeholder="搜索标题或正文"
                    value={keyword}
                    onChange={(e) => setKeyword(e.target.value)}
                    onSearch={(v) => { setSearch(v); setPage(1); }}
                    style={{ width: 260 }}
                  />
                  <Button type="primary" onClick={openCreate}>新建通知</Button>
                </Space>
                {error ? <div className="v2-notice v2-notice--amber">{error}</div> : null}
                <Spin spinning={loading}>
                  <Table
                    rowKey="id"
                    columns={noticeColumns}
                    dataSource={items}
                    pagination={false}
                    scroll={{ x: 900 }}
                    locale={{ emptyText: <Empty description="暂无活动通知" /> }}
                  />
                </Spin>
                <Pagination
                  style={{ marginTop: 16, textAlign: 'right' }}
                  current={page}
                  total={total}
                  pageSize={10}
                  showSizeChanger={false}
                  onChange={setPage}
                />
              </>
            ),
          },
          {
            key: 'submissions',
            label: '提交记录',
            children: (
              <>
                <Space style={{ marginBottom: 16 }} wrap>
                  <Select
                    allowClear
                    placeholder="按活动筛选"
                    style={{ width: 240 }}
                    value={recordNotice}
                    onChange={(v) => { setRecordNotice(v); setRecordPage(1); }}
                    options={items.map((n) => ({ value: n.id, label: n.title }))}
                  />
                  <Input.Search
                    allowClear
                    placeholder="搜索作品 / 方向"
                    value={recordKeyword}
                    onChange={(e) => setRecordKeyword(e.target.value)}
                    onSearch={(v) => { setRecordSearch(v); setRecordPage(1); }}
                    style={{ width: 240 }}
                  />
                </Space>
                <Spin spinning={loading}>
                  <Table
                    rowKey="id"
                    columns={recordColumns}
                    dataSource={records}
                    pagination={false}
                    scroll={{ x: 1100 }}
                    locale={{ emptyText: <Empty description="暂无提交记录" /> }}
                  />
                </Spin>
                <Pagination
                  style={{ marginTop: 16, textAlign: 'right' }}
                  current={recordPage}
                  total={recordTotal}
                  pageSize={10}
                  showSizeChanger={false}
                  onChange={setRecordPage}
                />
              </>
            ),
          },
        ]}
      />

      <Modal
        open={formOpen}
        title={editing ? '编辑活动通知' : '新建活动通知'}
        onCancel={() => setFormOpen(false)}
        onOk={() => void save()}
        confirmLoading={saving}
        width={860}
        okText="保存"
        cancelText="取消"
      >
        <div className="an-form">
          <label className="an-form-label">标题</label>
          <Input
            value={form.title}
            maxLength={200}
            onChange={(e) => setForm((f) => ({ ...f, title: e.target.value }))}
            placeholder="活动通知标题"
          />

          <label className="an-form-label">可见对象</label>
          <Select
            value={form.visibility}
            onChange={(v) => setForm((f) => ({ ...f, visibility: v }))}
            options={[
              { value: 'teacher', label: '老师' },
              { value: 'student', label: '学生' },
              { value: 'both', label: '师生共建' },
            ]}
            style={{ width: 200 }}
          />

          <label className="an-form-label">提交截止（可选）</label>
          <Input
            type="datetime-local"
            value={form.deadline_at ? form.deadline_at.slice(0, 16) : ''}
            onChange={(e) => setForm((f) => ({ ...f, deadline_at: e.target.value ? new Date(e.target.value).toISOString() : null }))}
            style={{ width: 260 }}
          />

          <label className="an-form-label">正文</label>
          <RichTextEditor
            key={editing?.id ?? 'new'}
            initialHtml={form.content}
            onChange={(html) => setForm((f) => ({ ...f, content: html }))}
          />

          <label className="an-form-label">参赛表格 / 附件（供学生下载填写）</label>
          <Space wrap>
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
          </Space>
          {(form.attachments ?? []).length > 0 ? (
            <ul className="an-form-files">
              {form.attachments?.map((k) => (
                <li key={k}>
                  <span>{k}</span>
                  <Button
                    size="small"
                    type="link"
                    danger
                    onClick={() => setForm((f) => ({ ...f, attachments: f.attachments?.filter((x) => x !== k) ?? [] }))}
                  >
                    移除
                  </Button>
                </li>
              ))}
            </ul>
          ) : null}
        </div>
      </Modal>
    </div>
  );
}
