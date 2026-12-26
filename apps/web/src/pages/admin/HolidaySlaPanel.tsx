import { Button, DatePicker, Input, Modal, Select, Space, Table, Tag } from 'antd';
import dayjs from 'dayjs';
import { useCallback, useEffect, useState } from 'react';
import { holidaysApi, type SlaPreview } from '../../services/resources';
import type { Holiday } from '../../types/api';

/**
 * 假期（SLA 跳过）管理面板。
 *
 * 之前这里只有一个 <ul>：后端明明有假期 CRUD 和「跳过周末/假期算工作日」的逻辑，
 * 可管理员连加一天假期的入口都没有，补录了也不会回头改在途申请的截止日，
 * 结果「节假日跳过」等于没生效。
 *
 * 现在补全四件事：增删改 + 批量录入、截止日预览（把跳过规则显示出来）、
 * 假期变更后自动顺延在途申请、手动重算兜底。
 */

const THIS_YEAR = new Date().getFullYear();
const YEARS = [THIS_YEAR - 2, THIS_YEAR - 1, THIS_YEAR, THIS_YEAR + 1, THIS_YEAR + 2];

export function HolidaySlaPanel() {
  const [year, setYear] = useState<number | undefined>(undefined);
  const [items, setItems] = useState<Holiday[]>([]);
  const [preview, setPreview] = useState<SlaPreview | null>(null);
  const [loading, setLoading] = useState(false);
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Holiday | null>(null);
  const [formDate, setFormDate] = useState('');
  const [formName, setFormName] = useState('');
  const [bulkOpen, setBulkOpen] = useState(false);
  const [bulkText, setBulkText] = useState('');
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [page, pv] = await Promise.all([
        holidaysApi.list(year),
        holidaysApi.slaPreview(),
      ]);
      setItems(page.items);
      setPreview(pv);
    } catch (e) {
      Modal.error({ title: '假期数据加载失败', content: e instanceof Error ? e.message : '请稍后重试' });
    } finally {
      setLoading(false);
    }
  }, [year]);

  useEffect(() => {
    void load();
  }, [load]);

  function reportSla(sla?: { scanned: number; updated: number; restored: number }) {
    if (!sla) return;
    if (sla.updated || sla.restored) {
      Modal.success({
        title: '在途申请已按假期重算',
        content: `扫描 ${sla.scanned} 条待审申请，顺延截止日 ${sla.updated} 条，撤销误报逾期 ${sla.restored} 条。`,
      });
    }
  }

  function openForm(row?: Holiday) {
    setEditing(row ?? null);
    setFormDate(row?.date ?? '');
    setFormName(row?.name ?? '');
    setModalOpen(true);
  }

  async function saveForm() {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(formDate) || !formName.trim()) {
      Modal.warning({ title: '请填完整', content: '需要日期（YYYY-MM-DD）和假期名称。' });
      return;
    }
    setSaving(true);
    try {
      const body = { date: formDate, name: formName.trim() };
      const res = editing ? await holidaysApi.patch(editing.id, body) : await holidaysApi.create(body);
      setModalOpen(false);
      reportSla(res.sla);
      await load();
    } catch (e) {
      Modal.error({ title: '保存失败', content: e instanceof Error ? e.message : '请检查日期是否重复' });
    } finally {
      setSaving(false);
    }
  }

  function remove(row: Holiday) {
    Modal.confirm({
      title: `删除假期「${row.name}」？`,
      content: '删除后这一天重新算作工作日，在途申请的截止日会自动重算。可在回收站恢复。',
      okText: '确认删除',
      okButtonProps: { danger: true },
      onOk: async () => {
        const res = await holidaysApi.remove(row.id);
        reportSla(res.sla);
        await load();
      },
    });
  }

  async function saveBulk() {
    setSaving(true);
    try {
      const lines = bulkText.split('\n');
      const res = await holidaysApi.bulk(lines);
      setBulkOpen(false);
      setBulkText('');
      reportSla(res.sla);
      Modal.success({
        title: '批量录入完成',
        content: `新增 ${res.created} 条，重复跳过 ${res.duplicates} 条${res.invalid.length ? `，格式不对 ${res.invalid.length} 行（已忽略）` : ''}。`,
      });
      await load();
    } catch (e) {
      Modal.error({ title: '批量录入失败', content: e instanceof Error ? e.message : '请检查格式' });
    } finally {
      setSaving(false);
    }
  }

  async function resync() {
    setSaving(true);
    try {
      const res = await holidaysApi.resyncSla();
      reportSla(res);
      if (!res.updated && !res.restored) {
        Modal.info({ title: '无需调整', content: `扫描 ${res.scanned} 条待审申请，截止日均已符合当前假期。` });
      }
      await load();
    } catch (e) {
      Modal.error({ title: '重算失败', content: e instanceof Error ? e.message : '请稍后重试' });
    } finally {
      setSaving(false);
    }
  }

  const skippedHolidays = preview?.skipped_holidays ?? [];

  return (
    <section className="surface" style={{ padding: 16 }}>
      <h2 className="page-title">假期（SLA 跳过）</h2>
      <p className="meta">
        自主实验申请的审批时限是 <strong>2 个工作日</strong>（北京时间）。周末与下面登记的假期都不计入，
        顺延到下一个工作日 23:59 到期。新增、修改或删除假期后，系统会按提交时间重算所有待审申请的截止日，
        重复重算不会让截止日一路往后推。
      </p>

      <div className="row" style={{ flexWrap: 'wrap', gap: 8, marginBottom: 12 }}>
        <Select
          size="small"
          style={{ width: 120 }}
          value={year}
          allowClear
          placeholder="全部年份"
          onChange={(v) => setYear(v)}
          options={YEARS.map((y) => ({ value: y, label: `${y} 年` }))}
        />
        <Button size="small" type="primary" className="touch" onClick={() => openForm()}>新增假期</Button>
        <Button size="small" className="touch" onClick={() => setBulkOpen(true)}>批量录入</Button>
        <Button size="small" className="touch" loading={saving} onClick={() => void resync()}>重算在途申请</Button>
        <Button size="small" className="touch" onClick={() => void load()}>刷新</Button>
      </div>

      {preview ? (
        <div className="safety-note safety-note--compact" role="note" style={{ marginBottom: 12 }}>
          <span className="safety-note-icon" aria-hidden="true">!</span>
          <p>
            <strong>跳过效果预览</strong>
            {preview.from} 提交 → 截止 <strong>{preview.due_date}</strong>（{preview.workdays} 个工作日）。
            途中跳过 {preview.skipped_weekends} 个周末日
            {skippedHolidays.length
              ? `、${skippedHolidays.length} 个已登记假期（${skippedHolidays.map((h) => `${h.date} ${h.name}`).join('、')}）`
              : '，当前区间没有登记假期'}
            。全库共登记 {preview.holiday_count} 个假期。
          </p>
        </div>
      ) : null}

      <Table
        size="small"
        rowKey="id"
        loading={loading}
        dataSource={items}
        pagination={{ pageSize: 12, showSizeChanger: false }}
        locale={{ emptyText: '还没有登记假期。点「新增假期」或「批量录入」把校历里的休息日补进来。' }}
        columns={[
          { title: '日期', dataIndex: 'date', width: 130, render: (v: string) => <span className="mono">{v}</span> },
          { title: '名称', dataIndex: 'name' },
          {
            title: '类型',
            width: 90,
            render: () => <Tag color="gold">假期</Tag>,
          },
          {
            title: '操作',
            width: 150,
            render: (_, r: Holiday) => (
              <Space size={4}>
                <Button size="small" className="touch" onClick={() => openForm(r)}>编辑</Button>
                <Button size="small" className="touch" danger onClick={() => remove(r)}>删除</Button>
              </Space>
            ),
          },
        ]}
      />

      <Modal
        open={modalOpen}
        title={editing ? `编辑假期 · ${editing.name}` : '新增假期'}
        onCancel={() => setModalOpen(false)}
        onOk={() => void saveForm()}
        confirmLoading={saving}
        okText="保存"
      >
        <div className="stack" style={{ gap: 10 }}>
          <div>
            <div className="meta" style={{ marginBottom: 4 }}>日期</div>
            <DatePicker
              style={{ width: '100%' }}
              value={formDate ? dayjs(formDate) : null}
              onChange={(v) => setFormDate(v ? v.format('YYYY-MM-DD') : '')}
              placeholder="选择放假日期"
            />
          </div>
          <div>
            <div className="meta" style={{ marginBottom: 4 }}>假期名称</div>
            <Input value={formName} maxLength={80} onChange={(e) => setFormName(e.target.value)} placeholder="如 元旦 / 校运动会" />
          </div>
          <p className="meta">保存后当天不计入审批时限，待审申请截止日会自动顺延。</p>
        </div>
      </Modal>

      <Modal
        open={bulkOpen}
        title="批量录入假期"
        onCancel={() => setBulkOpen(false)}
        onOk={() => void saveBulk()}
        confirmLoading={saving}
        okText="批量保存"
      >
        <p className="meta">一行一条，格式「YYYY-MM-DD 名称」，也支持逗号或制表符分隔；# 开头的行会忽略。</p>
        <Input.TextArea
          rows={8}
          value={bulkText}
          onChange={(e) => setBulkText(e.target.value)}
          placeholder={'2026-01-01 元旦\n2026-05-01 劳动节\n2026-10-01 国庆节'}
        />
        <p className="meta" style={{ marginTop: 8 }}>重复的日期会跳过，格式不对的行会在结果里单独列出。</p>
      </Modal>
    </section>
  );
}
