import { Button, Input, Modal, Popconfirm, Select, Space, Tag, Timeline } from 'antd';
import { Fragment, useState } from 'react';
import { v2Api } from '../../../services/v2';
import { v2extApi, type V2Row } from '../../../services/v2ext';
import type { RecordFieldKey, V2RecordBody } from '../../../types/v2';
import { LoadBox, Panel, StatCard, asList, asText, fmtDay, notifyErr, notifyOk, useLoader } from './HubCommon';

const QUICK_FIELDS: { key: RecordFieldKey; label: string; placeholder: string }[] = [
  { key: 'question', label: '想到一个问题', placeholder: '刚才看到什么，想问什么？' },
  { key: 'hypothesis', label: '我猜', placeholder: '可能因为……' },
  { key: 'plan', label: '打算怎么做', placeholder: '步骤、变量、器材' },
  { key: 'failure_note', label: '失败 / 不顺利', placeholder: '哪一步没成，为什么' },
  { key: 'iteration_note', label: '改了什么', placeholder: '改前改后的差别' },
  { key: 'reflection', label: '一句话反思', placeholder: '下次要注意什么' },
];

const MOODS = [
  { value: 'inspired', label: '有灵感' },
  { value: 'stuck', label: '卡住了' },
  { value: 'breakthrough', label: '有突破' },
  { value: 'calm', label: '平静记录' },
];

export function QuickPanel() {
  const [keyword, setKeyword] = useState('');
  const [applied, setApplied] = useState('');
  const [month, setMonth] = useState<string | undefined>();
  const [tag, setTag] = useState<string | undefined>();
  const [editing, setEditing] = useState<V2Row | null>(null);
  const [promoting, setPromoting] = useState<V2Row | null>(null);
  const [newTitle, setNewTitle] = useState('');
  const [tags, setTags] = useState<string[]>([]);
  const [mood, setMood] = useState<string | undefined>();
  const [location, setLocation] = useState('');
  const [reflection, setReflection] = useState('');
  const [recordOpen, setRecordOpen] = useState(false);
  const [quickForm, setQuickForm] = useState<V2RecordBody>({});
  const [busy, setBusy] = useState(false);

  const stats = useLoader(() => v2extApi.quickStats(), []);
  const list = useLoader(
    () => v2extApi.quick({ keyword: applied, month, tag, limit: 100 }),
    [applied, month, tag],
  );

  const groups = list.data?.groups ?? {};
  const months = Object.keys(groups).sort().reverse();

  function openEdit(r: V2Row) {
    setEditing(r);
    setTags(asList<string>(r.tags));
    setMood(asText(r.mood) || undefined);
    setLocation(asText(r.location));
    setReflection(asText(r.reflection));
  }

  async function saveEdit() {
    if (!editing) return;
    setBusy(true);
    try {
      await v2extApi.patchQuick(asText(editing.id), { tags, mood, location, reflection });
      notifyOk('随手记已更新');
      setEditing(null);
      list.reload();
      stats.reload();
    } catch (e) {
      notifyErr(e instanceof Error ? e.message : '保存失败');
    } finally {
      setBusy(false);
    }
  }

  async function promote() {
    if (!promoting) return;
    setBusy(true);
    try {
      await v2extApi.promoteQuick(asText(promoting.id), newTitle.trim());
      notifyOk('已升级为正式课题');
      setPromoting(null);
      setNewTitle('');
      list.reload();
      stats.reload();
    } catch (e) {
      notifyErr(e instanceof Error ? e.message : '转换失败');
    } finally {
      setBusy(false);
    }
  }

  async function saveRecord() {
    const body = Object.fromEntries(
      Object.entries(quickForm).map(([k, v]) => [k, (v ?? '').trim()]).filter(([, v]) => v),
    ) as V2RecordBody;
    if (Object.keys(body).length === 0) {
      notifyErr('至少写一项，随手记才有价值');
      return;
    }
    setBusy(true);
    try {
      await v2Api.createQuickRecord(body);
      notifyOk('已记下，会自动归入「我的随手记」课题');
      setRecordOpen(false);
      setQuickForm({});
      list.reload();
      stats.reload();
    } catch (e) {
      notifyErr(e instanceof Error ? e.message : '保存失败');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="v2hub-stack">
      <div className="v2hub-stats v2hub-stats--4">
        <StatCard label="随手记总数" value={stats.data?.total ?? 0} hint="全部碎片记录" tone="blue" />
        <StatCard label="本月新增" value={stats.data?.this_month ?? 0} hint="当月记录" tone="green" />
        <StatCard label="已打标签" value={stats.data?.tagged ?? 0} hint="便于检索" tone="purple" />
        <StatCard label="连续记录" value={`${stats.data?.streak ?? 0} 天`} hint="按自然日推算" tone="gold" />
      </div>

      <Panel title="随手记时间轴" extra={<span className="meta">按月归集 · 支持标签、心情、地点与一键转课题</span>}>
        <Space wrap size={8} style={{ marginBottom: 12 }}>
          <Input
            placeholder="搜索问题 / 方案 / 反思"
            style={{ width: 210 }}
            value={keyword}
            allowClear
            onChange={(e) => setKeyword(e.target.value)}
            onPressEnter={() => setApplied(keyword.trim())}
          />
          <Select
            allowClear
            placeholder="月份"
            style={{ width: 140 }}
            value={month}
            onChange={setMonth}
            options={months.map((m) => ({ value: m, label: m }))}
          />
          <Input
            placeholder="按标签"
            style={{ width: 130 }}
            value={tag}
            onChange={(e) => setTag(e.target.value.trim() || undefined)}
          />
          <Button type="primary" onClick={() => setApplied(keyword.trim())}>筛选</Button>
          <Button onClick={list.reload}>刷新</Button>
          <Button type="primary" onClick={() => setRecordOpen(true)}>记一条</Button>
        </Space>

        <LoadBox
          loading={list.loading}
          error={list.error}
          empty={months.length === 0}
          emptyText="还没有随手记，去「随手记」记一条"
          onRetry={list.reload}
        >
          <Timeline
            items={months.flatMap((m) =>
              asList(groups[m]).map((r) => ({
                children: (
                  <div className="v2hub-quick-item" key={asText(r.id)}>
                    <div className="v2hub-quick-head">
                      <Tag color="blue">{m}</Tag>
                      <strong>{asText(r.question) || asText(r.project_title, '随手记')}</strong>
                      <span className="meta">{fmtDay(r.happened_at ?? r.created_at)}</span>
                    </div>
                    {asText(r.plan) ? <p>方案：{asText(r.plan).slice(0, 140)}</p> : null}
                    {asText(r.reflection) ? <p>反思：{asText(r.reflection).slice(0, 140)}</p> : null}
                    <div className="v2hub-tags">
                      {asList<string>(r.tags).map((t) => <Tag key={t}>{t}</Tag>)}
                      {r.mood ? <Tag color="gold">{MOODS.find((x) => x.value === r.mood)?.label ?? asText(r.mood)}</Tag> : null}
                      {r.location ? <Tag color="cyan">{asText(r.location)}</Tag> : null}
                    </div>
                    <Space size={4} style={{ marginTop: 8 }}>
                      <Button size="small" onClick={() => openEdit(r)}>编辑</Button>
                      <Button size="small" type="primary" ghost onClick={() => {
                        setPromoting(r);
                        setNewTitle(asText(r.question).slice(0, 60));
                      }}>升级为课题</Button>
                      <Popconfirm
                        title="删除这条随手记？"
                        description="删除后不再出现在时间轴与统计中。"
                        okText="删除"
                        okButtonProps={{ danger: true }}
                        onConfirm={() => void v2extApi.deleteQuick(asText(r.id)).then(() => {
                          notifyOk('随手记已删除');
                          list.reload();
                          stats.reload();
                        }).catch(() => notifyErr('删除失败'))}
                      >
                        <Button size="small" type="link" danger>删除</Button>
                      </Popconfirm>
                    </Space>
                  </div>
                ),
              })),
            )}
          />
        </LoadBox>
      </Panel>

      <Modal
        title="记一条随手记"
        open={recordOpen}
        onCancel={() => setRecordOpen(false)}
        onOk={() => void saveRecord()}
        okText="保存"
        confirmLoading={busy}
        destroyOnClose
      >
        <div className="v2hub-form">
          {QUICK_FIELDS.map((f) => (
            <Fragment key={f.key}>
              <label>{f.label}</label>
              <Input.TextArea
                rows={f.key === 'plan' ? 3 : 2}
                maxLength={4000}
                placeholder={f.placeholder}
                value={quickForm[f.key] ?? ''}
                onChange={(e) => setQuickForm({ ...quickForm, [f.key]: e.target.value })}
              />
            </Fragment>
          ))}
        </div>
      </Modal>

      <Modal
        title="编辑随手记"
        open={!!editing}
        onCancel={() => setEditing(null)}
        onOk={() => void saveEdit()}
        confirmLoading={busy}
        okText="保存"
        destroyOnClose
      >
        <div className="v2hub-form">
          <label>标签（回车添加）</label>
          <Select mode="tags" style={{ width: '100%' }} value={tags} onChange={(v) => setTags(v.slice(0, 12))} />
          <label>心情</label>
          <Select allowClear style={{ width: '100%' }} value={mood} onChange={setMood} options={MOODS} />
          <label>地点</label>
          <Input value={location} onChange={(e) => setLocation(e.target.value)} placeholder="如：实1-03 化学吊装实验室" />
          <label>反思</label>
          <Input.TextArea rows={3} maxLength={2000} value={reflection} onChange={(e) => setReflection(e.target.value)} />
        </div>
      </Modal>

      <Modal
        title="升级为正式课题"
        open={!!promoting}
        onCancel={() => setPromoting(null)}
        onOk={() => void promote()}
        confirmLoading={busy}
        okText="创建课题"
        destroyOnClose
      >
        <p className="muted">原随手记会转为该课题的第一份实验档案，内容不会丢失。</p>
        <Input value={newTitle} onChange={(e) => setNewTitle(e.target.value)} placeholder="课题名称" maxLength={160} />
      </Modal>
    </div>
  );
}
