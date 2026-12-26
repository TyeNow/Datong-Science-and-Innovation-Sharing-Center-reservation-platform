import { Button, DatePicker, Drawer, Input, InputNumber, Select, Space, Table, Tag } from 'antd';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { equipmentApi, type UsageDetailRow, type UsageRow } from '../../../services/equipment';
import { suiteApi, type SuiteRow } from '../../../services/suite';
import { LoadBox, Panel, StatCard, asList, asText, fmtDay, notifyErr, notifyOk, useLoader } from './HubCommon';
import { EquipmentLoanPanel } from './EquipmentLoanPanel';

/**
 * V2.2 · 实验室数字孪生
 *
 * 今日看板 + 使用率热力 + **器材使用率（可溯源）** + 危化品领用归还 + 异常占用告警。
 *
 * 本轮改动（B 组）：
 *  - 旧的「设备台账」面板整体移除，器材维护搬到后台「实验室编辑 → 器材」页签（B2/B1i）；
 *  - 原实验室看板位置改成「哪个器材用得最多」Top5（默认近 7 天，B1h/B1l），
 *    点击任一项展开抽屉，显示在哪间实验室、被哪个学生、什么时段借用，日期范围可调；
 *  - 支撑线 tab 本身对学生隐藏，使用率接口也做了角色限制（B1k）。
 */

export function LabTwinPanel() {
  const board = useLoader(() => suiteApi.labBoard(), []);
  const heat = useLoader(() => suiteApi.labHeatmap({ days: 30 }), []);
  const consumables = useLoader(() => suiteApi.consumables(), []);
  const [days, setDays] = useState(7);
  const [from, setFrom] = useState<string>();
  const [to, setTo] = useState<string>();
  const usage = useLoader(() => equipmentApi.usage({ days, top: 5, from, to }), [days, from, to]);
  const [detailName, setDetailName] = useState<string | null>(null);
  const detail = useLoader(
    () => equipmentApi.usageDetail({ name: detailName ?? '', days, from, to }),
    [detailName, days, from, to],
  );

  const labs = asList<SuiteRow>(board.data?.labs);
  const upcoming = asList<SuiteRow>(board.data?.upcoming);
  const anomalies = asList<SuiteRow>(board.data?.anomalies);
  const heatLabs = asList<SuiteRow>(heat.data?.labs);
  const daily = asList<SuiteRow>(heat.data?.daily);
  const pending = asList<SuiteRow>(consumables.data?.pending_returns);
  const usageRows = (usage.data?.items ?? []) as UsageRow[];
  const detailRows = (detail.data?.items ?? []) as UsageDetailRow[];
  const maxBookings = Math.max(1, ...heatLabs.map((x) => Number(x.bookings ?? 0)));

  return (
    <div className="v2hub-stack">
      <div className="v2hub-stats v2hub-stats--4">
        <StatCard label="今日预约" value={upcoming.length} hint="待审 + 已批" tone="blue" />
        <StatCard label="异常占用" value={anomalies.length} hint="超时未确认完成" tone="gold" />
        <StatCard label="未归还危化品" value={pending.length} hint="安全闭环待处理" tone="purple" />
        <StatCard label="在用实验室" value={labs.filter((l) => Number(l.today_approved ?? 0) > 0).length} hint="今日有预约" tone="green" />
      </div>

      {anomalies.length > 0 ? (
        <Panel title="异常占用告警" extra={<span className="meta">开始超 2 小时仍未确认完成</span>}>
          <Table
            size="small"
            rowKey="id"
            pagination={false}
            dataSource={anomalies}
            columns={[
              { title: '日期', dataIndex: 'date', width: 110, render: (v: string) => asText(v).slice(0, 10) },
              { title: '开始时间', dataIndex: 'starts_at', width: 150, render: (v: string) => fmtDay(v) },
              { title: '实验室', dataIndex: 'lab_name', width: 150 },
              { title: '申请人', dataIndex: 'user_name', width: 110 },
            ]}
          />
        </Panel>
      ) : null}

      <Panel title="今日看板" extra={<span className="meta">{asText(board.data?.date)}</span>}>
        <LoadBox loading={board.loading} error={board.error} onRetry={board.reload}>
          <Table
            size="small"
            rowKey="id"
            pagination={{ pageSize: 10, showSizeChanger: false }}
            dataSource={labs}
            columns={[
              { title: '实验室', dataIndex: 'name', width: 150 },
              { title: '编号', dataIndex: 'room_code', width: 100 },
              { title: '位置', dataIndex: 'building', width: 120, render: (v: string) => asText(v) || '—' },
              { title: '今日预约', dataIndex: 'today_total', width: 90 },
              { title: '已批', dataIndex: 'today_approved', width: 70 },
              { title: '当前使用', dataIndex: 'current_user', width: 110, render: (v: string) => asText(v) || '—' },
            ]}
          />
        </LoadBox>
      </Panel>

      <Panel
        title="器材使用率 · 用得最多的 Top5"
        extra={
          <Space size={6} wrap>
            <Select
              size="small"
              style={{ width: 110 }}
              value={days}
              onChange={(v) => { setDays(v); setFrom(undefined); setTo(undefined); }}
              options={[
                { value: 7, label: '近 7 天' },
                { value: 30, label: '近 30 天' },
                { value: 90, label: '近 90 天' },
              ]}
            />
            <DatePicker.RangePicker
              size="small"
              onChange={(v) => {
                setFrom(v?.[0]?.format('YYYY-MM-DD'));
                setTo(v?.[1]?.format('YYYY-MM-DD'));
              }}
            />
            <Button size="small" onClick={() => void usage.reload()}>刷新</Button>
          </Space>
        }
      >
        <LoadBox
          loading={usage.loading}
          error={usage.error}
          empty={usageRows.length === 0}
          emptyText="所选时间段内还没有器材借用记录。学生在申请实验里选择器材后，这里就会有数据。"
          onRetry={usage.reload}
        >
          <Table
            size="small"
            rowKey="key"
            pagination={false}
            dataSource={usageRows}
            columns={[
              {
                title: '排名',
                width: 60,
                render: (_: unknown, __: unknown, i: number) => <Tag color={i === 0 ? 'gold' : 'blue'}>{i + 1}</Tag>,
              },
              { title: '器材', dataIndex: 'name', width: 180 },
              { title: '被借用次数', dataIndex: 'use_count', width: 110 },
              { title: '涉及实验室', dataIndex: 'lab_count', width: 110 },
              {
                title: '操作',
                width: 110,
                render: (_: unknown, r: UsageRow) => (
                  <Button size="small" type="link" onClick={() => setDetailName(r.name)}>
                    查看借用明细
                  </Button>
                ),
              },
            ]}
          />
          <div className="meta" style={{ marginTop: 10 }}>
            点击「查看借用明细」可看到具体实验室、学生与借用时段。器材台账已移到
            <Link to="/admin/labs"> 后台实验室编辑 → 器材 </Link>
            页签维护。
          </div>
        </LoadBox>
      </Panel>

      <Drawer
        open={Boolean(detailName)}
        title={detailName ? `「${detailName}」借用明细` : '借用明细'}
        width={760}
        onClose={() => setDetailName(null)}
      >
        <LoadBox loading={detail.loading} error={detail.error} empty={detailRows.length === 0} emptyText="该时间段没有借用记录">
          <Table
            size="small"
            rowKey="id"
            dataSource={detailRows}
            pagination={{ pageSize: 20, showSizeChanger: false }}
            columns={[
              { title: '实验室', dataIndex: 'lab_name', width: 150, render: (v: string) => asText(v) || '—' },
              { title: '学生', dataIndex: 'student_name', width: 110, render: (v: string) => asText(v) || '—' },
              {
                title: '日期',
                dataIndex: 'session_date',
                width: 110,
                render: (v: string) => (v ? asText(v).slice(0, 10) : '—'),
              },
              { title: '时段', dataIndex: 'period_label', width: 150, render: (v: string) => asText(v) || '—' },
              { title: '数量', dataIndex: 'quantity', width: 70 },
              { title: '记录时间', dataIndex: 'created_at', width: 150, render: (v: string) => fmtDay(v) },
            ]}
          />
        </LoadBox>
      </Drawer>

      <Panel title="使用率热力（近 30 天）" extra={<span className="meta">颜色越深越抢手</span>}>
        <LoadBox loading={heat.loading} error={heat.error} empty={heatLabs.length === 0} onRetry={heat.reload}>
          <div className="suite-heatmap">
            {heatLabs.map((l) => {
              const n = Number(l.bookings ?? 0);
              const level = n === 0 ? 0 : Math.ceil((n / maxBookings) * 4);
              return (
                <div key={asText(l.id)} className={`suite-heat-cell suite-heat-cell--${level}`}>
                  <strong>{asText(l.name)}</strong>
                  <span>{n} 次</span>
                </div>
              );
            })}
          </div>
          <div className="meta" style={{ marginTop: 10 }}>
            近 30 天共 {daily.length} 天有预约；长期 0 次的实验室可以考虑调整开放时段或合并。
          </div>
        </LoadBox>
      </Panel>

      <ConsumablePanel consumables={consumables} onChanged={consumables.reload} />

      {/* V2.4 · 器材领用 — 归还 — 损耗闭环 */}
      <EquipmentLoanPanel />
    </div>
  );
}

function ConsumablePanel(props: { consumables: ReturnType<typeof useLoader<{ items: SuiteRow[]; pending_returns: SuiteRow[] }>>; onChanged: () => void }) {
  const items = asList<SuiteRow>(props.consumables.data?.items);
  const pending = asList<SuiteRow>(props.consumables.data?.pending_returns);
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({ lab_id: '', student_id: '', name: '', quantity: 1, unit: '份', action: 'take', is_hazardous: false, note: '' });
  const [busy, setBusy] = useState(false);

  async function save() {
    if (!form.name.trim()) {
      notifyErr('请填写耗材名称');
      return;
    }
    setBusy(true);
    try {
      await suiteApi.logConsumable({ ...form, quantity: Number(form.quantity) || 0, is_hazardous: form.is_hazardous });
      notifyOk('领用记录已登记');
      setOpen(false);
      setForm({ lab_id: '', student_id: '', name: '', quantity: 1, unit: '份', action: 'take', is_hazardous: false, note: '' });
      props.onChanged();
    } catch (e) {
      notifyErr(e instanceof Error ? e.message : '登记失败');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Panel
      title="耗材与危化品领用"
      extra={<Button size="small" type="primary" onClick={() => setOpen(true)}>登记领用</Button>}
    >
      {pending.length > 0 ? (
        <div className="suite-alert">
          <strong>{pending.length} 项危化品未归还：</strong>
          {pending.map((p) => `${asText(p.name)}（${asText(p.lab_name)} · ${asText(p.student_name)}）`).join('、')}
        </div>
      ) : null}
      <LoadBox loading={props.consumables.loading} error={props.consumables.error} empty={items.length === 0} emptyText="还没有领用记录">
        <Table
          size="small"
          rowKey="id"
          pagination={{ pageSize: 8, showSizeChanger: false }}
          dataSource={items}
          columns={[
            { title: '时间', dataIndex: 'created_at', width: 150, render: (v: string) => fmtDay(v) },
            { title: '名称', dataIndex: 'name', width: 130 },
            { title: '数量', dataIndex: 'quantity', width: 90, render: (v: number, r: SuiteRow) => `${v ?? 0} ${asText(r.unit)}` },
            { title: '实验室', dataIndex: 'lab_name', width: 130, render: (v: string) => asText(v) || '—' },
            { title: '学生', dataIndex: 'student_name', width: 100, render: (v: string) => asText(v) || '—' },
            {
              title: '危化品', dataIndex: 'is_hazardous', width: 80,
              render: (v: boolean) => (v ? <Tag color="red">是</Tag> : <span className="meta">否</span>),
            },
            {
              title: '归还', dataIndex: 'returned_at', width: 90,
              render: (_v: string, r: SuiteRow) => (asText(r.returned_at)
                ? <Tag color="green">已归还</Tag>
                : asText(r.is_hazardous)
                  ? <Button size="small" type="link" onClick={() => void suiteApi.returnConsumable(asText(r.id)).then(() => {
                      notifyOk('已登记归还');
                      props.onChanged();
                    }).catch(() => notifyErr('操作失败'))}>登记归还</Button>
                  : <span className="meta">—</span>),
            },
          ]}
        />
      </LoadBox>

      {open ? (
        <div className="suite-inline-form">
          <Space wrap>
            <Input style={{ width: 150 }} placeholder="实验室编号 UUID" value={form.lab_id}
              onChange={(e) => setForm({ ...form, lab_id: e.target.value })} />
            <Input style={{ width: 150 }} placeholder="耗材名称" value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })} />
            <InputNumber min={0} style={{ width: 90 }} value={form.quantity}
              onChange={(v) => setForm({ ...form, quantity: Number(v ?? 1) })} />
            <Input style={{ width: 80 }} placeholder="单位" value={form.unit}
              onChange={(e) => setForm({ ...form, unit: e.target.value })} />
            <Select style={{ width: 110 }} value={form.action} onChange={(v) => setForm({ ...form, action: v })}
              options={[{ value: 'take', label: '领用' }, { value: 'return', label: '归还' }]} />
            <Select style={{ width: 110 }} value={form.is_hazardous ? 'yes' : 'no'}
              onChange={(v) => setForm({ ...form, is_hazardous: v === 'yes' })}
              options={[{ value: 'no', label: '普通物品' }, { value: 'yes', label: '危化品' }]} />
            <Button type="primary" loading={busy} onClick={() => void save()}>登记</Button>
            <Button onClick={() => setOpen(false)}>取消</Button>
          </Space>
        </div>
      ) : null}
    </Panel>
  );
}
