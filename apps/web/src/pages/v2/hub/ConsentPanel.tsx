import { useMemo, useState } from 'react';
import {
  Alert,
  Button,
  Col,
  Empty,
  Form,
  Input,
  Modal,
  Row,
  Select,
  Space,
  Table,
  Tag,
  Tooltip,
} from 'antd';
import {
  CheckOutlined,
  ExclamationCircleOutlined,
  PlusOutlined,
  SafetyCertificateOutlined,
} from '@ant-design/icons';
import {
  classPortraitApi,
  consentApi,
  type ConsentQueueItem,
  type ConsentRecord,
} from '../../../services/suite';
import { usersApi } from '../../../services/resources';
import { getUser } from '../../../stores/session';
import { LoadBox, Panel, StatCard, fmtDay, notifyErr, notifyOk, useLoader } from './HubCommon';

/**
 * V2.4 · 未成年人授权核验
 *
 * 此前「授权」只是成果表上的一个手填字段：管理员一条条去改，
 * 家长想撤回时系统不知道该下架哪些内容，授权到期也没人提醒。
 *
 * 这里把授权提升成一等公民：
 *  1. 登记授权 → 生成家长一次性链接，家长凭链接签署；
 *  2. 批量核验队列 —— 一次看到所有待核验的，逐条或批量盖章；
 *  3. 到期提醒 —— 30 天内到期自动提醒，到期后自动失效并收回公开内容；
 *  4. 风险清单 —— 「已对外公开但没有有效授权」的学生一眼可见。
 *
 * 刻意不做的事：不存家长身份证号；不替家长判断该不该授权；不因为撤回就删数据。
 */

const STATUS_COLOR: Record<string, string> = {
  pending: 'default',
  signed: 'blue',
  verified: 'green',
  rejected: 'red',
  expired: 'orange',
  revoked: 'volcano',
};

/** 授权范围的可选项。public 必须显式勾选才允许对外公开。 */
const SCOPE_OPTIONS = [
  { value: 'school', label: '校内展示' },
  { value: 'public', label: '可对外公开（含互联网）' },
  { value: 'photo', label: '含照片、影像等肖像内容' },
];

export function ConsentPanel() {
  const role = getUser()?.role ?? 'student';
  const isStudent = role === 'student';
  const [className, setClassName] = useState<string>('');
  const [selected, setSelected] = useState<string[]>([]);
  const [creating, setCreating] = useState(false);
  const [busy, setBusy] = useState(false);
  const [detailId, setDetailId] = useState<string>('');
  const [studentOptions, setStudentOptions] = useState<{ value: string; label: string }[]>([]);
  const [form] = Form.useForm();

  const classes = useLoader(
    () => (isStudent ? Promise.resolve({ school_year: '', items: [] }) : classPortraitApi.classes()),
    [isStudent],
  );
  const currentClass = className || classes.data?.items[0]?.class_name || '';
  const scopeQuery = useMemo(
    () => (isStudent ? {} : currentClass ? { class_name: currentClass } : {}),
    [isStudent, currentClass],
  );

  const overview = useLoader(() => consentApi.overview(scopeQuery), [scopeQuery]);
  const queue = useLoader(() => consentApi.queue(scopeQuery), [scopeQuery]);
  const records = useLoader(() => consentApi.records({ ...scopeQuery, limit: 100 }), [scopeQuery]);
  const detail = useLoader(
    () => (detailId ? consentApi.record(detailId) : Promise.reject(new Error('未选择记录'))),
    [detailId],
  );

  async function searchStudents(q: string) {
    if (!q.trim()) return;
    try {
      const rows = await usersApi.searchStudents(q.trim());
      setStudentOptions(rows.map((r) => ({ value: r.id, label: `${r.name}（${r.principal}）` })));
    } catch {
      setStudentOptions([]);
    }
  }

  async function create(values: {
    student_id?: string;
    guardian_name?: string;
    guardian_relation?: string;
    guardian_contact?: string;
    scope?: string[];
    note?: string;
  }) {
    if (!values.student_id) {
      notifyErr('请先选择学生');
      return;
    }
    setBusy(true);
    try {
      const out = await consentApi.create({
        student_id: values.student_id,
        guardian_name: values.guardian_name,
        guardian_relation: values.guardian_relation,
        guardian_contact: values.guardian_contact,
        scope: (values.scope ?? ['school']).join(','),
        note: values.note,
      });
      const url = `${window.location.origin}${out.sign_url}`;
      try {
        await navigator.clipboard.writeText(url);
        notifyOk('授权已登记，家长链接已生成并复制');
      } catch {
        notifyOk('授权已登记');
      }
      setCreating(false);
      form.resetFields();
      overview.reload();
      queue.reload();
      records.reload();
    } catch (e) {
      notifyErr(e instanceof Error ? e.message : '登记失败');
    } finally {
      setBusy(false);
    }
  }

  async function verifyOne(id: string) {
    try {
      await consentApi.verify(id);
      notifyOk('已核验生效');
      overview.reload();
      queue.reload();
      records.reload();
      if (detailId === id) detail.reload();
    } catch (e) {
      notifyErr(e instanceof Error ? e.message : '核验失败');
    }
  }

  async function batchVerify() {
    if (!selected.length) {
      notifyErr('请先勾选要核验的授权');
      return;
    }
    setBusy(true);
    try {
      const out = await consentApi.batchVerify({ ids: selected });
      if (out.succeeded > 0) notifyOk(`已核验 ${out.succeeded} 条`);
      if (out.skipped.length > 0) {
        notifyErr(`跳过 ${out.skipped.length} 条：${out.skipped[0]?.reason ?? ''}`);
      }
      setSelected([]);
      overview.reload();
      queue.reload();
      records.reload();
    } catch (e) {
      notifyErr(e instanceof Error ? e.message : '批量核验失败');
    } finally {
      setBusy(false);
    }
  }

  async function revokeOne(id: string) {
    try {
      const out = await consentApi.revoke(id, { reason: '监护人线下提出撤回' });
      notifyOk(`已撤回，收回公开内容 ${out.hidden_public_items} 项`);
      overview.reload();
      queue.reload();
      records.reload();
    } catch (e) {
      notifyErr(e instanceof Error ? e.message : '撤回失败');
    }
  }

  async function scanExpiry() {
    setBusy(true);
    try {
      const out = await consentApi.scanExpiry();
      notifyOk(`已提醒 ${out.reminded} 条、失效 ${out.expired} 条、收回内容 ${out.hidden} 项`);
      overview.reload();
      queue.reload();
      records.reload();
    } catch (e) {
      notifyErr(e instanceof Error ? e.message : '扫描失败');
    } finally {
      setBusy(false);
    }
  }

  const queueItems = queue.data?.items ?? [];
  const recordItems = records.data?.items ?? [];
  const sum = overview.data;

  const queueColumns = useMemo(
    () => [
      { title: '学生', dataIndex: 'student_name', key: 'student_name', width: 110 },
      { title: '班级', dataIndex: 'class_name', key: 'class_name', width: 100, render: (v: string) => v || '—' },
      { title: '监护人', dataIndex: 'guardian_name', key: 'guardian_name', width: 110 },
      {
        title: '授权范围',
        dataIndex: 'scope_labels',
        key: 'scope',
        render: (v: string[]) => (
          <Space size={2} wrap>
            {(v ?? []).map((s) => (
              <Tag key={s}>{s}</Tag>
            ))}
          </Space>
        ),
      },
      {
        title: '状态',
        dataIndex: 'status',
        key: 'status',
        width: 110,
        render: (v: string, r: ConsentQueueItem) => (
          <Tag color={STATUS_COLOR[v] ?? 'default'}>{r.status_label}</Tag>
        ),
      },
      {
        title: '签署时间',
        dataIndex: 'signed_at',
        key: 'signed_at',
        width: 140,
        render: (v: string | null) => (v ? fmtDay(v) : '尚未签署'),
      },
      {
        title: '操作',
        key: 'op',
        width: 150,
        render: (_: unknown, r: ConsentQueueItem) => (
          <Space size={2}>
            <Button size="small" type="link" onClick={() => verifyOne(r.id)}>
              核验
            </Button>
            <Button size="small" type="link" onClick={() => setDetailId(r.id)}>
              详情
            </Button>
          </Space>
        ),
      },
    ],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [queue.data],
  );

  const recordColumns = useMemo(
    () => [
      { title: '学生', dataIndex: 'student_name', key: 'student_name', width: 110 },
      {
        title: '监护人',
        dataIndex: 'guardian_name',
        key: 'guardian_name',
        width: 110,
      },
      {
        title: '范围',
        dataIndex: 'scope_labels',
        key: 'scope',
        width: 200,
        render: (v: string[]) => (
          <Space size={2} wrap>
            {(v ?? []).map((s) => (
              <Tag key={s}>{s}</Tag>
            ))}
          </Space>
        ),
      },
      {
        title: '状态',
        dataIndex: 'status',
        key: 'status',
        width: 110,
        render: (v: string, r: ConsentRecord) => (
          <Tag color={STATUS_COLOR[v] ?? 'default'}>{r.status_label}</Tag>
        ),
      },
      {
        title: '有效期至',
        dataIndex: 'expires_at',
        key: 'expires_at',
        width: 120,
        render: (v: string | null, r: ConsentRecord) => (
          <span style={r.overdue ? { color: 'var(--rp-danger)' } : undefined}>
            {v ? v.slice(0, 10) : '长期'}
          </span>
        ),
      },
      {
        title: '操作',
        key: 'op',
        width: 160,
        render: (_: unknown, r: ConsentRecord) => (
          <Space size={2}>
            <Button size="small" type="link" onClick={() => setDetailId(r.id)}>
              详情
            </Button>
            {['pending', 'signed', 'verified'].includes(r.status) ? (
              <Button size="small" type="link" danger onClick={() => revokeOne(r.id)}>
                撤回
              </Button>
            ) : null}
          </Space>
        ),
      },
    ],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [records.data],
  );

  return (
    <div className="v2hub-consent">
      <Panel
        title="未成年人授权核验"
        extra={
          <Space wrap>
            {!isStudent ? (
              <Select
                style={{ minWidth: 170 }}
                placeholder="选择班级"
                value={currentClass || undefined}
                loading={classes.loading}
                onChange={(v) => setClassName(v)}
                options={(classes.data?.items ?? []).map((c) => ({
                  value: c.class_name,
                  label: `${c.class_name}（${c.students} 人）`,
                }))}
              />
            ) : null}
            <Button size="small" icon={<PlusOutlined />} onClick={() => setCreating(true)}>
              登记授权
            </Button>
            <Button size="small" loading={busy} onClick={() => void scanExpiry()}>
              扫描到期
            </Button>
          </Space>
        }
      >
        <LoadBox loading={overview.loading} error={overview.error} onRetry={overview.reload}>
          {sum ? (
            <Row gutter={[12, 12]}>
              <Col xs={12} md={6}>
                <StatCard label="授权总数" value={sum.total} hint={`已生效 ${sum.verified} 条`} tone="blue" />
              </Col>
              <Col xs={12} md={6}>
                <StatCard label="待签署/待核验" value={sum.pending_sign} hint="家长已签或待签" tone="gold" />
              </Col>
              <Col xs={12} md={6}>
                <StatCard label="30 天内到期" value={sum.expiring_soon} hint="到期自动失效" tone="purple" />
              </Col>
              <Col xs={12} md={6}>
                <Tooltip title="已对外公开、但没有有效授权（含对外公开范围）的学生">
                  <div>
                    <StatCard
                      label="无授权却已公开"
                      value={sum.risky_students}
                      hint="需要尽快补授权"
                      tone={sum.risky_students > 0 ? 'red' : 'green'}
                    />
                  </div>
                </Tooltip>
              </Col>
            </Row>
          ) : null}
        </LoadBox>

        {sum && sum.risky_items.length > 0 ? (
          <Alert
            style={{ marginTop: 12 }}
            type="error"
            showIcon
            icon={<ExclamationCircleOutlined />}
            message={`${sum.risky_items.length} 名学生的含未成年人内容已对外公开，但没有有效授权`}
            description={
              <div>
                {sum.risky_items.slice(0, 8).map((r) => (
                  <div key={r.student_id}>
                    {r.student_name}
                    {r.class_name ? `（${r.class_name}）` : ''} —— {r.public_count} 条已公开
                  </div>
                ))}
                <div style={{ marginTop: 6 }}>
                  处理方式：为其登记授权并核验；或在成果后台把可见性改回「校内可见」。
                </div>
              </div>
            }
          />
        ) : null}
      </Panel>

      <Panel
        title="批量核验队列"
        style={{ marginTop: 12 }}
        extra={
          <Space>
            <Button
              size="small"
              type="primary"
              icon={<CheckOutlined />}
              disabled={!selected.length}
              loading={busy}
              onClick={() => void batchVerify()}
            >
              批量核验（{selected.length}）
            </Button>
          </Space>
        }
      >
        <div className="suite-note">
          家长签署后授权会进入这里。<strong>核验通过</strong>意味着孩子的成果可以按授权范围公开；
          勾选多条可一次盖章，单条失败不影响其它条。
        </div>
        <LoadBox
          loading={queue.loading}
          error={queue.error}
          onRetry={queue.reload}
          empty={queueItems.length === 0}
          emptyText="没有待核验的授权"
        >
          <Table
            rowKey="id"
            size="small"
            columns={queueColumns}
            dataSource={queueItems}
            pagination={{ pageSize: 8, showSizeChanger: false }}
            rowSelection={{
              selectedRowKeys: selected,
              onChange: (keys) => setSelected(keys.map(String)),
            }}
            scroll={{ x: 900 }}
          />
        </LoadBox>
      </Panel>

      <Panel title="授权台账" style={{ marginTop: 12 }}>
        <LoadBox
          loading={records.loading}
          error={records.error}
          onRetry={records.reload}
          empty={recordItems.length === 0}
          emptyText="还没有授权记录。点右上角「登记授权」发起第一份。"
        >
          <Table
            rowKey="id"
            size="small"
            columns={recordColumns}
            dataSource={recordItems}
            pagination={{ pageSize: 10, showSizeChanger: false }}
            scroll={{ x: 900 }}
          />
        </LoadBox>
      </Panel>

      <Alert
        style={{ marginTop: 12 }}
        type="info"
        showIcon
        icon={<SafetyCertificateOutlined />}
        message="授权只在授权范围内生效，撤回只收回公开范围，不删数据"
        description="家长撤回授权后，孩子此前已对外公开的成果会自动改回「校内可见」，其家长简报链接同时停用；成果正文保留在系统内，可恢复。平台不收集家长身份证号等敏感信息。"
      />

      {/* ---------------- 登记授权 ---------------- */}
      <Modal
        title="登记未成年人授权"
        open={creating}
        onCancel={() => setCreating(false)}
        onOk={() => form.submit()}
        confirmLoading={busy}
        okText="登记并生成家长链接"
        destroyOnClose
      >
        <Form form={form} layout="vertical" onFinish={create} initialValues={{ scope: ['school'] }}>
          <Form.Item
            name="student_id"
            label="学生"
            rules={[{ required: true, message: '请选择学生' }]}
          >
            <Select
              showSearch
              placeholder="搜索学生姓名"
              onSearch={(q) => void searchStudents(q)}
              options={studentOptions}
              filterOption={false}
            />
          </Form.Item>
          <Form.Item
            name="guardian_name"
            label="监护人姓名"
            rules={[{ required: true, message: '请填写监护人姓名' }]}
          >
            <Input placeholder="如：张某某" maxLength={80} />
          </Form.Item>
          <Form.Item name="guardian_relation" label="与学生关系" initialValue="parent">
            <Select
              options={[
                { value: 'parent', label: '父亲 / 母亲' },
                { value: 'grandparent', label: '祖父母 / 外祖父母' },
                { value: 'legal', label: '其他法定监护人' },
              ]}
            />
          </Form.Item>
          <Form.Item name="guardian_contact" label="联系方式（选填）">
            <Input placeholder="手机号或邮箱，仅用于提醒续签" maxLength={120} />
          </Form.Item>
          <Form.Item
            name="scope"
            label="授权范围"
            rules={[{ required: true, message: '请至少选择一项' }]}
            extra="勾选「可对外公开」后，孩子的成果才能发布到互联网。"
          >
            <Select mode="multiple" options={SCOPE_OPTIONS} />
          </Form.Item>
          <Form.Item name="note" label="备注（选填）">
            <Input.TextArea rows={2} maxLength={1000} placeholder="如：仅本学期有效" />
          </Form.Item>
        </Form>
      </Modal>

      {/* ---------------- 详情 ---------------- */}
      <Modal
        title="授权详情与事件流水"
        open={Boolean(detailId)}
        onCancel={() => setDetailId('')}
        footer={null}
        width={720}
        destroyOnClose
      >
        <LoadBox loading={detail.loading} error={detail.error} onRetry={detail.reload}>
          {detail.data ? (
            <div>
              <Row gutter={[12, 12]}>
                <Col xs={12} md={8}>
                  <StatCard label="学生" value={detail.data.student_name} hint={detail.data.class_name ?? '未分班'} tone="blue" />
                </Col>
                <Col xs={12} md={8}>
                  <StatCard label="状态" value={detail.data.status_label} hint={`监护人 ${detail.data.guardian_name}`} tone="green" />
                </Col>
                <Col xs={12} md={8}>
                  <StatCard
                    label="有效期至"
                    value={detail.data.expires_at ? detail.data.expires_at.slice(0, 10) : '长期'}
                    hint={detail.data.overdue ? '已过期' : '按期'}
                    tone={detail.data.overdue ? 'red' : 'purple'}
                  />
                </Col>
              </Row>
              {detail.data.signature_text ? (
                <pre
                  style={{
                    marginTop: 12,
                    whiteSpace: 'pre-wrap',
                    background: 'var(--rp-surface)',
                    padding: 12,
                    borderRadius: 8,
                    fontSize: 13,
                  }}
                >
                  {detail.data.signature_text}
                </pre>
              ) : null}
              <div style={{ marginTop: 14, fontSize: 13, color: 'var(--rp-muted)' }}>事件流水</div>
              {detail.data.events.length === 0 ? (
                <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="暂无事件" />
              ) : (
                <div style={{ marginTop: 8 }}>
                  {detail.data.events.map((e) => (
                    <div key={e.id} className="v2hub-consent-event">
                      <Tag color={e.event === 'revoked' || e.event === 'rejected' ? 'red' : 'blue'}>
                        {e.event}
                      </Tag>
                      <span>{e.detail ?? '—'}</span>
                      <span className="meta">
                        {e.actor_name ?? '系统'} · {fmtDay(e.created_at)}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          ) : null}
        </LoadBox>
      </Modal>
    </div>
  );
}
