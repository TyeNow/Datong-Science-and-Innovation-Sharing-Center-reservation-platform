import { Button, InputNumber, Modal, Select, Space, Table, Tag, Alert } from 'antd';
import { useState } from 'react';
import {
  equipmentLoanApi,
  type LoanItem,
  type StockRow,
} from '../../../services/equipment';
import { LoadBox, Panel, StatCard, notifyErr, notifyOk, useLoader } from './HubCommon';

/**
 * V2.4 · 器材领用 — 归还 — 损耗闭环
 *
 * 背景：器材有「数量 / 状态 / 使用率」，但没有领用单。
 * 学生借了 3 个烧杯、实际烧坏 1 个，系统不知道；实验室的烧杯快用完了也没人知道。
 *
 * 三个区块：
 *  1. 领用单：谁借了什么、借了多少、还了没有；
 *  2. 归还登记：完好 / 损坏 / 缺失——损坏与缺失会累计进实验室的库存台账；
 *  3. 库存台账：可用数 = 数量 − 损坏 − 缺失 − 未归还借出；低于阈值进告警。
 *
 * 位置：放在「实验室看板」里，不另开面板——面板已经够多了，
 * 而器材和实验室本来就在一个心智模型里。
 */

const LOAN_STATUS: Record<string, { label: string; color: string }> = {
  borrowed: { label: '借用中', color: 'gold' },
  returned: { label: '已归还', color: 'green' },
  lost: { label: '判定丢失', color: 'red' },
};

export function EquipmentLoanPanel(props: { onChanged?: () => void }) {
  const loans = useLoader(() => equipmentLoanApi.list(), []);
  const stock = useLoader(() => equipmentLoanApi.stock(), []);
  const pending = useLoader(() => equipmentLoanApi.pending(), []);
  const [returning, setReturning] = useState<LoanItem | null>(null);
  const [condition, setCondition] = useState<'intact' | 'damaged' | 'missing'>('intact');
  const [returnedQty, setReturnedQty] = useState<number>(1);
  const [busy, setBusy] = useState(false);

  const loanItems = loans.data?.items ?? [];
  const stockItems = stock.data?.items ?? [];
  const lowStock = stock.data?.alerts ?? [];
  const overdue = pending.data?.overdue ?? [];
  const borrowed = loanItems.filter((x) => x.status === 'borrowed');

  async function doReturn() {
    if (!returning) return;
    setBusy(true);
    try {
      const r = await equipmentLoanApi.returnLoan(returning.id, {
        condition,
        returned_qty: returnedQty,
      });
      notifyOk(`已登记归还：${r.condition_label}`);
      setReturning(null);
      loans.reload();
      stock.reload();
      pending.reload();
      props.onChanged?.();
    } catch (e) {
      notifyErr(e instanceof Error ? e.message : '归还登记失败');
    } finally {
      setBusy(false);
    }
  }

  async function setThreshold(linkId: string, value: number) {
    try {
      await equipmentLoanApi.setThreshold(linkId, value);
      notifyOk('告警阈值已保存');
      stock.reload();
    } catch (e) {
      notifyErr(e instanceof Error ? e.message : '保存失败');
    }
  }

  return (
    <div className="v2hub-stack">
      <div className="v2hub-stats v2hub-stats--3">
        <StatCard label="借用中" value={borrowed.length} hint="尚未归还" tone="gold" />
        <StatCard label="低库存" value={lowStock.length} hint="可用量低于阈值" tone="red" />
        <StatCard label="超期未还" value={overdue.length} hint="借出超过 7 天" tone="purple" />
      </div>

      {lowStock.length > 0 ? (
        <Alert
          type="warning"
          showIcon
          message={`${lowStock.length} 项器材可用量低于告警阈值`}
          description={
            <div>
              {lowStock.slice(0, 5).map((r) => (
                <div key={r.link_id}>
                  {r.lab_name} · {r.name}：可用 {r.available} / 共 {r.quantity}
                  （阈值 {r.stock_threshold}）
                </div>
              ))}
            </div>
          }
        />
      ) : null}

      <Panel title="器材领用单">
        <LoadBox
          loading={loans.loading}
          error={loans.error}
          empty={loanItems.length === 0}
          emptyText="还没有器材领用记录"
          onRetry={loans.reload}
        >
          <Table
            size="small"
            rowKey="id"
            pagination={{ pageSize: 8, showSizeChanger: false }}
            dataSource={loanItems}
            columns={[
              { title: '器材', dataIndex: 'name_snapshot', width: 140 },
              { title: '实验室', dataIndex: 'lab_name', width: 130, render: (v: string) => v || '—' },
              { title: '借用人', dataIndex: 'borrower_name', width: 100 },
              { title: '班级', dataIndex: 'class_name', width: 100, render: (v: string) => v || '—' },
              {
                title: '数量', dataIndex: 'quantity', width: 70,
                render: (v: number, r: LoanItem) => `${v} ${r.unit}`,
              },
              {
                title: '状态', dataIndex: 'status', width: 110,
                render: (v: string, r: LoanItem) => (
                  <Space size={2}>
                    <Tag color={LOAN_STATUS[v]?.color ?? 'default'}>{LOAN_STATUS[v]?.label ?? v}</Tag>
                    {r.is_overdue ? <Tag color="orange">超期</Tag> : null}
                  </Space>
                ),
              },
              {
                title: '状况', dataIndex: 'condition_label', width: 80,
                render: (v: string | null) => v || '—',
              },
              {
                title: '操作', key: 'op', width: 90,
                render: (_: unknown, r: LoanItem) =>
                  r.status === 'borrowed' ? (
                    <Button
                      size="small"
                      type="link"
                      onClick={() => {
                        setReturning(r);
                        setCondition('intact');
                        setReturnedQty(r.quantity);
                      }}
                    >
                      登记归还
                    </Button>
                  ) : null,
              },
            ]}
          />
        </LoadBox>
      </Panel>

      <Panel title="器材库存台账">
        <div className="suite-note">
          可用数量 = 台账数量 − 累计损坏 − 累计缺失 − 未归还借出数。
          设置阈值后，可用量低于阈值会进上方告警。
        </div>
        <LoadBox
          loading={stock.loading}
          error={stock.error}
          empty={stockItems.length === 0}
          emptyText="还没有器材挂接记录"
          onRetry={stock.reload}
        >
          <Table
            size="small"
            rowKey="link_id"
            pagination={{ pageSize: 8, showSizeChanger: false }}
            dataSource={stockItems}
            columns={[
              { title: '实验室', dataIndex: 'lab_name', width: 130 },
              { title: '器材', dataIndex: 'name', width: 140 },
              { title: '总数', dataIndex: 'quantity', width: 70 },
              {
                title: '借出', dataIndex: 'borrowed_out', width: 70,
                render: (v: number) => (Number(v) > 0 ? v : '—'),
              },
              { title: '损坏', dataIndex: 'damaged_count', width: 70 },
              { title: '缺失', dataIndex: 'missing_count', width: 70 },
              {
                title: '可用', dataIndex: 'available', width: 80,
                render: (v: number, r: StockRow) => (
                  <Space size={2}>
                    <span>{v}</span>
                    {r.low_stock ? <Tag color="red">低</Tag> : null}
                  </Space>
                ),
              },
              {
                title: '告警阈值', dataIndex: 'stock_threshold', width: 120,
                render: (v: number, r: StockRow) => (
                  <InputNumber
                    size="small"
                    min={0}
                    max={9999}
                    value={v}
                    onChange={(n) => void setThreshold(r.link_id, Number(n ?? 0))}
                  />
                ),
              },
            ]}
          />
        </LoadBox>
      </Panel>

      <Modal
        title={`登记归还：${returning?.name_snapshot ?? ''}`}
        open={returning !== null}
        onCancel={() => setReturning(null)}
        onOk={() => void doReturn()}
        okText="确认登记"
        confirmLoading={busy}
        destroyOnClose
      >
        <div className="stack">
          <div className="meta">
            借用 {returning?.quantity} {returning?.unit} · 借用人 {returning?.borrower_name ?? '—'}
          </div>
          <div>
            <label>归还状况</label>
            <Select
              value={condition}
              onChange={setCondition}
              style={{ width: '100%' }}
              options={[
                { value: 'intact', label: '完好 —— 直接释放数量' },
                { value: 'damaged', label: '损坏 —— 累计到实验室损耗台账' },
                { value: 'missing', label: '缺失 —— 判定丢失，需补录' },
              ]}
            />
          </div>
          <div>
            <label>实际归还数量</label>
            <InputNumber
              min={0}
              max={returning?.quantity ?? 1}
              value={returnedQty}
              onChange={(n) => setReturnedQty(Number(n ?? 0))}
            />
          </div>
        </div>
      </Modal>
    </div>
  );
}
