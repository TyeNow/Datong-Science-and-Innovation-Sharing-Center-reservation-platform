import {
  Alert,
  Badge,
  Button,
  DatePicker,
  Descriptions,
  Drawer,
  Empty,
  Form,
  Input,
  Modal,
  Popconfirm,
  Select,
  Space,
  Spin,
  Table,
  Tabs,
  Tag,
  Timeline,
  Tooltip,
  message,
} from 'antd';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { RejectDrawer } from '../../components/RejectDrawer';
import { StatusBadge } from '../../components/StatusBadge';
import { newClientToken } from '../../lib/client-token';
import { ApiError } from '../../lib/http';
import { isBookable, sourceLabel } from '../../lib/status';
import { labsApi, periodsApi, reservationsApi, usersApi } from '../../services/resources';
import type {
  Lab,
  Period,
  RejectReasonType,
  Reservation,
  ReservationDetail,
  ReservationStatus,
  UserAccount,
} from '../../types/api';

const TABS: { key: string; label: string }[] = [
  { key: 'pending', label: '待审核' },
  { key: 'approved', label: '已通过' },
  { key: 'rejected', label: '已驳回' },
  { key: 'cancelled', label: '已取消' },
  { key: 'expired', label: '已过期' },
  { key: 'completed', label: '已完成' },
  { key: 'all', label: '全部' },
];

const REASON_OPTIONS: { value: RejectReasonType; label: string }[] = [
  { value: 'time_conflict', label: '时段冲突' },
  { value: 'safety', label: '安全风险' },
  { value: 'materials', label: '材料试剂不足' },
  { value: 'equipment', label: '仪器设备不可用' },
  { value: 'procedure', label: '实验方案不完整' },
  { value: 'other', label: '其他' },
];

const STATUS_TEXT: Record<string, string> = {
  pending: '待审核', approved: '已通过', rejected: '已驳回',
  cancelled: '已取消', expired: '已过期', completed: '已完成',
};

const SOURCE_OPTIONS = [
  { value: 'teacher', label: '教师预约' },
  { value: 'experiment_request', label: '学生自主实验' },
  { value: 'open_course', label: '开放课' },
  { value: 'legacy_migration', label: '迁移占用' },
];

const EVENT_TEXT: Record<string, string> = {
  create_pending: '提交待审', create_approved: '管理员创建并直接生效',
  approve: '审核通过', reject: '审核驳回', cancel: '取消预约',
  complete: '标记完成', reopen: '恢复待审', remark: '更新备注',
};

function fmtTime(v?: string | null): string {
  if (!v) return '—';
  const d = new Date(v);
  if (Number.isNaN(d.getTime())) return String(v);
  return d.toLocaleString('zh-CN', { hour12: false });
}

function errText(e: unknown): string {
  if (e instanceof ApiError) return e.message;
  if (e instanceof Error) return e.message;
  return '操作失败，请重试';
}

export function AdminReservationsPage() {
  const [tab, setTab] = useState('pending');
  const [keyword, setKeyword] = useState('');
  const [applied, setApplied] = useState('');
  const [labId, setLabId] = useState<string | undefined>();
  const [dateRange, setDateRange] = useState<[string, string] | undefined>();
  const [source, setSource] = useState<string | undefined>();
  const [reasonCode, setReasonCode] = useState<string | undefined>();
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);

  const [items, setItems] = useState<Reservation[]>([]);
  const [total, setTotal] = useState(0);
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const [labs, setLabs] = useState<Lab[]>([]);
  const [selected, setSelected] = useState<string[]>([]);
  const [detailId, setDetailId] = useState<string | null>(null);
  const [detail, setDetail] = useState<ReservationDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [createOpen, setCreateOpen] = useState(false);
  const [rejectIds, setRejectIds] = useState<string[]>([]);
  const [cancelIds, setCancelIds] = useState<string[]>([]);
  const [cancelReason, setCancelReason] = useState('');
  const [remarkRow, setRemarkRow] = useState<Reservation | null>(null);
  const [remarkText, setRemarkText] = useState('');
  const [adminNote, setAdminNote] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    void labsApi.list({ page: 1, limit: 100 }).then((r) => setLabs(r.items)).catch(() => undefined);
  }, []);

  const query = useMemo(
    () => ({
      page,
      limit: pageSize,
      status: tab,
      keyword: applied,
      lab_id: labId,
      date_from: dateRange?.[0],
      date_to: dateRange?.[1],
      source,
      reason_code: tab === 'rejected' ? reasonCode : undefined,
    }),
    [page, pageSize, tab, applied, labId, dateRange, source, reasonCode],
  );

  // 快速切换 TAB / 筛选时，先发的请求可能后返回并覆盖新结果。用递增序号只认最后一次。
  const requestSeq = useRef(0);
  const load = useCallback(async () => {
    const seq = ++requestSeq.current;
    setLoading(true);
    try {
      const data = await reservationsApi.list(query);
      if (seq !== requestSeq.current) return;
      setItems(data.items);
      setTotal(data.total);
      setCounts(data.counts ?? {});
      setError('');
    } catch (e) {
      if (seq !== requestSeq.current) return;
      setError(e instanceof ApiError ? `列表加载失败：${e.message}` : '列表加载失败，请检查网络后重试');
    } finally {
      if (seq === requestSeq.current) setLoading(false);
    }
  }, [query]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    setPage(1);
    setSelected([]);
  }, [tab, applied, labId, dateRange, source, reasonCode]);

  function resetFilters() {
    setKeyword('');
    setApplied('');
    setLabId(undefined);
    setDateRange(undefined);
    setSource(undefined);
    setReasonCode(undefined);
    setPage(1);
  }

  async function runAction(fn: () => Promise<unknown>, okText: string) {
    setBusy(true);
    try {
      await fn();
      message.success(okText);
      setSelected([]);
      setRejectIds([]);
      setCancelIds([]);
      setDetailId(null);
      await load();
    } catch (e) {
      message.error(errText(e));
    } finally {
      setBusy(false);
    }
  }

  async function openDetail(id: string) {
    setDetailId(id);
    setDetailLoading(true);
    try {
      setDetail(await reservationsApi.detail(id));
    } catch (e) {
      message.error(errText(e));
    } finally {
      setDetailLoading(false);
    }
  }

  async function doReject(code: RejectReasonType, detailText: string) {
    if (rejectIds.length === 1) {
      await runAction(
        () => reservationsApi.reject(rejectIds[0], { reason_code: code, reason_detail: detailText }),
        '已驳回并通知申请人',
      );
    } else {
      await runAction(
        () => reservationsApi.batchReview({ ids: rejectIds, action: 'reject', reason: code, reason_detail: detailText }),
        `批量驳回完成（${rejectIds.length} 条）`,
      );
    }
  }

  async function doCancel() {
    const reason = cancelReason.trim();
    if (!reason) {
      message.warning('请填写取消原因');
      return;
    }
    if (cancelIds.length === 1) {
      await runAction(() => reservationsApi.cancel(cancelIds[0], reason), '预约已取消，时段已释放');
    } else {
      await runAction(
        () => reservationsApi.batchReview({ ids: cancelIds, action: 'cancel', cancel_reason: reason }),
        `批量取消完成（${cancelIds.length} 条）`,
      );
    }
    setCancelReason('');
  }

  function openRemark(row: Reservation) {
    setRemarkRow(row);
    setRemarkText(row.remark ?? '');
    setAdminNote(row.admin_note ?? '');
  }

  const columns = [
    {
      title: '申请人',
      dataIndex: 'user_name',
      width: 150,
      render: (v: string | null, r: Reservation) => (
        <div>
          <div>{v || '—'}</div>
          {r.on_behalf_name ? (
            <div className="meta" style={{ fontSize: 11 }}>代约：{r.on_behalf_name}</div>
          ) : r.created_by_name && r.created_by_name !== v ? (
            <div className="meta" style={{ fontSize: 11 }}>创建：{r.created_by_name}</div>
          ) : null}
        </div>
      ),
    },
    {
      title: '班级 / 教研组',
      dataIndex: 'class_or_group',
      width: 120,
      render: (v: string | null, r: Reservation) => v || r.grade || '—',
    },
    {
      title: '实验室',
      width: 160,
      render: (_: unknown, r: Reservation) =>
        r.lab ? (
          <span>
            {r.lab.name}
            <span className="mono meta"> {r.lab.room_code}</span>
          </span>
        ) : (
          <span className="mono meta">{r.lab_id}</span>
        ),
    },
    {
      title: '日期节次',
      width: 150,
      render: (_: unknown, r: Reservation) => (
        <span>
          {r.date}
          <span className="meta"> {(r.period_names ?? []).join('、') || '—'}</span>
        </span>
      ),
    },
    {
      title: '事由',
      dataIndex: 'remark',
      width: 180,
      render: (v: string | null, r: Reservation) =>
        v ? (
          <Tooltip title={v}>
            <span>{v.length > 24 ? `${v.slice(0, 24)}…` : v}</span>
          </Tooltip>
        ) : r.reject_reason_detail ? (
          <span className="meta">{r.reject_reason_detail}</span>
        ) : (
          <span className="meta">—</span>
        ),
    },
    {
      title: '状态',
      width: 130,
      render: (_: unknown, r: Reservation) => (
        <Space direction="vertical" size={0}>
          <StatusBadge status={r.status as ReservationStatus} reasonType={r.reason_type} />
          {r.reason_label ? <span className="meta" style={{ fontSize: 11 }}>{r.reason_label}</span> : null}
        </Space>
      ),
    },
    {
      title: '来源',
      width: 100,
      render: (_: unknown, r: Reservation) => <span className="meta">{sourceLabel(r.source)}</span>,
    },
    {
      title: '审核信息',
      width: 130,
      render: (_: unknown, r: Reservation) =>
        r.reviewed_by_name ? (
          <div className="meta" style={{ fontSize: 11 }}>
            <div>{r.reviewed_by_name}</div>
            <div>{fmtTime(r.reviewed_at)}</div>
          </div>
        ) : (
          <span className="meta">—</span>
        ),
    },
    {
      title: '操作',
      width: 210,
      fixed: 'right' as const,
      render: (_: unknown, r: Reservation) => (
        <Space size={4} wrap>
          <Button className="touch" size="small" onClick={() => void openDetail(r.id)}>
            详情
          </Button>
          {r.status === 'pending' ? (
            <>
              <Button className="touch" size="small" type="primary" disabled={busy} onClick={() => void runAction(() => reservationsApi.approve(r.id), '已通过并通知申请人')}>
                通过
              </Button>
              <Button className="touch" size="small" danger disabled={busy} onClick={() => setRejectIds([r.id])}>
                驳回
              </Button>
            </>
          ) : null}
          {r.status === 'approved' ? (
            <>
              <Button className="touch" size="small" disabled={busy} onClick={() => void runAction(() => reservationsApi.complete(r.id), '已标记完成')}>
                完成
              </Button>
              <Button className="touch" size="small" danger disabled={busy} onClick={() => setCancelIds([r.id])}>
                取消
              </Button>
            </>
          ) : null}
          {['rejected', 'cancelled', 'expired'].includes(r.status) ? (
            <Popconfirm title="恢复为待审？" description="若时段已被占用会自动阻止" onConfirm={() => void runAction(() => reservationsApi.reopen(r.id), '已恢复待审')}>
              <Button className="touch" size="small" disabled={busy}>
                恢复
              </Button>
            </Popconfirm>
          ) : null}
          <Button className="touch" size="small" type="link" onClick={() => openRemark(r)}>
            备注
          </Button>
          <Popconfirm
            title="删除这条预约记录？"
            description="从台账移除，删除动作会写入审计日志；若是占用中的预约，时段会自动释放。"
            okText="删除"
            okButtonProps={{ danger: true }}
            onConfirm={() => void runAction(() => reservationsApi.purge(r.id), '预约记录已删除')}
          >
            <Button className="touch" size="small" type="link" danger disabled={busy}>
              删除
            </Button>
          </Popconfirm>
        </Space>
      ),
    },
  ];

  const tabItems = TABS.map((t) => ({
    key: t.key,
    label: (
      <span>
        {t.label}
        {typeof counts[t.key] === 'number' ? (
          <Badge
            count={counts[t.key]}
            showZero
            color={t.key === 'pending' && counts.pending > 0 ? 'var(--rp-warn)' : 'var(--rp-muted)'}
            style={{ marginLeft: 6, fontSize: 11 }}
          />
        ) : null}
      </span>
    ),
  }));

  return (
    <div className="stack">
      <div className="row" style={{ justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
        <h1 className="page-title" style={{ margin: 0 }}>预约审核</h1>
        <Space wrap>
          <Button type="primary" className="touch" onClick={() => setCreateOpen(true)}>
            新建预约 / 代学生预约
          </Button>
          <Button className="touch" loading={loading} onClick={() => void load()}>刷新</Button>
          <Button
            className="touch"
            onClick={() => void reservationsApi.exportCsv({ status: tab, keyword: applied, lab_id: labId, date_from: dateRange?.[0], date_to: dateRange?.[1], source })}
          >
            导出台账
          </Button>
        </Space>
      </div>
      <div className="meta">管理员新建的预约直接生效，无需再审；可选归属学生账号。已取消 / 已驳回的预约会自动释放时段。</div>

      <Tabs activeKey={tab} onChange={setTab} items={tabItems} className="scroll-tabs" />

      <Space wrap size={8} style={{ width: '100%' }}>
        <Input
          className="touch"
          style={{ width: 210 }}
          placeholder="申请人 / 班级 / 实验室 / 节次 / 事由"
          value={keyword}
          allowClear
          onChange={(e) => setKeyword(e.target.value)}
          onPressEnter={() => setApplied(keyword.trim())}
        />
        <Select
          allowClear
          showSearch
          optionFilterProp="label"
          placeholder="实验室"
          style={{ width: 170 }}
          value={labId}
          onChange={setLabId}
          options={labs.map((l) => ({ value: l.id, label: `${l.room_code} ${l.name}` }))}
        />
        <DatePicker.RangePicker
          onChange={(v) => setDateRange(v && v[0] && v[1] ? [v[0].format('YYYY-MM-DD'), v[1].format('YYYY-MM-DD')] : undefined)}
        />
        <Select
          allowClear
          placeholder="来源"
          style={{ width: 140 }}
          value={source}
          onChange={setSource}
          options={SOURCE_OPTIONS}
        />
        {tab === 'rejected' ? (
          <Select
            allowClear
            placeholder="驳回原因"
            style={{ width: 150 }}
            value={reasonCode}
            onChange={setReasonCode}
            options={REASON_OPTIONS}
          />
        ) : null}
        <Button className="touch" type="primary" onClick={() => setApplied(keyword.trim())}>筛选</Button>
        <Button className="touch" onClick={resetFilters}>重置</Button>
      </Space>

      {selected.length > 0 ? (
        <Alert
          type="info"
          showIcon
          message={`已选 ${selected.length} 条`}
          action={
            <Space wrap>
              <Button size="small" disabled={busy} onClick={() => void runAction(() => reservationsApi.batchReview({ ids: selected, action: 'approve' }), '批量通过完成')}>批量通过</Button>
              <Button size="small" disabled={busy} onClick={() => setRejectIds(selected)}>批量驳回</Button>
              <Button size="small" disabled={busy} onClick={() => void runAction(() => reservationsApi.batchReview({ ids: selected, action: 'complete' }), '批量完成')}>批量完成</Button>
              <Button size="small" danger disabled={busy} onClick={() => setCancelIds(selected)}>批量取消</Button>
              <Popconfirm
                title={`删除选中的 ${selected.length} 条预约记录？`}
                description="从台账移除，删除动作写入审计日志；占用中的预约时段会自动释放。"
                okText="删除"
                okButtonProps={{ danger: true }}
                onConfirm={() => void runAction(() => reservationsApi.batchReview({ ids: selected, action: 'delete' }), '批量删除完成')}
              >
                <Button size="small" danger disabled={busy}>批量删除</Button>
              </Popconfirm>
              <Button size="small" type="link" onClick={() => setSelected([])}>取消选择</Button>
            </Space>
          }
        />
      ) : null}

      {error ? <Alert type="error" showIcon message={error} action={<Button size="small" onClick={() => void load()}>重新加载</Button>} /> : null}

      <Spin spinning={loading}>
        <Table
          scroll={{ x: 1500 }}
          rowKey="id"
          dataSource={items}
          columns={columns}
          locale={{ emptyText: <Empty description="没有符合筛选条件的预约" /> }}
          rowSelection={{
            selectedRowKeys: selected,
            onChange: (keys) => setSelected(keys.map(String)),
            getCheckboxProps: (r) => ({ disabled: !['pending', 'approved'].includes(r.status) }),
          }}
          pagination={{
            current: page,
            pageSize,
            total,
            showSizeChanger: true,
            showTotal: (n) => `共 ${n} 条`,
            onChange: (p, s) => {
              setPage(p);
              setPageSize(s);
            },
          }}
        />
      </Spin>

      {/* 详情抽屉：基础信息 + 完整操作时间线 */}
      <Drawer
        title="预约详情"
        open={!!detailId}
        onClose={() => setDetailId(null)}
        width={520}
        extra={
          detail ? <Tag color="blue">{STATUS_TEXT[detail.status] ?? detail.status}</Tag> : null
        }
      >
        {detailLoading ? (
          <Spin />
        ) : detail ? (
          <div className="stack">
            <Descriptions column={1} size="small" bordered>
              <Descriptions.Item label="申请人">{detail.user_name || '—'}</Descriptions.Item>
              <Descriptions.Item label="班级 / 教研组">{detail.class_or_group || detail.grade || '—'}</Descriptions.Item>
              <Descriptions.Item label="实验室">{detail.lab ? `${detail.lab.name}（${detail.lab.room_code}）` : detail.lab_id}</Descriptions.Item>
              <Descriptions.Item label="日期节次">{detail.date} {(detail.period_names ?? []).join('、')}</Descriptions.Item>
              <Descriptions.Item label="事由">{detail.remark || '—'}</Descriptions.Item>
              <Descriptions.Item label="来源">{sourceLabel(detail.source)}</Descriptions.Item>
              <Descriptions.Item label="状态"><StatusBadge status={detail.status as ReservationStatus} reasonType={detail.reason_type} /></Descriptions.Item>
              {detail.reason_label ? <Descriptions.Item label="驳回原因">{detail.reason_label}{detail.reject_reason_detail ? ` · ${detail.reject_reason_detail}` : ''}</Descriptions.Item> : null}
              {detail.cancel_reason ? <Descriptions.Item label="取消原因">{detail.cancel_reason}</Descriptions.Item> : null}
              {detail.admin_note ? <Descriptions.Item label="内部备注">{detail.admin_note}</Descriptions.Item> : null}
              <Descriptions.Item label="创建时间">{fmtTime(detail.created_at)}</Descriptions.Item>
            </Descriptions>
            <div>
              <h4 style={{ margin: '12px 0 8px' }}>操作时间线</h4>
              {(detail.events ?? []).length === 0 ? (
                <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="暂无操作记录" />
              ) : (
                <Timeline
                  items={(detail.events ?? []).map((e) => ({
                    children: (
                      <div>
                        <strong>{EVENT_TEXT[e.action] ?? e.action}</strong>
                        <div className="meta" style={{ fontSize: 12 }}>
                          {e.actor_name ?? '系统'} · {fmtTime(e.created_at)}
                        </div>
                        {e.note ? <div className="meta" style={{ fontSize: 12 }}>{e.note}</div> : null}
                      </div>
                    ),
                  }))}
                />
              )}
            </div>
          </div>
        ) : (
          <Empty description="详情加载失败" />
        )}
      </Drawer>

      <RejectDrawer
        open={rejectIds.length > 0}
        onClose={() => setRejectIds([])}
        onSubmit={({ reason_code, reason_detail }) => doReject(reason_code, reason_detail)}
      />

      <Modal
        title={`取消预约${cancelIds.length > 1 ? `（${cancelIds.length} 条）` : ''}`}
        open={cancelIds.length > 0}
        onCancel={() => setCancelIds([])}
        onOk={() => void doCancel()}
        okText="确认取消"
        okButtonProps={{ danger: true, loading: busy }}
        destroyOnClose
      >
        <p className="muted">取消后该时段会立即释放，可供其他师生预约。原因会记入操作时间线并通知申请人。</p>
        <Input.TextArea
          rows={3}
          maxLength={200}
          showCount
          placeholder="如：实验计划调整 / 设备检修"
          value={cancelReason}
          onChange={(e) => setCancelReason(e.target.value)}
        />
      </Modal>

      <Modal
        title="编辑事由 / 内部备注"
        open={!!remarkRow}
        onCancel={() => setRemarkRow(null)}
        onOk={() => {
          if (!remarkRow) return;
          void runAction(
            () => reservationsApi.updateRemark(remarkRow.id, { remark: remarkText, admin_note: adminNote }),
            '备注已更新',
          ).then(() => setRemarkRow(null));
        }}
        okText="保存"
        destroyOnClose
      >
        <p className="muted">事由对申请人可见；内部备注只有管理员在审核详情里能看到。</p>
        <Input.TextArea rows={2} maxLength={500} showCount placeholder="事由" value={remarkText} onChange={(e) => setRemarkText(e.target.value)} />
        <Input.TextArea rows={2} maxLength={500} showCount placeholder="内部备注（选填）" style={{ marginTop: 10 }} value={adminNote} onChange={(e) => setAdminNote(e.target.value)} />
      </Modal>

      <CreateReservationModal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        onOk={() => {
          setCreateOpen(false);
          resetFilters();
          setTab('approved');
          setPage(1);
          void load();
        }}
      />
    </div>
  );
}

function CreateReservationModal(props: { open: boolean; onClose: () => void; onOk: () => void }) {
  const [form] = Form.useForm();
  const [labs, setLabs] = useState<Lab[]>([]);
  const [periods, setPeriods] = useState<Period[]>([]);
  const [users, setUsers] = useState<UserAccount[]>([]);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!props.open) return;
    form.resetFields();
    void Promise.all([
      labsApi.list({ page: 1, limit: 100 }),
      periodsApi.list(),
      usersApi.list({ page: 1, limit: 200 }),
    ])
      .then(([l, p, u]) => {
        setLabs(l.items.filter((x) => isBookable(x)));
        setPeriods(p);
        setUsers(u.items.filter((x) => x.role !== 'admin' && x.status === 'active'));
      })
      .catch(() => message.error('基础数据加载失败'));
  }, [props.open, form]);

  return (
    <Modal
      title="新建预约 / 代学生预约"
      open={props.open}
      onCancel={props.onClose}
      okText="创建预约"
      confirmLoading={saving}
      destroyOnClose
      onOk={async () => {
        let v;
        try {
          v = await form.validateFields();
        } catch {
          return;
        }
        setSaving(true);
        try {
          await reservationsApi.create({
            lab_id: v.lab_id,
            date: v.date.format('YYYY-MM-DD'),
            period_ids: v.period_ids,
            remark: v.remark || undefined,
            admin_note: v.admin_note || undefined,
            on_behalf_of_user_id: v.on_behalf_of_user_id || undefined,
            client_token: newClientToken(),
          });
          message.success(v.on_behalf_of_user_id ? '已代该账号创建预约并直接生效' : '预约已创建并直接生效');
          props.onOk();
        } catch (e) {
          message.error(errText(e));
        } finally {
          setSaving(false);
        }
      }}
    >
      <Form form={form} layout="vertical" preserve={false}>
        <Form.Item
          name="on_behalf_of_user_id"
          label="预约归属（代谁约）"
          extra="不选＝以管理员本人创建；选择了学生/教师账号，预约会记在该账号名下并通知本人。管理员创建直接生效，无需再审。"
        >
          <Select
            allowClear
            showSearch
            placeholder="默认：管理员本人"
            optionFilterProp="label"
            options={users.map((u) => ({
              value: u.id,
              label: `${u.name} · ${u.class_name || u.principal}${u.role === 'teacher' ? '（教师）' : '（学生）'}`,
            }))}
          />
        </Form.Item>
        <Form.Item name="lab_id" label="实验室" rules={[{ required: true, message: '请选择实验室' }]}>
          <Select
            showSearch
            optionFilterProp="label"
            options={labs.map((l) => ({ value: l.id, label: `${l.room_code} ${l.name}` }))}
            placeholder="仅显示已开放的实验室"
          />
        </Form.Item>
        <Form.Item name="date" label="日期" rules={[{ required: true, message: '请选择日期' }]}>
          <DatePicker style={{ width: '100%' }} />
        </Form.Item>
        <Form.Item name="period_ids" label="节次" rules={[{ required: true, message: '请至少选择一个节次' }]}>
          <Select
            mode="multiple"
            options={periods.map((p) => ({ value: p.id, label: `${p.name} ${p.starts_local}-${p.ends_local}` }))}
            placeholder="可多选连续节次"
          />
        </Form.Item>
        <Form.Item name="remark" label="事由 / 备注" extra="原样展示在审核台账，不再被系统自动改写">
          <Input.TextArea rows={2} maxLength={500} showCount placeholder="如：高一二班 40 人 物理实验" />
        </Form.Item>
        <Form.Item name="admin_note" label="内部备注（仅管理员可见）">
          <Input.TextArea rows={2} maxLength={500} showCount placeholder="选填，如：校方统一安排" />
        </Form.Item>
      </Form>
      {periods.length === 0 ? (
        <p className="muted">
          还没有节次，无法创建预约。请先到 <Link to="/admin/labs">实验室与节次</Link> 导入常用节次。
        </p>
      ) : null}
      {labs.length === 0 ? <p className="muted">当前没有开放的实验室，请先在实验室与节次页开放房间。</p> : null}
      {users.length === 0 ? <p className="muted">系统里暂无学生/教师账号；仍可以管理员本人名义创建预约。</p> : null}
    </Modal>
  );
}
