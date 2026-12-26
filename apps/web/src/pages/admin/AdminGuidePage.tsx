import {
  Button,
  Card,
  Empty,
  Input,
  Modal,
  Popconfirm,
  Segmented,
  Space,
  Table,
  Tag,
  message,
} from 'antd';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { guideApi, type GuideContentItem } from '../../services/guide';
import { PANEL_GUIDES, ROLE_GUIDES, type GuideRole } from '../v2/guide';

/**
 * V2.2 · 教程文案管理（G 组 N1）
 *
 * 口径：仅管理员可编辑；保存落草稿，点「发布」才生效；
 * 没有已发布版本时前台回退到代码内置文案，所以这里永远可以「从内置文案重置」。
 */
type PanelForm = { what: string; how: string[]; tip: string };
type RoleForm = {
  intro: string;
  scope: string;
  firstSteps: { title: string; desc: string }[];
  faq: { q: string; a: string }[];
};

const ROLE_TEXT: Record<GuideRole, string> = { student: '学生', teacher: '教师', admin: '管理员' };

function builtinPanel(key: string): PanelForm | null {
  const g = PANEL_GUIDES[key];
  if (!g) return null;
  return { what: g.what, how: [...g.how], tip: g.tip };
}

function builtinRole(key: string): RoleForm | null {
  const g = ROLE_GUIDES[key as GuideRole];
  if (!g) return null;
  return {
    intro: g.intro,
    scope: g.scope,
    firstSteps: g.firstSteps.map((x) => ({ ...x })),
    faq: g.faq.map((x) => ({ ...x })),
  };
}

export function AdminGuidePage() {
  const [items, setItems] = useState<GuideContentItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [scope, setScope] = useState<'panel' | 'role'>('panel');
  const [editing, setEditing] = useState<GuideContentItem | null>(null);
  const [panelForm, setPanelForm] = useState<PanelForm>({ what: '', how: [], tip: '' });
  const [roleForm, setRoleForm] = useState<RoleForm>({
    intro: '',
    scope: '',
    firstSteps: [],
    faq: [],
  });
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await guideApi.adminList();
      setItems(res.items ?? []);
    } catch (e) {
      message.error(e instanceof Error ? e.message : '加载失败');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const filtered = useMemo(() => items.filter((i) => i.scope === scope), [items, scope]);

  function openEditor(item: GuideContentItem | null, key?: string) {
    if (item) {
      setEditing(item);
      if (item.scope === 'panel') {
        const c = item.content as Partial<PanelForm>;
        setPanelForm({
          what: String(c.what ?? ''),
          how: Array.isArray(c.how) ? c.how.map(String) : [],
          tip: String(c.tip ?? ''),
        });
      } else {
        const c = item.content as Partial<RoleForm>;
        setRoleForm({
          intro: String(c.intro ?? ''),
          scope: String(c.scope ?? ''),
          firstSteps: Array.isArray(c.firstSteps) ? c.firstSteps : [],
          faq: Array.isArray(c.faq) ? c.faq : [],
        });
      }
      return;
    }
    // 新建：以内置文案为初始值
    const targetKey = key ?? '';
    setEditing(null);
    if (scope === 'panel') {
      const b = builtinPanel(targetKey);
      setPanelForm(b ?? { what: '', how: [], tip: '' });
    } else {
      const b = builtinRole(targetKey);
      setRoleForm(b ?? { intro: '', scope: '', firstSteps: [], faq: [] });
    }
    setEditing({ id: '', scope, key: targetKey, role: 'all', content: {}, status: 'draft', updated_at: '', published_at: null });
  }

  async function save() {
    if (!editing) return;
    setBusy(true);
    try {
      const content = editing.scope === 'panel'
        ? ({ what: panelForm.what, how: panelForm.how, tip: panelForm.tip } as unknown as Record<string, unknown>)
        : ({ intro: roleForm.intro, scope: roleForm.scope, firstSteps: roleForm.firstSteps, faq: roleForm.faq } as unknown as Record<string, unknown>);
      await guideApi.save({ scope: editing.scope, key: editing.key, role: editing.role, content });
      message.success('已保存为草稿，点「发布」后才会对师生生效');
      await load();
    } catch (e) {
      message.error(e instanceof Error ? e.message : '保存失败');
    } finally {
      setBusy(false);
    }
  }

  async function publish(id: string) {
    try {
      await guideApi.publish(id);
      message.success('已发布，前台立即生效');
      await load();
    } catch (e) {
      message.error(e instanceof Error ? e.message : '发布失败');
    }
  }

  async function unpublish(id: string) {
    try {
      await guideApi.unpublish(id);
      message.success('已撤回，前台回退到内置文案');
      await load();
    } catch (e) {
      message.error(e instanceof Error ? e.message : '撤回失败');
    }
  }

  const panelKeys = Object.keys(PANEL_GUIDES);
  const roleKeys = Object.keys(ROLE_GUIDES) as GuideRole[];

  return (
    <div className="stack">
      <h1 className="page-title">工作台教程文案</h1>
      <p className="meta">
        面板说明与三套角色上手步骤都可在这里改。改动先落草稿，点「发布」才对师生生效；
        没有已发布版本时，前台自动使用内置文案，不会开天窗。
      </p>

      <Card size="small">
        <Space wrap style={{ marginBottom: 12 }}>
          <Segmented
            value={scope}
            onChange={(v) => setScope(String(v) as 'panel' | 'role')}
            options={[
              { label: '面板说明', value: 'panel' },
              { label: '角色上手文案', value: 'role' },
            ]}
          />
          <Button size="small" onClick={() => void load()}>刷新</Button>
          <Button
            size="small"
            type="primary"
            disabled={!scope}
            onClick={() => openEditor(null, scope === 'panel' ? panelKeys[0] : roleKeys[0])}
          >
            新建 / 从内置文案重置
          </Button>
        </Space>

        <Table
          rowKey={(r) => r.id || `${r.scope}-${r.key}`}
          size="small"
          loading={loading}
          dataSource={filtered}
          pagination={false}
          locale={{ emptyText: '还没有自定义文案，当前全部使用内置文案' }}
          columns={[
            {
              title: '条目', key: 'k', width: 220,
              render: (_: unknown, r: GuideContentItem) => (
                <Space wrap>
                  <strong>
                    {r.scope === 'panel'
                      ? (PANEL_GUIDES[r.key]?.title ?? r.key)
                      : `${ROLE_TEXT[r.key as GuideRole] ?? r.key}版`}
                  </strong>
                  <span className="meta">{r.key}</span>
                </Space>
              ),
            },
            {
              title: '状态', dataIndex: 'status', key: 'status', width: 110,
              render: (v: string) => (
                <Tag color={v === 'published' ? 'green' : 'orange'}>{v === 'published' ? '已发布' : '草稿'}</Tag>
              ),
            },
            {
              title: '更新时间', dataIndex: 'updated_at', key: 'updated_at', width: 170,
              render: (v: string) => (v ? new Date(v).toLocaleString('zh-CN', { hour12: false }) : '—'),
            },
            {
              title: '操作', key: 'op', width: 220,
              render: (_: unknown, r: GuideContentItem) => (
                <Space size={4}>
                  <Button size="small" type="link" onClick={() => openEditor(r)}>编辑</Button>
                  {r.id && r.status !== 'published' ? (
                    <Button size="small" type="link" onClick={() => void publish(r.id)}>发布</Button>
                  ) : null}
                  {r.id && r.status === 'published' ? (
                    <Popconfirm
                      title="撤回后前台会回退到内置文案"
                      onConfirm={() => void unpublish(r.id)}
                    >
                      <Button size="small" type="link">撤回</Button>
                    </Popconfirm>
                  ) : null}
                </Space>
              ),
            },
          ]}
        />

        <div style={{ marginTop: 12 }}>
          <strong className="meta">可新建的条目：</strong>
          <Space wrap style={{ marginTop: 6 }}>
            {(scope === 'panel' ? panelKeys : roleKeys).map((k) => (
              <Button key={k} size="small" onClick={() => openEditor(null, k)}>
                {scope === 'panel' ? (PANEL_GUIDES[k]?.title ?? k) : `${ROLE_TEXT[k as GuideRole]}版`}
              </Button>
            ))}
          </Space>
        </div>
      </Card>

      <Modal
        title={editing ? `编辑文案：${editing.key}` : '新建文案'}
        open={editing !== null}
        onCancel={() => setEditing(null)}
        onOk={() => void save()}
        okText="保存为草稿"
        confirmLoading={busy}
        width={720}
        destroyOnClose
      >
        {editing?.scope === 'panel' ? (
          <Space direction="vertical" style={{ width: '100%' }}>
            <div className="meta" style={{ marginBottom: 4 }}>这是什么</div>
            <Input.TextArea
              rows={3}
              value={panelForm.what}
              onChange={(e) => setPanelForm({ ...panelForm, what: e.target.value })}
            />
            <div>
              <div className="meta" style={{ marginBottom: 4 }}>第一次进来按什么顺序点（每行一步）</div>
              <Input.TextArea
                rows={4}
                value={panelForm.how.join('\n')}
                onChange={(e) => setPanelForm({ ...panelForm, how: e.target.value.split('\n') })}
              />
            </div>
            <div className="meta" style={{ marginBottom: 4 }}>易踩的坑</div>
            <Input.TextArea
              rows={2}
              value={panelForm.tip}
              onChange={(e) => setPanelForm({ ...panelForm, tip: e.target.value })}
            />
          </Space>
        ) : (
          <Space direction="vertical" style={{ width: '100%' }}>
            <div className="meta" style={{ marginBottom: 4 }}>一句话介绍</div>
            <Input.TextArea
              rows={3}
              value={roleForm.intro}
              onChange={(e) => setRoleForm({ ...roleForm, intro: e.target.value })}
            />
            <div className="meta" style={{ marginBottom: 4 }}>可见范围</div>
            <Input.TextArea
              rows={2}
              value={roleForm.scope}
              onChange={(e) => setRoleForm({ ...roleForm, scope: e.target.value })}
            />
            <div>
              <div className="meta" style={{ marginBottom: 4 }}>上手步骤</div>
              {roleForm.firstSteps.map((s, i) => (
                <Space key={i} direction="vertical" style={{ width: '100%', marginBottom: 6 }}>
                  <Input
                    addonBefore={`第 ${i + 1} 步`}
                    value={s.title}
                    onChange={(e) => {
                      const next = [...roleForm.firstSteps];
                      next[i] = { ...next[i], title: e.target.value };
                      setRoleForm({ ...roleForm, firstSteps: next });
                    }}
                  />
                  <Input
                    value={s.desc}
                    placeholder="说明"
                    onChange={(e) => {
                      const next = [...roleForm.firstSteps];
                      next[i] = { ...next[i], desc: e.target.value };
                      setRoleForm({ ...roleForm, firstSteps: next });
                    }}
                  />
                </Space>
              ))}
              <Button
                size="small"
                onClick={() => setRoleForm({ ...roleForm, firstSteps: [...roleForm.firstSteps, { title: '', desc: '' }] })}
              >
                添加步骤
              </Button>
            </div>
            <div>
              <div className="meta" style={{ marginBottom: 4 }}>常见问题</div>
              {roleForm.faq.map((f, i) => (
                <Space key={i} direction="vertical" style={{ width: '100%', marginBottom: 6 }}>
                  <Input
                    addonBefore="问"
                    value={f.q}
                    onChange={(e) => {
                      const next = [...roleForm.faq];
                      next[i] = { ...next[i], q: e.target.value };
                      setRoleForm({ ...roleForm, faq: next });
                    }}
                  />
                  <Input.TextArea
                    rows={2}
                    value={f.a}
                    onChange={(e) => {
                      const next = [...roleForm.faq];
                      next[i] = { ...next[i], a: e.target.value };
                      setRoleForm({ ...roleForm, faq: next });
                    }}
                  />
                </Space>
              ))}
              <Button
                size="small"
                onClick={() => setRoleForm({ ...roleForm, faq: [...roleForm.faq, { q: '', a: '' }] })}
              >
                添加问题
              </Button>
            </div>
          </Space>
        )}
        <div className="meta" style={{ marginTop: 10 }}>
          保存后状态为「草稿」，需要在列表里点「发布」才会生效。
        </div>
      </Modal>

      {!loading && filtered.length === 0 ? (
        <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="当前没有自定义文案" />
      ) : null}
    </div>
  );
}
