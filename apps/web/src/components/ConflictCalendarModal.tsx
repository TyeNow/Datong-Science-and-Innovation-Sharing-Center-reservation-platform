import { Button, DatePicker, Empty, Modal, Select, Spin, Tag, Tooltip, message } from 'antd';
import dayjs, { type Dayjs } from 'dayjs';
import { Fragment, useCallback, useEffect, useMemo, useState } from 'react';
import {
  CalendarOutlined,
  ClockCircleOutlined,
  ExclamationCircleOutlined,
  ReloadOutlined,
} from '../icons';
import {
  conflictCalendarApi,
  SOURCE_LABEL,
  STATUS_LABEL,
  type CalendarCell,
  type CalendarLab,
  type CellStateMeta,
  type ConflictMatrix,
  type ConflictMeta,
} from '../services/conflict-calendar';
import './conflict-calendar.css';

/**
 * V2.9 · 冲突日历
 *
 * 以「实验室 × 节次」矩阵回答：某天各实验室每个节次被谁占用、哪里出现了冲突。
 * 学生 / 教师 / 实验员共用；占用人姓名由后端按角色裁剪，学生端看不到具体是谁。
 *
 * 交互闭环：筛选（楼层 / 实验室 / 日期 / 天数 / 节次）→ 刷新 → 点格子看预约详情 → 继续筛选。
 */
export function ConflictCalendarModal(props: { open: boolean; onClose: () => void }) {
  const { open, onClose } = props;
  const [meta, setMeta] = useState<ConflictMeta | null>(null);
  const [matrix, setMatrix] = useState<ConflictMatrix | null>(null);
  const [loading, setLoading] = useState(false);
  const [metaLoading, setMetaLoading] = useState(false);
  const [date, setDate] = useState<Dayjs>(dayjs());
  const [days, setDays] = useState<number>(1);
  const [building, setBuilding] = useState<string | undefined>(undefined);
  const [labId, setLabId] = useState<string | undefined>(undefined);
  const [periodId, setPeriodId] = useState<string | undefined>(undefined);
  const [activeCell, setActiveCell] = useState<CalendarCell | null>(null);

  const loadMeta = useCallback(async () => {
    setMetaLoading(true);
    try {
      setMeta(await conflictCalendarApi.meta());
    } catch (e) {
      message.error(e instanceof Error ? e.message : '筛选信息加载失败');
    } finally {
      setMetaLoading(false);
    }
  }, []);

  const loadMatrix = useCallback(async () => {
    setLoading(true);
    try {
      setMatrix(await conflictCalendarApi.matrix({
        date: date.format('YYYY-MM-DD'),
        days,
        building,
        lab_id: labId,
        period_id: periodId,
      }));
      setActiveCell(null);
    } catch (e) {
      message.error(e instanceof Error ? e.message : '冲突数据加载失败');
    } finally {
      setLoading(false);
    }
  }, [date, days, building, labId, periodId]);

  useEffect(() => {
    if (open) void loadMeta();
  }, [open, loadMeta]);

  useEffect(() => {
    if (open && meta) void loadMatrix();
  }, [open, meta, loadMatrix]);

  // 楼层变化时，已选实验室若不在该楼层则清空
  const labOptions = useMemo(() => {
    if (!matrix) return [];
    return matrix.labs.filter((l) => !building || l.building === building);
  }, [matrix, building]);

  useEffect(() => {
    if (labId && !labOptions.some((l) => l.id === labId)) setLabId(undefined);
  }, [labOptions, labId]);

  const stateMeta = useMemo(() => {
    const map = new Map<string, CellStateMeta>();
    (meta?.states ?? []).forEach((s) => map.set(s.key, s));
    return map;
  }, [meta]);

  const cellIndex = useMemo(() => {
    const map = new Map<string, CalendarCell>();
    (matrix?.cells ?? []).forEach((c) => map.set(`${c.lab_id}|${c.date}|${c.period_id}`, c));
    return map;
  }, [matrix]);

  // 按楼层给实验室分组
  const labsByBuilding = useMemo(() => {
    const map = new Map<string, CalendarLab[]>();
    (matrix?.labs ?? []).forEach((l) => {
      const key = l.building || '未分区';
      const arr = map.get(key) ?? [];
      arr.push(l);
      map.set(key, arr);
    });
    return Array.from(map.entries());
  }, [matrix]);

  const activeLab = activeCell ? matrix?.labs.find((l) => l.id === activeCell.lab_id) : undefined;
  const activePeriod = activeCell ? matrix?.periods.find((p) => p.id === activeCell.period_id) : undefined;

  // 列 = (日期 × 节次)。单日 days=1 时只有节次一层。
  const columns = useMemo(() => {
    if (!matrix) return [] as { date: string; periodId: string; key: string }[];
    return matrix.dates.flatMap((d) =>
      matrix.periods.map((p) => ({ date: d, periodId: p.id, key: `${d}|${p.id}` })),
    );
  }, [matrix]);

  function renderCell(col: { date: string; periodId: string; key: string }, labId: string) {
    const cell = cellIndex.get(`${labId}|${col.date}|${col.periodId}`);
    if (!cell) return <td key={col.key} className="cc-cell is-muted">—</td>;
    const sm = stateMeta.get(cell.state);
    const tone = cell.conflict ? 'conflict' : cell.state;
    const label = cell.conflict ? '冲突' : sm?.label ?? cell.state;
    const count = cell.bookings.length;
    const title = cell.conflict
      ? `冲突：${cell.conflict_reason ?? ''}`
      : count
        ? `${sm?.label ?? ''} · ${count} 条预约`
        : sm?.note ?? '空闲';
    return (
      <td key={col.key} className={`cc-cell tone-${tone}`}>
        <Tooltip title={title}>
          <button
            type="button"
            className="cc-cell-btn"
            onClick={() => setActiveCell(cell)}
            aria-label={`${col.date} ${label}${count ? `，${count} 条预约` : ''}`}
          >
            {cell.conflict ? <ExclamationCircleOutlined /> : count ? <ClockCircleOutlined /> : null}
            <span>{label}</span>
            {count > 0 ? <em>×{count}</em> : null}
          </button>
        </Tooltip>
      </td>
    );
  }

  return (
    <Modal
      title={
        <span className="cc-title">
          <CalendarOutlined /> 冲突日历
          <span className="cc-title-sub">实验室占用与冲突一览</span>
        </span>
      }
      open={open}
      onCancel={onClose}
      footer={<Button onClick={onClose}>关闭</Button>}
      width="92vw"
      style={{ maxWidth: 1180 }}
      destroyOnClose
      className="cc-modal"
    >
      <div className="cc-wrap">
        <div className="cc-filters">
          <label className="cc-filter">
            <span>起始日期</span>
            <DatePicker value={date} allowClear={false} onChange={(v) => v && setDate(v)} format="YYYY-MM-DD" />
          </label>
          <label className="cc-filter">
            <span>连续天数</span>
            <Select
              value={days}
              onChange={setDays}
              style={{ width: 104 }}
              options={[1, 2, 3, 5, 7].map((d) => ({ value: d, label: d === 1 ? '当天' : `${d} 天` }))}
            />
          </label>
          <label className="cc-filter">
            <span>楼层</span>
            <Select
              allowClear
              placeholder="全部楼层"
              value={building}
              onChange={(v) => setBuilding(v)}
              style={{ width: 130 }}
              loading={metaLoading}
              options={(meta?.buildings ?? []).map((b) => ({ value: b, label: b }))}
            />
          </label>
          <label className="cc-filter">
            <span>实验室</span>
            <Select
              allowClear
              showSearch
              placeholder="全部实验室"
              value={labId}
              onChange={(v) => setLabId(v)}
              style={{ width: 180 }}
              filterOption={(input, option) => String(option?.label ?? '').toLowerCase().includes(input.toLowerCase())}
              options={labOptions.map((l) => ({ value: l.id, label: `${l.room_code} ${l.name}` }))}
            />
          </label>
          <label className="cc-filter">
            <span>节次</span>
            <Select
              allowClear
              placeholder="全部节次"
              value={periodId}
              onChange={(v) => setPeriodId(v)}
              style={{ width: 140 }}
              loading={metaLoading}
              options={(meta?.periods ?? []).map((p) => ({
                value: p.id,
                label: `${p.name} ${p.starts_local}-${p.ends_local}`,
              }))}
            />
          </label>
          <Button icon={<ReloadOutlined />} onClick={() => void loadMatrix()} loading={loading}>刷新</Button>
        </div>

        {matrix ? (
          <div className="cc-summary">
            <span><b>{matrix.summary.total_labs}</b> 间实验室</span>
            <span><b>{matrix.summary.total_cells}</b> 个时段格</span>
            <span className="cc-sum-booked"><b>{matrix.summary.booked_cells}</b> 格已占用</span>
            <span className="cc-sum-conflict"><b>{matrix.summary.conflict_cells}</b> 格冲突 · 涉及 {matrix.summary.conflict_labs} 间</span>
            {!matrix.summary.show_names ? (
              <span className="cc-sum-privacy">学生视角仅显示占用状态，不显示占用人</span>
            ) : null}
          </div>
        ) : null}

        <div className="cc-legend">
          {(meta?.states ?? []).map((s) => (
            <span key={s.key} className={`cc-legend-item tone-${s.key}`}><i />{s.label}</span>
          ))}
        </div>

        <div className="cc-matrix-scroll">
          {loading || metaLoading ? (
            <div className="cc-loading"><Spin tip="正在加载冲突数据…" /></div>
          ) : !matrix || matrix.labs.length === 0 ? (
            <Empty description="当前筛选条件下没有实验室数据" />
          ) : (
            <table className="cc-matrix">
              <thead>
                {matrix.dates.length > 1 ? (
                  <tr>
                    <th className="cc-rowhead" rowSpan={2}>实验室 / 节次</th>
                    {matrix.dates.map((d) => (
                      <th key={d} className="cc-day-head" colSpan={matrix.periods.length}>{d}</th>
                    ))}
                  </tr>
                ) : null}
                <tr>
                  {matrix.dates.length === 1 ? <th className="cc-rowhead">实验室 / 节次</th> : null}
                  {columns.map((c) => {
                    const p = matrix.periods.find((x) => x.id === c.periodId)!;
                    return (
                      <th key={c.key} className="cc-period-head">
                        <b>{p.name}</b><span>{p.starts_local}-{p.ends_local}</span>
                      </th>
                    );
                  })}
                </tr>
              </thead>
              <tbody>
                {labsByBuilding.map(([bd, labs]) => (
                  <Fragment key={`grp-${bd}`}>
                    <tr className="cc-group-row">
                      <td colSpan={columns.length + 1}>{bd} · {labs.length} 间</td>
                    </tr>
                    {labs.map((lab) => (
                      <tr key={lab.id}>
                        <th className="cc-rowhead" scope="row">
                          <span className="cc-room">{lab.room_code}</span>
                          <span className="cc-labname">{lab.name}</span>
                          {lab.open_status !== 'open' ? (
                            <Tag className="cc-status-tag" color={lab.open_status === 'maintenance' ? 'purple' : 'default'}>
                              {lab.open_status === 'maintenance' ? '维护' : '未开放'}
                            </Tag>
                          ) : null}
                        </th>
                        {columns.map((c) => renderCell(c, lab.id))}
                      </tr>
                    ))}
                  </Fragment>
                ))}
              </tbody>
            </table>
          )}
        </div>

        <p className="cc-footnote">
          说明：冲突指同一实验室同一节次出现多条重叠预约，或实验室未开放/维护中却仍有预约。数据由预约实时派生，仅供协调参考，不会自动修改任何预约。
        </p>
      </div>

      <Modal
        title="时段详情"
        open={!!activeCell}
        onCancel={() => setActiveCell(null)}
        footer={<Button onClick={() => setActiveCell(null)}>关闭</Button>}
        width={460}
        className="cc-detail-modal"
      >
        {activeCell ? (
          <div className="cc-detail">
            <div className="cc-detail-meta">
              <p><b>实验室：</b>{activeLab?.room_code} {activeLab?.name}（{activeLab?.building}）</p>
              <p><b>日期：</b>{activeCell.date}</p>
              <p><b>节次：</b>{activePeriod?.name} {activePeriod?.starts_local}-{activePeriod?.ends_local}</p>
              <p>
                <b>状态：</b>
                {activeCell.conflict
                  ? <Tag color="red">冲突 · {activeCell.conflict_reason}</Tag>
                  : <Tag color={stateMeta.get(activeCell.state)?.tone === 'green' ? 'green' : 'blue'}>
                      {stateMeta.get(activeCell.state)?.label ?? activeCell.state}
                    </Tag>}
              </p>
              {activeCell.manual_note ? <p><b>场地备注：</b>{activeCell.manual_note}</p> : null}
            </div>
            {activeCell.bookings.length ? (
              <div className="cc-detail-bookings">
                <h4>预约记录（{activeCell.bookings.length}）</h4>
                {activeCell.bookings.map((b) => (
                  <div key={b.id} className="cc-booking">
                    <div className="cc-booking-head">
                      <Tag color={b.status === 'approved' ? 'blue' : b.status === 'pending' ? 'gold' : 'default'}>
                        {STATUS_LABEL[b.status] ?? b.status}
                      </Tag>
                      <span className="cc-booking-source">{SOURCE_LABEL[b.source] ?? b.source}</span>
                    </div>
                    {matrix?.summary.show_names ? (
                      <p className="cc-booking-who">{b.user_name || '—'}{b.class_name ? ` · ${b.class_name}` : ''}</p>
                    ) : (
                      <p className="cc-booking-who cc-private">占用人信息对学生隐藏</p>
                    )}
                    {b.remark ? <p className="cc-booking-remark">备注：{b.remark}</p> : null}
                    <p className="cc-booking-id">编号：{b.id}</p>
                  </div>
                ))}
              </div>
            ) : (
              <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="该节次暂无预约" />
            )}
          </div>
        ) : null}
      </Modal>
    </Modal>
  );
}
