import { Button, Form, Input, Modal, Select, Switch, Table, Tag, message } from 'antd';
import { lazy, Suspense, useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { BatchBar } from '../../components/BatchBar';
import { EmptyState } from '../../components/EmptyState';

// 富文本编辑器只在后台用到，单独拆 chunk，不拖慢公网首页
const RichTextEditor = lazy(() =>
  import('../../components/RichTextEditor').then((m) => ({ default: m.RichTextEditor })),
);
import { SHOWCASE_GALLERIES } from '../../data/gallery';
import { consentLabel } from '../../lib/status';
import {
  DEFAULT_APPROVED_VISIBILITY,
  canReviewPublic,
  publicRequestColor,
  publicRequestLabel,
  visibilityOptionsFor,
} from '../../lib/showcase-public';
import { useStudentOptions } from '../../hooks/useStudentOptions';
import { showcasesApi, statsApi } from '../../services/resources';
import type { ActivityCounts, Showcase } from '../../types/api';

const GALLERY_IMAGES = Object.values(SHOWCASE_GALLERIES).flatMap((g) => g.images);

const STATUS_TEXT: Record<string, string> = {
  published: '已发布',
  pending_review: '待发布',
  draft: '草稿',
  rejected: '已驳回',
};

/** 把活动图库转成初始富文本，供「一键导入」使用；封面 01 留给题图，正文从 02 起。 */
function galleryToHtml(title: string): string {
  const g = SHOWCASE_GALLERIES[title];
  if (!g) return '';
  const images = g.images.filter((src) => !/\/01\.webp$/.test(src));
  const parts: string[] = [
    '<h2>活动纪实</h2>',
    `<p>${g.summary}</p>`,
    ...images.map(
      (src, i) =>
        `<img src="${src}" alt="现场照片 ${String(i + 2).padStart(2, '0')}" />` +
        `<p class="rich-caption"><em>图：${title} · 现场照片 ${String(i + 2).padStart(2, '0')}</em></p>`,
    ),
  ];
  return parts.join('');
}

function hasRichBody(r: Showcase) {
  return Boolean(r.body_html && r.body_html.trim());
}

export function AdminShowcasesPage() {
  const navigate = useNavigate();
  const [items, setItems] = useState<Showcase[]>([]);
  const [counts, setCounts] = useState<ActivityCounts | null>(null);
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<Showcase | null>(null);
  const [error, setError] = useState('');
  const [selected, setSelected] = useState<string[]>([]);
  // V2.6.4：学生成果的公开申请筛选与审核
  const [requestFilter, setRequestFilter] = useState<string | undefined>(undefined);
  const [keyword, setKeyword] = useState('');
  const [appliedKeyword, setAppliedKeyword] = useState('');
  const [reviewing, setReviewing] = useState<{ row: Showcase; action: 'approve' | 'reject' } | null>(null);
  const [reviewNote, setReviewNote] = useState('');
  const [reviewVisibility, setReviewVisibility] = useState(DEFAULT_APPROVED_VISIBILITY);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const [s, c] = await Promise.all([
        showcasesApi.listAll({
          page: 1,
          limit: 50,
          public_request: requestFilter,
          keyword: appliedKeyword || undefined,
        }),
        statsApi.counts().catch(() => null),
      ]);
      setItems(s.items);
      setCounts(c);
      setError('');
    } catch {
      setError('成果列表失败');
    }
  }, [requestFilter, appliedKeyword]);

  useEffect(() => {
    void load();
  }, [load]);

  async function submitReview() {
    if (!reviewing) return;
    if (reviewing.action === 'reject' && !reviewNote.trim()) {
      message.error('驳回必须填写原因，原因会直接展示给学生');
      return;
    }
    setBusy(true);
    try {
      await showcasesApi.reviewPublic(reviewing.row.id, {
        action: reviewing.action,
        note: reviewNote.trim() || undefined,
        ...(reviewing.action === 'approve' ? { visibility: reviewVisibility } : {}),
      });
      message.success(reviewing.action === 'approve' ? '已通过公开申请' : '已驳回，原因会展示给学生');
      setReviewing(null);
      setReviewNote('');
      await load();
    } catch (e) {
      message.error(e instanceof Error ? e.message : '审核失败');
    } finally {
      setBusy(false);
    }
  }

  function removeOne(r: Showcase) {
    Modal.confirm({
      title: `删除成果「${r.title}」？`,
      content: '这是真删除，成果将从首页和管理列表消失；若只想暂时不展示，请用「下架」。',
      okText: '确认删除',
      okButtonProps: { danger: true },
      onOk: async () => {
        await showcasesApi.remove(r.id);
        message.success('已删除');
        await load();
      },
    });
  }

  return (
    <div className="stack">
      <h1 className="page-title">成果管理</h1>
      <p className="meta">成果以博客形式发布：所见即所得富文本里写文字、插照片、排标题，保存后立即生效，无需重新发布。</p>
      {counts ? <p className="meta">开展次数（系统去重）{counts.corrected_count}，禁止按占用行数累加。</p> : null}
      <div className="row" style={{ gap: 10, flexWrap: 'wrap' }}>
        <Select
          allowClear
          placeholder="公开申请状态"
          style={{ width: 150 }}
          value={requestFilter}
          onChange={setRequestFilter}
          options={[
            { value: 'pending', label: '待审核' },
            { value: 'approved', label: '已通过' },
            { value: 'rejected', label: '已驳回' },
            { value: 'none', label: '未申请' },
          ]}
        />
        <Input
          placeholder="搜索标题 / 摘要"
          style={{ width: 200 }}
          value={keyword}
          allowClear
          onChange={(e) => setKeyword(e.target.value)}
          onPressEnter={() => setAppliedKeyword(keyword.trim())}
        />
        <Button onClick={() => setAppliedKeyword(keyword.trim())}>筛选</Button>
      </div>
      <Button type="primary" className="touch" onClick={() => setOpen(true)}>
        新建成果
      </Button>
      <BatchBar
        count={selected.length}
        actions={[
          { key: 'publish', label: '批量发布' },
          { key: 'unpublish', label: '批量下架' },
          { key: 'delete', label: '批量删除', danger: true, confirm: '真删除，不只是下架。' },
        ]}
        onRun={(action) =>
          showcasesApi.batch(selected, action as 'publish' | 'unpublish' | 'delete')
        }
        onDone={() => {
          setSelected([]);
          void load();
        }}
      />
      {error ? (
        <EmptyState text={error} kind="image" />
      ) : items.length === 0 ? (
        <EmptyState text="还没有成果条目。可直接维护并发布，不必等教师草稿。" kind="image" />
      ) : (
        <Table
          scroll={{ x: 880 }}
          rowKey="id"
          dataSource={items}
          pagination={false}
          rowSelection={{ selectedRowKeys: selected, onChange: (keys) => setSelected(keys as string[]) }}
          columns={[
            { title: '标题', dataIndex: 'title', render: (_, r) => (
              <Button
                type="link"
                size="small"
                style={{ padding: 0, height: 'auto' }}
                onClick={() => navigate(`/showcase/${r.id}`)}
              >
                {r.title}
              </Button>
            ) },
            {
              title: '正文',
              render: (_, r) => (
                <span className="meta">
                  {hasRichBody(r) ? '富文本图文' : (r.blocks?.length ?? 0) > 0 ? `${r.blocks?.length} 个旧图文块` : r.content ? '有正文' : '图库回退'}
                </span>
              ),
            },
            { title: '可见性', dataIndex: 'visibility' },
            { title: '授权', render: (_, r) => consentLabel(r.consent_status) },
            { title: '状态', dataIndex: 'status', render: (v: string) => STATUS_TEXT[v] ?? v },
            {
              // V2.6.4：学生成果的公开申请状态（管理员创建的成果恒为「未申请」）
              title: '公开申请',
              render: (_, r) => (
                <span className="row" style={{ gap: 6 }}>
                  <Tag color={publicRequestColor(r.public_request)}>
                    {publicRequestLabel(r.public_request)}
                  </Tag>
                  {r.author_name ? <span className="meta">{r.author_name}</span> : null}
                  {canReviewPublic(r.public_request) ? (
                    <>
                      <Button
                        size="small"
                        onClick={() => {
                          setReviewing({ row: r, action: 'approve' });
                          setReviewNote('');
                          setReviewVisibility(DEFAULT_APPROVED_VISIBILITY);
                        }}
                      >
                        通过
                      </Button>
                      <Button
                        size="small"
                        danger
                        onClick={() => {
                          setReviewing({ row: r, action: 'reject' });
                          setReviewNote('');
                        }}
                      >
                        驳回
                      </Button>
                    </>
                  ) : null}
                </span>
              ),
            },
            {
              title: '操作',
              render: (_, r) => (
                <div className="row">
                  <Button className="touch" onClick={() => setEditing(r)}>编辑图文</Button>
                  <Button
                    className="touch"
                    onClick={() => {
                      if (r.status === 'published') {
                        Modal.confirm({
                          title: '下架成果',
                          content: '下架后首页不再展示，条目仍保留，可再次发布。',
                          onOk: async () => {
                            await showcasesApi.unpublish(r.id);
                            await load();
                          },
                        });
                      } else {
                        void showcasesApi.publish(r.id).then(() => load());
                      }
                    }}
                  >
                    {r.status === 'published' ? '下架' : '发布'}
                  </Button>
                  <Button className="touch" danger size="small" onClick={() => removeOne(r)}>
                    删除
                  </Button>
                </div>
              ),
            },
          ]}
        />
      )}
      <CreateModal open={open} onClose={() => setOpen(false)} onOk={() => void load()} />
      <EditModal item={editing} onClose={() => setEditing(null)} onOk={() => void load()} />
      {/* V2.6.4 · 学生成果的公开申请审核 */}
      <Modal
        title={reviewing?.action === 'approve' ? '通过公开申请' : '驳回公开申请'}
        open={reviewing !== null}
        onCancel={() => setReviewing(null)}
        onOk={() => void submitReview()}
        okText={reviewing?.action === 'approve' ? '通过' : '驳回'}
        okButtonProps={{ danger: reviewing?.action === 'reject' }}
        confirmLoading={busy}
        destroyOnClose
      >
        <p className="meta">
          {reviewing?.row.title}
          {reviewing?.row.author_name ? ` · ${reviewing.row.author_name}` : ''}
        </p>
        {reviewing?.action === 'approve' ? (
          <div style={{ marginBottom: 12 }}>
            <div className="meta" style={{ marginBottom: 4 }}>
              通过后的可见范围
            </div>
            <Select
              style={{ width: '100%' }}
              value={reviewVisibility}
              onChange={setReviewVisibility}
              options={visibilityOptionsFor(
                reviewing?.row.contains_minors,
                reviewing?.row.consent_status,
              )}
            />
          </div>
        ) : null}
        <Input.TextArea
          rows={3}
          maxLength={500}
          showCount
          placeholder={
            reviewing?.action === 'reject'
              ? '驳回原因（必填，会直接展示给学生）'
              : '审核留言（选填）'
          }
          value={reviewNote}
          onChange={(e) => setReviewNote(e.target.value)}
        />
      </Modal>
    </div>
  );
}

function CreateModal(props: { open: boolean; onClose: () => void; onOk: () => void }) {
  const [form] = Form.useForm();
  const [saving, setSaving] = useState(false);
  const [scope, setScope] = useState<'platform' | 'student'>('platform');
  // 归属学生时用到的候选名单；不选学生就不拉
  const students = useStudentOptions(props.open && scope === 'student');
  return (
    <Modal
      title="新建成果"
      open={props.open}
      onCancel={props.onClose}
      okText="创建并发布"
      confirmLoading={saving}
      onOk={async () => {
        let v;
        try {
          v = await form.validateFields();
        } catch {
          return;
        }
        setSaving(true);
        try {
          // 归属学生的成果不能顺手发布：它得先落在学生的「我的成果」里，
          // 公开与否由学生申请、管理员定档。平台级成果才是建完即发布。
          const created = await showcasesApi.create({
            ...v,
            ...(scope === 'student'
              ? { author_id: v.author_id, visibility: 'school_only' }
              : {}),
          });
          let published = true;
          if (scope === 'platform') {
            try {
              await showcasesApi.publish(created.id);
            } catch (e) {
              published = false;
              message.warning(
                `已创建但暂未发布：${e instanceof Error ? e.message : '授权未核验'}。请在列表中补齐授权后再点「发布」。`,
              );
            }
          }
          if (scope === 'student') {
            message.success('成果已记到该学生名下，会出现在他的「我的成果」里');
          } else if (published) {
            message.success('已创建并发布，点「编辑图文」即可用富文本写正文、插入现场照片');
          }
          form.resetFields();
          props.onOk();
          props.onClose();
        } catch (e) {
          message.error(e instanceof Error ? e.message : '创建失败，请检查必填项');
        } finally {
          setSaving(false);
        }
      }}
    >
      <Form form={form} layout="vertical" initialValues={{ visibility: 'internet_public', contains_minors: true, consent_status: 'verified' }}>
        <Form.Item label="归属">
          <Select
            value={scope}
            onChange={setScope}
            options={[
              { value: 'platform', label: '平台成果（首页成果墙，不归属学生）' },
              { value: 'student', label: '记给某个学生' },
            ]}
            style={{ width: '100%' }}
          />
        </Form.Item>
        {scope === 'student' ? (
          <Form.Item
            name="author_id"
            label="归属学生"
            required
            extra="成果会出现在这个学生的「我的成果」里；要不要公开到首页，由学生申请、你审核。"
          >
            <Select
              showSearch
              filterOption={false}
              onSearch={students.search}
              onFocus={students.ensureLoaded}
              loading={students.loading}
              placeholder="搜姓名或学号，打开就有候选"
              options={students.options}
              style={{ width: '100%' }}
              notFoundContent={students.loading ? '正在找…' : '没找到这个学生，换个关键词试试'}
            />
          </Form.Item>
        ) : null}
        <Form.Item name="title" label="标题" rules={[{ required: true, message: '请填写标题' }]}>
          <Input />
        </Form.Item>
        <Form.Item name="summary" label="摘要（首页卡片显示）">
          <Input.TextArea rows={2} />
        </Form.Item>
        <Form.Item name="cover_storage_key" label="封面图片地址">
          <Select
            allowClear
            showSearch
            placeholder="从活动图库选择"
            options={GALLERY_IMAGES.map((src) => ({ value: src, label: src }))}
          />
        </Form.Item>
        <Form.Item name="visibility" label="可见性">
          <Select
            options={[
              { value: 'school_only', label: '本校登录' },
              { value: 'campus_network_readonly', label: '校园网只读' },
              { value: 'internet_public', label: '互联网公开' },
            ]}
          />
        </Form.Item>
        <Form.Item name="contains_minors" label="含未成年人" valuePropName="checked">
          <Switch />
        </Form.Item>
        <Form.Item name="consent_status" label="授权状态">
          <Select
            options={[
              { value: 'verified', label: '已核验（学校已授权）' },
              { value: 'unverified', label: '未核验' },
              { value: 'not_applicable', label: '不适用' },
            ]}
          />
        </Form.Item>
      </Form>
      <p className="meta">含未成年人且授权未核验时不能公开到互联网，成果会保留为「待发布」。</p>
    </Modal>
  );
}

/** 富文本编辑：所见即所得，支持标题/强调/列表/引用/链接/图片，保留旧 blocks 作为只读回退数据。 */
function EditModal(props: { item: Showcase | null; onClose: () => void; onOk: () => void }) {
  const [form] = Form.useForm();
  const [bodyHtml, setBodyHtml] = useState('');
  const [editorKey, setEditorKey] = useState(0);
  const [saving, setSaving] = useState(false);
  const item = props.item;

  useEffect(() => {
    if (!item) return;
    form.setFieldsValue({
      title: item.title,
      summary: item.summary || '',
      cover_storage_key: item.cover_storage_key || undefined,
      visibility: item.visibility,
      contains_minors: item.contains_minors,
      consent_status: item.consent_status,
    });
    const initial = hasRichBody(item) ? (item.body_html as string) : galleryToHtml(item.title);
    setBodyHtml(initial);
    setEditorKey((v) => v + 1);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [item]);

  function importGallery() {
    if (!item) return;
    const html = galleryToHtml(item.title);
    if (!html) {
      message.warning('该标题下没有已发布的活动图库，可用工具栏「图片」手动插图');
      return;
    }
    setBodyHtml(html);
    setEditorKey((v) => v + 1);
    message.success('已导入现场照片，可直接在富文本里继续补写文字');
  }

  return (
    <Modal
      title={`编辑图文 · ${item?.title ?? ''}`}
      open={Boolean(item)}
      onCancel={props.onClose}
      width={920}
      okText="保存并立即生效"
      confirmLoading={saving}
      onOk={async () => {
        if (!item) return;
        const v = await form.validateFields();
        setSaving(true);
        try {
          await showcasesApi.update(item.id, { ...v, body_html: bodyHtml });
          message.success('已保存，首页文章立即更新');
          props.onOk();
          props.onClose();
        } catch (e) {
          message.error(e instanceof Error ? e.message : '保存失败');
        } finally {
          setSaving(false);
        }
      }}
    >
      <Form form={form} layout="vertical">
        <div className="row" style={{ gap: 16 }}>
          <Form.Item name="title" label="标题" rules={[{ required: true }]} style={{ flex: 2 }}>
            <Input />
          </Form.Item>
          <Form.Item name="visibility" label="可见性" style={{ flex: 1 }}>
            <Select
              options={[
                { value: 'internet_public', label: '互联网公开' },
                { value: 'school_only', label: '本校登录' },
                { value: 'campus_network_readonly', label: '校园网只读' },
              ]}
            />
          </Form.Item>
        </div>
        <Form.Item name="summary" label="摘要（首页卡片显示）">
          <Input.TextArea rows={2} />
        </Form.Item>
        <div className="row" style={{ gap: 16 }}>
          <Form.Item name="cover_storage_key" label="封面图片" style={{ flex: 2 }}>
            <Select
              allowClear
              showSearch
              options={GALLERY_IMAGES.map((src) => ({ value: src, label: src }))}
              placeholder="选择活动图库图片"
            />
          </Form.Item>
          <Form.Item name="consent_status" label="授权状态" style={{ flex: 1 }}>
            <Select
              options={[
                { value: 'verified', label: '已核验' },
                { value: 'unverified', label: '未核验' },
                { value: 'not_applicable', label: '不适用' },
              ]}
            />
          </Form.Item>
          <Form.Item name="contains_minors" label="含未成年人" valuePropName="checked">
            <Switch />
          </Form.Item>
        </div>
      </Form>

      <div className="blog-editor-head">
        <strong>正文（所见即所得，照片与文字自由混排）</strong>
        <div className="row">
          <Button size="small" onClick={importGallery}>一键导入活动图库</Button>
          <Button
            size="small"
            onClick={() => {
              setBodyHtml('');
              setEditorKey((v) => v + 1);
            }}
          >
            清空正文
          </Button>
        </div>
      </div>
      <Suspense fallback={<div className="rte" style={{ padding: 24, color: 'var(--rp-muted)' }}>富文本编辑器加载中…</div>}>
        <RichTextEditor
          key={editorKey}
          initialHtml={bodyHtml}
          onChange={setBodyHtml}
          galleryImages={GALLERY_IMAGES}
        />
      </Suspense>
      <p className="meta" style={{ marginTop: 8 }}>
        图片仅支持站内 /gallery/ 路径或 http(s) 地址；服务端会自动过滤脚本与危险链接。
      </p>
    </Modal>
  );
}
