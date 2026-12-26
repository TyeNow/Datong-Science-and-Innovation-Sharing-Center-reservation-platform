import { Button, DatePicker, Divider, Input, Modal, Radio, Select, Space, Table, Tag } from 'antd';
import dayjs from 'dayjs';
import { useState } from 'react';
import {
  labFloorPlanApi,
  type FloorCell,
  type FloorPlan,
  type OccupancyState,
  type SettableLabState,
} from '../../../services/suite';
import { getUser } from '../../../stores/session';
import { LoadBox, Panel, StatCard, asText, fmtDay, notifyErr, notifyOk, useLoader } from './HubCommon';

/**
 * V2.4 · 实验室实时占用平面图（灵感 8）
 *
 * 之前「今日看板」是一张表：实验室名、编号、今日预约数。
 * 但值班老师真正想知道的是「哪间现在有人在用」—— 这需要空间感，表格给不了。
 *
 * V2.4.32：把状态设置放回图本身。
 * 管理员点一下格子就能改场地状态，不用再跳到「实验室与节次」翻表格。
 * 刻意把「可设置」和「自动算」分开：
 *  - 可设置：开放 / 未开放 / 维护中（长期场地属性，直接决定能不能预约）、
 *             即将使用（临时预留，带备注与生效期）。
 *  - 自动算：使用中 / 待审核 / 空闲由当天预约实时派生，
 *             不提供手工写入口 —— 手写一个「使用中」会和预约记录对不上。
 * 学生端只看到「有人用 / 没人用」，不显示具体是谁，也不显示设置区。
 */

const STATE_TONE: Record<OccupancyState, string> = {
  busy: 'red',
  upcoming: 'blue',
  pending: 'gold',
  idle: 'green',
  closed: 'default',
  maintenance: 'purple',
};

const STATE_LABEL: Record<OccupancyState, string> = {
  busy: '使用中',
  upcoming: '即将使用',
  pending: '待审核',
  idle: '空闲',
  closed: '未开放',
  maintenance: '维护中',
};

const OPEN_STATUS_LABEL: Record<string, string> = {
  open: '开放预约',
  closed: '未开放',
  maintenance: '维护中',
};

const SETTABLE_OPTIONS: Array<{ value: SettableLabState; label: string }> = [
  { value: 'open', label: '开放预约' },
  { value: 'closed', label: '未开放' },
  { value: 'maintenance', label: '维护中' },
  { value: 'upcoming', label: '即将使用（预留）' },
];

/** 从格子当前状态反推管理员上次设的是哪一项，避免把派生状态当成可写状态。 */
function toSettable(cell: FloorCell): SettableLabState {
  if (cell.manual_state === 'upcoming') return 'upcoming';
  if (cell.open_status === 'maintenance') return 'maintenance';
  if (cell.open_status === 'closed') return 'closed';
  return 'open';
}

const STATE_HINT: Record<SettableLabState, string> = {
  open: '恢复正常预约。格子颜色改由当天预约实时决定，不再显示维护/未开放。',
  closed: '场地不开放，新的预约会被拦下，格子固定显示「未开放」。',
  maintenance: '场地维护中，新的预约会被拦下，格子固定显示「维护中」。',
  upcoming: '临时预告「马上有人来」，用于还没进系统的使用安排；不改变可预约性，到期后自动恢复自动判定。',
};

export function LabFloorPlanPanel() {
  const [date, setDate] = useState<string | undefined>();
  const overview = useLoader(() => labFloorPlanApi.plans(date ? { date } : {}), [date]);
  const [building, setBuilding] = useState<string | undefined>();
  const [detail, setDetail] = useState<FloorCell | null>(null);
  const canManage = getUser()?.role === 'admin';

  const plans = overview.data?.items ?? [];
  const shown = building ? plans.filter((p) => p.building === building) : plans;
  const states = overview.data?.states ?? [];
  const summary = overview.data?.summary;

  return (
    <div className="v2hub-stack">
      <div className="v2hub-stats v2hub-stats--4">
        <StatCard label="实验室" value={summary?.total_labs ?? 0} hint="全楼可用房间" tone="blue" />
        <StatCard label="正在使用" value={summary?.busy ?? 0} hint="此刻有人在用" tone="green" />
        <StatCard label="空闲" value={summary?.idle ?? 0} hint="今天没有预约" tone="gold" />
        <StatCard label="待审核" value={summary?.pending ?? 0} hint="还有待批的占位" tone="purple" />
      </div>

      <Panel
        title="实时占用平面图"
        extra={
          <Space size={6} wrap>
            <DatePicker
              size="small"
              onChange={(v) => setDate(v ? v.format('YYYY-MM-DD') : undefined)}
              placeholder="今天"
            />
            <Select
              size="small"
              style={{ width: 110 }}
              allowClear
              placeholder="全部楼层"
              value={building || undefined}
              onChange={(v) => setBuilding(v ?? undefined)}
              options={plans.map((p) => ({ value: p.building, label: p.building }))}
            />
            <Button size="small" onClick={() => void overview.reload()}>刷新</Button>
          </Space>
        }
      >
        <LoadBox
          loading={overview.loading}
          error={overview.error}
          empty={plans.length === 0}
          emptyText="还没有实验室信息。导入实验室台账后这里会自动出现平面图。"
          onRetry={overview.reload}
        >
          <div className="lfp-legend">
            {states.map((s) => (
              <span key={s.key} className="lfp-legend-item">
                <Tag color={STATE_TONE[s.key]}>{s.label}</Tag>
                <span className="meta">{s.count} 间 · {s.note}</span>
              </span>
            ))}
          </div>

          <div className="meta" style={{ marginBottom: 10 }}>
            {canManage
              ? '管理员直接点格子即可设置这间实验室的状态（开放 / 未开放 / 维护中 / 即将使用预留），不必再去「实验室与节次」。'
              : '点击格子可查看这间实验室的当前状态与今日安排。'}
            {' '}使用中、待审核、空闲由当天预约自动算出，不提供手工改写。
          </div>

          {shown.map((p) => (
            <FloorPlanView key={`${p.building}-${p.id ?? 'auto'}`} plan={p} onPick={setDetail} />
          ))}

          <div className="meta" style={{ marginTop: 12 }}>
            颜色只反映此刻的状态，不折算成分数，也不排名次。想看「谁最抢手」请用「实验室数字孪生」里的使用率热力。
          </div>
        </LoadBox>
      </Panel>

      <Modal
        open={Boolean(detail)}
        title={detail ? `${detail.lab_name}（${detail.room_code}）` : ''}
        onCancel={() => setDetail(null)}
        footer={<Button onClick={() => setDetail(null)}>关闭</Button>}
        width={560}
      >
        {detail ? (
          <LabDetail
            key={detail.lab_id}
            cell={detail}
            canManage={canManage}
            onChanged={async () => {
              await overview.reload();
              setDetail(null);
            }}
          />
        ) : null}
      </Modal>
    </div>
  );
}

function LabDetail(props: {
  cell: FloorCell;
  canManage: boolean;
  onChanged: () => Promise<void>;
}) {
  const { cell, canManage } = props;
  const [state, setState] = useState<SettableLabState>(toSettable(cell));
  const [note, setNote] = useState(cell.status_note ?? '');
  const [until, setUntil] = useState<string | undefined>(
    cell.status_valid_until ? String(cell.status_valid_until).slice(0, 10) : undefined,
  );
  const [saving, setSaving] = useState(false);

  // 用 key={cell.lab_id} 让切换格子时重新挂载组件，表单初值直接来自 useState，
  // 不需要 useEffect 同步 props —— 那会在用户编辑到一半时被父组件 render 覆盖。

  async function save() {
    setSaving(true);
    try {
      const body: { state: SettableLabState; note?: string; valid_until?: string } = { state };
      if (state === 'upcoming') {
        if (note.trim()) body.note = note.trim();
        if (until) body.valid_until = until;
      }
      const res = await labFloorPlanApi.setLabStatus(cell.lab_id, body);
      notifyOk(res.message);
      await props.onChanged();
    } catch (e) {
      notifyErr(e instanceof Error ? e.message : '保存失败');
    } finally {
      setSaving(false);
    }
  }

  async function clearOverride() {
    setSaving(true);
    try {
      await labFloorPlanApi.clearLabStatus(cell.lab_id);
      notifyOk('已清除临时标记，恢复自动判定');
      await props.onChanged();
    } catch (e) {
      notifyErr(e instanceof Error ? e.message : '清除失败');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="lfp-detail">
      <div>
        当前状态：
        <Tag color={STATE_TONE[cell.state]}>{STATE_LABEL[cell.state]}</Tag>
        {cell.state_source === 'override' ? <Tag color="blue">管理员预留</Tag> : null}
        {cell.state_source === 'lab' ? <Tag>场地状态</Tag> : null}
      </div>
      <div>今日预约：{cell.occupancy} 次</div>
      {cell.periods.length ? <div>涉及节次：{cell.periods.join('、')}</div> : null}
      {cell.current_user ? (
        <div>现在使用：{cell.current_user}{cell.current_ends_at ? `（至 ${fmtDay(cell.current_ends_at)}）` : ''}</div>
      ) : null}
      {cell.next_user ? (
        <div>下一场：{cell.next_user}{cell.next_at ? `（${fmtDay(cell.next_at)}）` : ''}</div>
      ) : null}
      <div>
        场地开放状态：{OPEN_STATUS_LABEL[cell.open_status] ?? cell.open_status}
        {cell.capacity ? ` · 容纳 ${cell.capacity} 人` : ''}
      </div>
      {cell.status_note ? <div>预留备注：{cell.status_note}</div> : null}
      {cell.status_valid_until ? <div>预留生效至：{String(cell.status_valid_until).slice(0, 10)}</div> : null}
      {cell.status_set_by ? <div>设置人：{cell.status_set_by}</div> : null}

      {canManage ? (
        <>
          <Divider style={{ margin: '14px 0' }} />
          <div style={{ marginBottom: 8 }}>
            <strong>直接设置状态</strong>
            <div className="meta">改动立即生效并同步到预约入口；「使用中 / 待审核 / 空闲」仍由预约自动判定。</div>
          </div>
          <Radio.Group
            value={state}
            onChange={(e) => setState(e.target.value as SettableLabState)}
            style={{ marginBottom: 8 }}
          >
            {SETTABLE_OPTIONS.map((o) => (
              <Radio.Button key={o.value} value={o.value}>{o.label}</Radio.Button>
            ))}
          </Radio.Group>
          <div className="meta" style={{ marginBottom: 10 }}>{STATE_HINT[state]}</div>
          {state === 'upcoming' && cell.open_status !== 'open' ? (
            <div className="safety-note safety-note--compact" role="note" style={{ marginBottom: 10 }}>
              <span className="safety-note-icon" aria-hidden="true">!</span>
              <p>
                这间实验室当前是「{OPEN_STATUS_LABEL[cell.open_status] ?? cell.open_status}」，属于场地硬状态。
                预留标记会保存，但平面图<strong>不会</strong>显示「即将使用」——未开放 / 维护中的场地不能被临时预告盖住。
                要让它显示，请先把状态设为「开放预约」。
              </p>
            </div>
          ) : null}
          {state === 'upcoming' ? (
            <Space direction="vertical" style={{ width: '100%' }} size={8}>
              <Input.TextArea
                rows={2}
                maxLength={200}
                placeholder="预留说明，如「初三(2)班下午来做电路实验」"
                value={note}
                onChange={(e) => setNote(e.target.value)}
              />
              <DatePicker
                style={{ width: '100%' }}
                placeholder="生效至（留空 = 仅今天）"
                value={until ? dayjs(until) : null}
                onChange={(v) => setUntil(v ? v.format('YYYY-MM-DD') : undefined)}
              />
            </Space>
          ) : null}
          <Space wrap style={{ marginTop: 12 }}>
            <Button type="primary" loading={saving} onClick={() => void save()}>保存设置</Button>
            {cell.manual_state ? (
              <Button loading={saving} onClick={() => void clearOverride()}>清除临时标记</Button>
            ) : null}
          </Space>
        </>
      ) : null}
    </div>
  );
}

function FloorPlanView(props: { plan: FloorPlan; onPick: (c: FloorCell) => void }) {
  const plan = props.plan;
  const cols = Math.max(1, plan.cols);
  const rows = Math.max(1, ...plan.cells.map((c) => c.y + c.h));
  const gridCells: (FloorCell | null)[] = [];
  for (let y = 0; y < rows; y += 1) {
    for (let x = 0; x < cols; x += 1) {
      gridCells.push(plan.cells.find((c) => c.x === x && c.y === y) ?? null);
    }
  }

  return (
    <div className="lfp-plan">
      <div className="lfp-plan-head">
        <strong>{plan.title}</strong>
        {plan.auto_layout ? <Tag color="default">自动排布</Tag> : <Tag color="blue">已保存底图</Tag>}
      </div>
      {plan.note ? <div className="meta">{plan.note}</div> : null}
      <div
        className="lfp-grid"
        style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }}
      >
        {gridCells.map((c, i) =>
          c ? (
            <button
              type="button"
              key={`${c.lab_id}-${i}`}
              className={`lfp-cell lfp-cell--${c.state}`}
              style={{ gridColumn: `span ${c.w}`, gridRow: `span ${c.h}` }}
              onClick={() => props.onPick(c)}
            >
              <span className="lfp-cell-name">{c.label}</span>
              <span className="lfp-cell-code">{c.room_code}</span>
              <span className="lfp-cell-state">{STATE_LABEL[c.state]}</span>
            </button>
          ) : (
            <div key={`empty-${i}`} className="lfp-cell lfp-cell--empty" />
          ),
        )}
      </div>
    </div>
  );
}

export function LabFloorPlanHistoryPanel() {
  const history = useLoader(() => labFloorPlanApi.history({ limit: 20 }), []);
  const [busy, setBusy] = useState(false);
  const items = history.data?.items ?? [];

  async function takeSnapshot() {
    setBusy(true);
    try {
      const out = await labFloorPlanApi.snapshot();
      notifyOk(out.saved ? `已记录 ${out.saved} 条占用状态` : '暂无可记录的数据');
      history.reload();
    } catch (e) {
      notifyErr(e instanceof Error ? e.message : '记录失败');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Panel
      title="占用快照回看"
      extra={
        <Space size={6} wrap>
          <Button size="small" loading={busy} onClick={() => void takeSnapshot()}>记录当前状态</Button>
          <Button size="small" onClick={() => void history.reload()}>刷新</Button>
        </Space>
      }
    >
      <LoadBox
        loading={history.loading}
        error={history.error}
        empty={items.length === 0}
        emptyText="还没有快照。点「记录当前状态」会留下一份，便于之后回看当时各间实验室的情况。"
        onRetry={history.reload}
      >
        <Table
          size="small"
          rowKey="id"
          pagination={{ pageSize: 8, showSizeChanger: false }}
          dataSource={items}
          columns={[
            { title: '楼层', dataIndex: 'building', width: 90 },
            { title: '实验室', dataIndex: 'lab_name', width: 160 },
            { title: '编号', dataIndex: 'room_code', width: 100 },
            {
              title: '状态',
              dataIndex: 'state',
              width: 110,
              render: (v: string) => (
                <Tag color={STATE_TONE[v as OccupancyState] ?? 'default'}>
                  {STATE_LABEL[v as OccupancyState] ?? asText(v)}
                </Tag>
              ),
            },
            { title: '记录时间', dataIndex: 'taken_at', width: 160, render: (v: string) => fmtDay(v) },
          ]}
        />
        <div className="meta" style={{ marginTop: 10 }}>
          快照只记状态与人数，不记评价、不生成结论。
        </div>
      </LoadBox>
    </Panel>
  );
}
