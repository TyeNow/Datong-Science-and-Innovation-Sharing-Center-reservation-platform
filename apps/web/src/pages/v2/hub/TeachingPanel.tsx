import { Button, Input, Modal, Popconfirm, Select, Space, Table, Tag } from 'antd';
import { useState } from 'react';
import { usersApi } from '../../../services/resources';
import { suiteApi, type SuiteRow } from '../../../services/suite';
import { LoadBox, Panel, StatCard, asList, asText, fmtDay, notifyErr, notifyOk, useLoader } from './HubCommon';

/**
 * 灵感 5 · 教师侧轻教研
 *
 * 真实阻力不是"没数据"，是"写评语太累"。这里提供三样东西：
 *   1. 评语库：把写过的好评语沉淀下来，下次直接取用；
 *   2. 自建量规：教师共建评分维度，不必每次找管理员；
 *   3. AI 草拟描述性评语：只描述过程与变化，不给分数、不排名、不比较。
 */

const CATEGORIES = [
  { value: 'general', label: '通用' },
  { value: 'process', label: '过程' },
  { value: 'problem', label: '问题解决' },
  { value: 'collaboration', label: '协作' },
  { value: 'persistence', label: '坚持' },
  { value: 'insight', label: '洞察' },
];

export function TeachingPanel() {
  const comments = useLoader(() => suiteApi.commentLibrary(), []);
  const rubrics = useLoader(() => suiteApi.customRubrics(), []);
  const [commentOpen, setCommentOpen] = useState(false);
  const [commentForm, setCommentForm] = useState({ id: '', content: '', category: 'general', dimension: '' });
  const [rubricOpen, setRubricOpen] = useState(false);
  const [rubricForm, setRubricForm] = useState({ id: '', name: '', version_label: '', framework_note: '', dimensions: 'exploration:探索\nreasoning:推理' });
  const [draftOpen, setDraftOpen] = useState(false);
  const [studentId, setStudentId] = useState('');
  const [studentOptions, setStudentOptions] = useState<{ value: string; label: string }[]>([]);
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);

  const commentItems = asList<SuiteRow>(comments.data?.items);
  const rubricItems = asList<SuiteRow>(rubrics.data?.items);

  async function searchStudents(q: string) {
    if (!q.trim()) return;
    try {
      const rows = await usersApi.searchStudents(q.trim());
      setStudentOptions(rows.map((r) => ({ value: r.id, label: `${r.name}（${r.principal}）` })));
    } catch {
      setStudentOptions([]);
    }
  }

  async function saveComment() {
    if (!commentForm.content.trim()) {
      notifyErr('评语内容不能为空');
      return;
    }
    setBusy(true);
    try {
      await suiteApi.saveComment(commentForm);
      notifyOk('评语已保存到库');
      setCommentOpen(false);
      setCommentForm({ id: '', content: '', category: 'general', dimension: '' });
      comments.reload();
    } catch (e) {
      notifyErr(e instanceof Error ? e.message : '保存失败');
    } finally {
      setBusy(false);
    }
  }

  async function saveRubric() {
    const dims = rubricForm.dimensions
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean)
      .map((line) => {
        const [key, label] = line.split(/[:：]/).map((x) => x.trim());
        return { key: key || 'dim', label: label || key || '维度' };
      });
    if (!rubricForm.name.trim() || !rubricForm.version_label.trim()) {
      notifyErr('量规名称与版本号不能为空');
      return;
    }
    if (dims.length === 0) {
      notifyErr('至少需要一个评分维度');
      return;
    }
    setBusy(true);
    try {
      await suiteApi.saveCustomRubric({
        id: rubricForm.id || undefined,
        name: rubricForm.name.trim(),
        version_label: rubricForm.version_label.trim(),
        framework_note: rubricForm.framework_note.trim(),
        dimensions: dims,
      });
      notifyOk('量规已保存');
      setRubricOpen(false);
      setRubricForm({ id: '', name: '', version_label: '', framework_note: '', dimensions: 'exploration:探索\nreasoning:推理' });
      rubrics.reload();
    } catch (e) {
      notifyErr(e instanceof Error ? e.message : '保存失败');
    } finally {
      setBusy(false);
    }
  }

  async function makeDraft() {
    setBusy(true);
    try {
      const out = await suiteApi.draftComment({ student_id: studentId || undefined });
      setDraft(out.draft);
      setDraftOpen(true);
    } catch (e) {
      notifyErr(e instanceof Error ? e.message : '生成失败');
    } finally {
      setBusy(false);
    }
  }

  async function copyComment(r: SuiteRow) {
    try {
      await suiteApi.useComment(asText(r.id));
      await navigator.clipboard.writeText(asText(r.content));
      notifyOk('已复制到剪贴板');
      comments.reload();
    } catch {
      notifyErr('复制失败，请手动选取');
    }
  }

  return (
    <div className="v2hub-stack">
      <div className="v2hub-stats v2hub-stats--4">
        <StatCard label="评语库" value={commentItems.length} hint="沉淀即复用" tone="blue" />
        <StatCard label="自建量规" value={rubricItems.length} hint="教师共建" tone="purple" />
        <StatCard label="被引用" value={commentItems.reduce((n, x) => n + Number(x.use_count ?? 0), 0)} hint="累计取用次数" tone="green" />
        <StatCard label="AI 辅助" value="描述性" hint="不给分、不排名" tone="gold" />
      </div>

      <Panel
        title="评语库"
        extra={
          <Space>
            <Button size="small" type="primary" onClick={() => setCommentOpen(true)}>沉淀一条评语</Button>
            <Button size="small" onClick={comments.reload}>刷新</Button>
          </Space>
        }
      >
        <div className="suite-note">
          写过一次的好评语，就别再从零想。点「取用」复制到剪贴板，直接贴进报告章节。
        </div>
        <LoadBox loading={comments.loading} error={comments.error} empty={commentItems.length === 0} emptyText="评语库还是空的">
          <Table
            size="small"
            rowKey="id"
            pagination={{ pageSize: 8, showSizeChanger: false }}
            dataSource={commentItems}
            columns={[
              {
                title: '分类', dataIndex: 'category', width: 100,
                render: (v: string) => {
                  const c = CATEGORIES.find((x) => x.value === asText(v));
                  return <Tag color="blue">{c?.label ?? asText(v)}</Tag>;
                },
              },
              { title: '评语', dataIndex: 'content', render: (v: string) => asText(v) },
              { title: '引用', dataIndex: 'use_count', width: 70 },
              { title: '作者', dataIndex: 'author_name', width: 100, render: (v: string) => asText(v) || '—' },
              {
                title: '操作', key: 'op', width: 140,
                render: (_: unknown, r: SuiteRow) => (
                  <Space size={4}>
                    <Button size="small" type="link" onClick={() => void copyComment(r)}>取用</Button>
                    <Button
                      size="small"
                      type="link"
                      onClick={() => {
                        setCommentForm({
                          id: asText(r.id),
                          content: asText(r.content),
                          category: asText(r.category, 'general'),
                          dimension: asText(r.dimension),
                        });
                        setCommentOpen(true);
                      }}
                    >
                      编辑
                    </Button>
                    <Popconfirm
                      title="从评语库删除？"
                      okText="删除"
                      okButtonProps={{ danger: true }}
                      onConfirm={() => void suiteApi.deleteComment(asText(r.id)).then(() => {
                        notifyOk('已删除');
                        comments.reload();
                      }).catch(() => notifyErr('删除失败'))}
                    >
                      <Button size="small" type="link" danger>删除</Button>
                    </Popconfirm>
                  </Space>
                ),
              },
            ]}
          />
        </LoadBox>
      </Panel>

      <Panel
        title="自建评分量规"
        extra={
          <Space>
            <Button size="small" type="primary" onClick={() => setRubricOpen(true)}>新建量规</Button>
            <Button size="small" onClick={rubrics.reload}>刷新</Button>
          </Space>
        }
      >
        <LoadBox loading={rubrics.loading} error={rubrics.error} empty={rubricItems.length === 0} emptyText="还没有自建量规">
          <Table
            size="small"
            rowKey="id"
            pagination={false}
            dataSource={rubricItems}
            columns={[
              { title: '名称', dataIndex: 'name', width: 160 },
              { title: '版本', dataIndex: 'version_label', width: 110 },
              {
                title: '维度', dataIndex: 'dimensions', render: (v: unknown) => {
                  const dims = Array.isArray(v) ? v : [];
                  return dims.map((d) => {
                    const item = d as { label?: string };
                    return <Tag key={item.label ?? String(d)}>{item.label ?? String(d)}</Tag>;
                  });
                },
              },
              { title: '作者', dataIndex: 'author_name', width: 100, render: (v: string) => asText(v) || '—' },
              {
                title: '操作', key: 'op', width: 140,
                render: (_: unknown, r: SuiteRow) => (
                  <Space size={4}>
                    <Button
                      size="small"
                      type="link"
                      onClick={() => {
                        const dims = Array.isArray(r.dimensions) ? r.dimensions : [];
                        setRubricForm({
                          id: asText(r.id),
                          name: asText(r.name),
                          version_label: asText(r.version_label),
                          framework_note: asText(r.framework_note),
                          dimensions: dims.map((d) => {
                            const item = d as { key?: string; label?: string };
                            return `${item.key ?? ''}:${item.label ?? ''}`;
                          }).join('\n'),
                        });
                        setRubricOpen(true);
                      }}
                    >
                      编辑
                    </Button>
                    <Popconfirm
                      title="删除该量规？"
                      okText="删除"
                      okButtonProps={{ danger: true }}
                      onConfirm={() => void suiteApi.deleteCustomRubric(asText(r.id)).then(() => {
                        notifyOk('已删除');
                        rubrics.reload();
                      }).catch(() => notifyErr('删除失败'))}
                    >
                      <Button size="small" type="link" danger>删除</Button>
                    </Popconfirm>
                  </Space>
                ),
              },
            ]}
          />
        </LoadBox>
      </Panel>

      <Panel
        title="AI 草拟描述性评语"
        extra={
          <Space wrap>
            <Select
              showSearch
              allowClear
              placeholder="选择学生"
              style={{ width: 240 }}
              value={studentId || undefined}
              options={studentOptions}
              onSearch={(q) => void searchStudents(q)}
              // 服务端搜索，学生是接口返回的，本地再过滤一遍会筛没了
              filterOption={false}
              onChange={(v) => setStudentId(v ?? '')}
            />
            <Button size="small" type="primary" loading={busy} onClick={() => void makeDraft()}>起草</Button>
          </Space>
        }
      >
        <div className="suite-note">
          AI 只做<strong>描述性</strong>草稿：写观察到的过程与变化，<strong>不给分数、不排名、不与他人比较</strong>。
          教师改一改再发，才是真正的评价。
        </div>
      </Panel>

      <Modal
        title={commentForm.id ? '编辑评语' : '沉淀一条评语'}
        open={commentOpen}
        onCancel={() => setCommentOpen(false)}
        onOk={() => void saveComment()}
        confirmLoading={busy}
        okText="保存"
        destroyOnClose
      >
        <div className="v2hub-form">
          <label>评语内容</label>
          <Input.TextArea
            rows={4}
            value={commentForm.content}
            onChange={(e) => setCommentForm({ ...commentForm, content: e.target.value })}
            placeholder="如：这次失败没有放弃，改用另一种材料重新设计实验，下次可以先估一下用量。"
            maxLength={2000}
          />
          <label>分类</label>
          <Select
            style={{ width: '100%' }}
            value={commentForm.category}
            onChange={(v) => setCommentForm({ ...commentForm, category: v })}
            options={CATEGORIES}
          />
        </div>
      </Modal>

      <Modal
        title={rubricForm.id ? '编辑量规' : '新建量规'}
        open={rubricOpen}
        onCancel={() => setRubricOpen(false)}
        onOk={() => void saveRubric()}
        confirmLoading={busy}
        okText="保存"
        destroyOnClose
      >
        <div className="v2hub-form">
          <label>量规名称</label>
          <Input
            value={rubricForm.name}
            onChange={(e) => setRubricForm({ ...rubricForm, name: e.target.value })}
            placeholder="如：初中科学探究能力量规"
            maxLength={80}
          />
          <label>版本号</label>
          <Input
            value={rubricForm.version_label}
            onChange={(e) => setRubricForm({ ...rubricForm, version_label: e.target.value })}
            placeholder="如：探究力 v1.0"
            maxLength={32}
          />
          <label>说明</label>
          <Input.TextArea
            rows={2}
            value={rubricForm.framework_note}
            onChange={(e) => setRubricForm({ ...rubricForm, framework_note: e.target.value })}
            placeholder="这个量规想观察什么"
            maxLength={1000}
          />
          <label>维度（每行一个，格式 key:中文名）</label>
          <Input.TextArea
            rows={4}
            value={rubricForm.dimensions}
            onChange={(e) => setRubricForm({ ...rubricForm, dimensions: e.target.value })}
            placeholder={'exploration:探索\nreasoning:推理\ncooperation:协作'}
          />
        </div>
      </Modal>

      <Modal
        title="AI 评语草稿"
        open={draftOpen}
        onCancel={() => setDraftOpen(false)}
        onOk={() => setDraftOpen(false)}
        okText="知道了"
        width={620}
      >
        <Input.TextArea
          rows={12}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
        />
        <div className="meta" style={{ marginTop: 8 }}>
          生成时间 {fmtDay(new Date().toISOString())} · 请务必人工修改后再使用
        </div>
      </Modal>
    </div>
  );
}
