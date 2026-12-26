import { Button, Form, Input, InputNumber, Modal, Select, Table, message } from 'antd';
import { useEffect, useMemo, useState } from 'react';
import { BatchBar } from '../../components/BatchBar';
import { EmptyState } from '../../components/EmptyState';
import { LabEditModal } from '../../components/LabEditModal';
import { LabImagesModal } from '../../components/LabImagesModal';
import { LabSettingsModal } from '../../components/LabSettingsModal';
import { ExclamationCircleOutlined } from '../../icons';
import { fieldError } from '../../lib/http';
import { sourceLabel } from '../../lib/status';
import { labsApi, periodsApi, reservationsApi } from '../../services/resources';
import type { Lab, Period, Reservation } from '../../types/api';
import { HolidaySlaPanel } from './HolidaySlaPanel';

/** 常见中学作息，导入后可直接在表格里改名称与时间。 */
const DEFAULT_PERIODS = [
  { name: '第1节', starts_local: '08:00', ends_local: '08:45' },
  { name: '第2节', starts_local: '08:55', ends_local: '09:40' },
  { name: '第3节', starts_local: '10:00', ends_local: '10:45' },
  { name: '第4节', starts_local: '10:55', ends_local: '11:40' },
  { name: '第5节', starts_local: '14:00', ends_local: '14:45' },
  { name: '第6节', starts_local: '14:55', ends_local: '15:40' },
  { name: '第7节', starts_local: '16:00', ends_local: '16:45' },
  { name: '第8节', starts_local: '19:00', ends_local: '19:45' },
];

export function AdminLabsPage() {
  const [labs, setLabs] = useState<Lab[]>([]);
  const [periods, setPeriods] = useState<Period[]>([]);
  const [occ, setOcc] = useState<Reservation[]>([]);
  const [occError, setOccError] = useState('');
  const [open, setOpen] = useState(false);
  const [selected, setSelected] = useState<string[]>([]);
  const [periodOpen, setPeriodOpen] = useState(false);
  const [editingPeriod, setEditingPeriod] = useState<Period | null>(null);
  const [selectedPeriods, setSelectedPeriods] = useState<string[]>([]);
  const [imageLab, setImageLab] = useState<Lab | null>(null);
  const [settingsLabs, setSettingsLabs] = useState<Lab[]>([]);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [editLab, setEditLab] = useState<Lab | null>(null);

  async function load() {
    const [l, p] = await Promise.all([labsApi.list({ page: 1, limit: 50 }), periodsApi.list()]);
    setLabs(l.items);
    setPeriods(p);
    try {
      const r = await reservationsApi.list({ page: 1, limit: 100 });
      setOcc(r.items.filter((x) => x.status === 'pending' || x.status === 'approved'));
      setOccError('');
    } catch {
      setOccError('占用数据失败。');
    }
  }

  useEffect(() => {
    void load().catch(() => message.error('实验室列表失败'));
  }, []);

  async function importDefaultPeriods() {
    const existing = new Set(periods.map((p) => p.name));
    const todo = DEFAULT_PERIODS.filter((p) => !existing.has(p.name));
    if (!todo.length) {
      message.info('常用节次都已存在，没有重复导入');
      return;
    }
    try {
      for (const p of todo) await periodsApi.create(p);
      message.success(`已导入 ${todo.length} 个节次，可在下表修改名称与时间`);
      await load();
    } catch (e) {
      message.error(e instanceof Error ? e.message : '导入失败');
    }
  }

  function removePeriod(p: Period) {
    Modal.confirm({
      title: `删除节次「${p.name}」？`,
      content: '删除后不再出现在开放课与预约的可选列表里，历史记录仍可追溯。',
      okText: '确认删除',
      okButtonProps: { danger: true },
      onOk: async () => {
        await periodsApi.remove(p.id);
        setSelectedPeriods((ids) => ids.filter((x) => x !== p.id));
        message.success('已删除');
        await load();
      },
    });
  }

  function removeOne(r: Lab) {
    Modal.confirm({
      title: `删除实验室 ${r.room_code}？`,
      content: '这是真删除，房间将从列表和预约入口消失，不再只是关闭开放状态。',
      okText: '确认删除',
      okButtonProps: { danger: true },
      onOk: async () => {
        await labsApi.remove(r.id);
        message.success('已删除');
        await load();
      },
    });
  }

  return (
    <div className="stack">
      <h1 className="page-title">实验室与节次</h1>
      <p className="meta">
        开放状态决定教师/学生能否预约，已取消核验环节。公开的房间与实拍图会展示在公开主页「实验室」区。
        「开放 / 未开放 / 维护中」可直接在下表切换，也可在「占用平面图」点格子设置；
        「即将使用」是带生效期的临时预留标记，请在占用平面图里按当天安排设置。
      </p>
      <div className="safety-note safety-note--compact" role="note">
        <span className="safety-note-icon" aria-hidden="true">
          !
        </span>
        <p>
          <strong>实验室设置</strong>
          点每行的「实验室设置」勾选危化品、用电、生物安全等预设隐患，勾选结果会同步标注到公开主页；也可先勾选房间，再用「批量实验室设置」套用快捷模板。实验室仍须在教师或实验员指导下按规程使用。
        </p>
      </div>
      <div className="row" style={{ flexWrap: 'wrap', gap: 8 }}>
        <Button type="primary" className="touch" onClick={() => setOpen(true)}>
          新增实验室
        </Button>
        <Button
          className="touch"
          disabled={selected.length === 0}
          onClick={() => {
            setSettingsLabs(labs.filter((l) => selected.includes(l.id)));
            setSettingsOpen(true);
          }}
        >
          批量实验室设置{selected.length ? `（${selected.length} 间）` : ''}
        </Button>
        <span className="meta">勾选房间后可批量套用安全隐患预设。</span>
      </div>
      <BatchBar
        count={selected.length}
        actions={[
          { key: 'open', label: '批量开放' },
          { key: 'close', label: '批量关闭' },
          { key: 'maintenance', label: '批量维护' },
          { key: 'delete', label: '批量删除', danger: true, confirm: '真删除，房间将不再出现在任何列表。' },
        ]}
        onRun={(action) =>
          labsApi.batch(selected, action as 'open' | 'close' | 'maintenance' | 'delete')
        }
        onDone={() => {
          setSelected([]);
          void load();
        }}
      />
      <Table
        scroll={{ x: 1200 }}
        rowKey="id"
        dataSource={labs}
        pagination={false}
        rowSelection={{ selectedRowKeys: selected, onChange: (keys) => setSelected(keys as string[]) }}
        columns={[
          { title: '房间编码', render: (_, r) => <span className="mono">{r.room_code}</span> },
          { title: '名称', dataIndex: 'name' },
          {
            title: '开放',
            width: 130,
            render: (_, r) => (
              <Select
                size="small"
                style={{ width: 112 }}
                value={r.open_status}
                onChange={(v) => {
                  void labsApi
                    .patch(r.id, { open_status: v as 'open' | 'closed' | 'maintenance' })
                    .then(() => {
                      message.success(
                        v === 'open' ? '已开放预约' : v === 'maintenance' ? '已设为维护中' : '已设为未开放',
                      );
                      void load();
                    })
                    .catch(() => message.error('操作失败'));
                }}
                options={[
                  { value: 'open', label: '开放预约' },
                  { value: 'closed', label: '未开放' },
                  { value: 'maintenance', label: '维护中' },
                ]}
              />
            ),
          },
          { title: '容量', dataIndex: 'capacity' },
          {
            title: '学段 / 学科',
            width: 120,
            render: (_, r) =>
              r.stage || r.subject ? `${r.stage ?? ''} ${r.subject ?? ''}`.trim() : <span className="meta">未设置</span>,
          },
          {
            title: '指导老师',
            width: 110,
            render: (_, r) => r.advisor_name ?? <span className="meta">未指定</span>,
          },
          {
            title: '安全隐患',
            width: 200,
            render: (_, r) =>
              (r.hazard_labels?.length ?? 0) > 0 ? (
                <div className="hazard-tags">
                  {r.hazard_labels!.slice(0, 3).map((t) => (
                    <span className="hazard-tag" key={t}>
                      {t}
                    </span>
                  ))}
                  {r.hazard_labels!.length > 3 ? (
                    <span className="meta">+{r.hazard_labels!.length - 3}</span>
                  ) : null}
                </div>
              ) : (
                <span className="meta">未标注</span>
              ),
          },
          {
            title: '实拍图',
            width: 110,
            render: (_, r) =>
              (r.images?.length ?? 0) > 0 ? (
                <span className="row" style={{ gap: 6 }}>
                  <img className="lab-thumb" src={r.images![0]} alt={`${r.name} 实拍`} />
                  <span className="meta">{r.images!.length} 张</span>
                </span>
              ) : (
                <span className="meta">未上传</span>
              ),
          },
          {
            title: '操作',
            width: 340,
            render: (_, r) => (
              <div className="row" style={{ flexWrap: 'wrap', gap: 6 }}>
                <Button className="touch" size="small" onClick={() => setEditLab(r)}>
                  编辑信息 / 器材
                </Button>
                <Button
                  className="touch"
                  size="small"
                  onClick={() => {
                    setSettingsLabs([r]);
                    setSettingsOpen(true);
                  }}
                >
                  实验室设置
                </Button>
                <Button className="touch" size="small" onClick={() => setImageLab(r)}>
                  实拍图
                </Button>
                <Button className="touch" danger size="small" onClick={() => removeOne(r)}>
                  删除
                </Button>
              </div>
            ),
          },
        ]}
      />

      <h2 className="page-title">节次目录</h2>
      <p className="meta">
        节次是开放课与实验室预约的时间基准。没有节次时，发布开放课、新建预约都无法选择时间。
      </p>
      <div className="row" style={{ flexWrap: 'wrap', gap: 8 }}>
        <Button
          type="primary"
          className="touch"
          onClick={() => {
            setEditingPeriod(null);
            setPeriodOpen(true);
          }}
        >
          新增节次
        </Button>
        <Button className="touch" onClick={() => void importDefaultPeriods()}>
          一键导入常用节次
        </Button>
        <span className="meta">名称与时间都可随时修改，不影响已生成的占用。</span>
      </div>
      <BatchBar
        count={selectedPeriods.length}
        actions={[
          {
            key: 'delete',
            label: '批量删除节次',
            danger: true,
            confirm: '删除后这些节次不再出现在开放课与预约的可选列表里；历史记录仍可追溯。',
          },
        ]}
        onRun={() => periodsApi.batchDelete(selectedPeriods)}
        onDone={() => {
          setSelectedPeriods([]);
          void load();
        }}
      />
      {periods.length === 0 ? (
        <EmptyState text="还没有节次。点「一键导入常用节次」快速开始，或用「新增节次」按学校作息自定义。" />
      ) : (
        <Table
          scroll={{ x: 720 }}
          rowKey="id"
          dataSource={periods}
          pagination={false}
          rowSelection={{
            selectedRowKeys: selectedPeriods,
            onChange: (keys) => setSelectedPeriods(keys as string[]),
          }}
          columns={[
            { title: '名称', dataIndex: 'name', width: 140 },
            { title: '开始', dataIndex: 'starts_local', width: 100 },
            { title: '结束', dataIndex: 'ends_local', width: 100 },
            { title: '顺序', dataIndex: 'sort_no', width: 80 },
            {
              title: '操作',
              width: 140,
              render: (_, p) => (
                <div className="row">
                  <Button
                    className="touch"
                    size="small"
                    onClick={() => {
                      setEditingPeriod(p);
                      setPeriodOpen(true);
                    }}
                  >
                    编辑
                  </Button>
                  <Button className="touch" size="small" danger onClick={() => removePeriod(p)}>
                    删除
                  </Button>
                </div>
              ),
            },
          ]}
        />
      )}

      <HolidaySlaPanel />
      <ConflictGrid labs={labs} periods={periods} occ={occ} error={occError} />
      <LabModal open={open} onClose={() => setOpen(false)} onOk={() => void load()} />
      <PeriodModal
        open={periodOpen}
        item={editingPeriod}
        onClose={() => setPeriodOpen(false)}
        onOk={() => void load()}
      />
      <LabImagesModal
        open={Boolean(imageLab)}
        lab={imageLab}
        onClose={() => setImageLab(null)}
        onOk={() => void load()}
      />
      <LabEditModal
        open={Boolean(editLab)}
        lab={editLab}
        onClose={() => setEditLab(null)}
        onOk={() => void load()}
      />
      <LabSettingsModal
        open={settingsOpen}
        labs={settingsLabs}
        onClose={() => setSettingsOpen(false)}
        onOk={() => void load()}
      />
    </div>
  );
}

function ConflictGrid(props: { labs: Lab[]; periods: Period[]; occ: Reservation[]; error: string }) {
  const cells = useMemo(() => props.occ, [props.occ]);
  if (props.error) return <EmptyState text={props.error} />;
  if (cells.length === 0) return <EmptyState text="本周未排课。" />;
  return (
    <section className="surface" style={{ padding: 16, overflow: 'auto' }}>
      <h2 className="page-title">
        <ExclamationCircleOutlined /> 冲突日历
      </h2>
      <div className="stack">
        {cells.map((o) => (
          <div key={o.id} className="slot-cell" aria-disabled="true">
            {sourceLabel(o.source)} · {o.remark || o.user_name || o.id} · {o.date}{' '}
            {(o.period_names ?? []).join('、')}
          </div>
        ))}
      </div>
    </section>
  );
}

function LabModal(props: { open: boolean; onClose: () => void; onOk: () => void }) {
  const [room_code, setCode] = useState('');
  const [name, setName] = useState('');
  const [capacity, setCap] = useState(40);
  const [codeErr, setCodeErr] = useState<string>();
  return (
    <Modal
      title="新增实验室"
      open={props.open}
      onCancel={props.onClose}
      onOk={async () => {
        try {
          await labsApi.create({ name, room_code, capacity, open_status: 'closed' });
          props.onOk();
          props.onClose();
        } catch (e) {
          setCodeErr(fieldError(e, 'room_code') ?? '保存失败');
        }
      }}
    >
      <Form layout="vertical">
        <Form.Item label="房间编码" validateStatus={codeErr ? 'error' : undefined} help={codeErr}>
          <Input className="mono" value={room_code} onChange={(e) => setCode(e.target.value)} />
        </Form.Item>
        <Form.Item label="名称">
          <Input value={name} onChange={(e) => setName(e.target.value)} />
        </Form.Item>
        <Form.Item label="容量">
          <InputNumber min={1} value={capacity} onChange={(v) => setCap(v ?? 1)} />
        </Form.Item>
        <Form.Item label="开放状态">
          <Select disabled value="closed" options={[{ value: 'closed', label: '关闭（新建默认）' }]} />
        </Form.Item>
      </Form>
    </Modal>
  );
}

function PeriodModal(props: {
  open: boolean;
  item: Period | null;
  onClose: () => void;
  onOk: () => void;
}) {
  const [form] = Form.useForm();
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState('');

  useEffect(() => {
    if (!props.open) return;
    setErr('');
    form.setFieldsValue(
      props.item
        ? {
            name: props.item.name,
            sort_no: props.item.sort_no,
            starts_local: props.item.starts_local,
            ends_local: props.item.ends_local,
          }
        : { name: '', sort_no: undefined, starts_local: '08:00', ends_local: '08:45' },
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.open, props.item]);

  return (
    <Modal
      title={props.item ? `编辑节次 · ${props.item.name}` : '新增节次'}
      open={props.open}
      onCancel={props.onClose}
      confirmLoading={saving}
      okText="保存"
      onOk={async () => {
        let v;
        try {
          v = await form.validateFields();
        } catch {
          return;
        }
        setSaving(true);
        setErr('');
        try {
          const body = {
            name: String(v.name).trim(),
            starts_local: v.starts_local,
            ends_local: v.ends_local,
            ...(v.sort_no ? { sort_no: Number(v.sort_no) } : {}),
          };
          if (props.item) await periodsApi.patch(props.item.id, body);
          else await periodsApi.create(body);
          message.success(props.item ? '节次已更新' : '节次已创建');
          props.onOk();
          props.onClose();
        } catch (e) {
          const msg = e instanceof Error ? e.message : '保存失败';
          setErr(msg);
          message.error(msg);
        } finally {
          setSaving(false);
        }
      }}
    >
      <Form form={form} layout="vertical">
        <Form.Item name="name" label="名称" rules={[{ required: true, message: '请填写节次名称' }]}>
          <Input placeholder="如 第1节 / 上午第一节" />
        </Form.Item>
        <div className="row" style={{ gap: 12 }}>
          <Form.Item
            name="starts_local"
            label="开始时间"
            style={{ flex: 1 }}
            rules={[{ required: true, pattern: /^\d{2}:\d{2}$/, message: '格式 HH:mm' }]}
          >
            <Input className="mono" placeholder="08:00" />
          </Form.Item>
          <Form.Item
            name="ends_local"
            label="结束时间"
            style={{ flex: 1 }}
            rules={[{ required: true, pattern: /^\d{2}:\d{2}$/, message: '格式 HH:mm' }]}
          >
            <Input className="mono" placeholder="08:45" />
          </Form.Item>
        </div>
        <Form.Item name="sort_no" label="排序号（留空自动排最后）">
          <InputNumber min={1} style={{ width: '100%' }} />
        </Form.Item>
        {err ? <p className="muted">{err}</p> : null}
        <p className="meta">时间按北京时间（Asia/Shanghai）解释，结束必须晚于开始。</p>
      </Form>
    </Modal>
  );
}
