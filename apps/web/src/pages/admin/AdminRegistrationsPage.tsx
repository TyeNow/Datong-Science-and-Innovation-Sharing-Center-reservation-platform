import { Button, Form, Input, Modal, Popconfirm, Segmented, Select, Space, Table, message } from 'antd';
import { useEffect, useState } from 'react';
import { BatchBar } from '../../components/BatchBar';
import { EmptyState } from '../../components/EmptyState';
import { formatDateTime } from '../../lib/format';
import { rosterApi, usersApi } from '../../services/resources';
import type { ApprovalStatus, RegistrationItem, RosterItem } from '../../types/api';

const STATUS_LABEL: Record<ApprovalStatus, string> = {
  pending: '待审核',
  approved: '已通过',
  rejected: '已驳回',
};

const ROLE_LABEL: Record<string, string> = { student: '学生', teacher: '教师' };

/** 每行一条：班级,姓名[,年级]；也支持制表符或空格分隔。 */
function parseRosterText(text: string) {
  return text
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => {
      const parts = line.split(/[,，\t]+|\s+/).filter(Boolean);
      return { class_name: parts[0] || '', name: parts[1] || '', grade: parts[2] };
    })
    .filter((r) => r.class_name && r.name);
}

export function AdminRegistrationsPage() {
  const [status, setStatus] = useState<ApprovalStatus>('pending');
  const [role, setRole] = useState<string | undefined>(undefined);
  const [items, setItems] = useState<RegistrationItem[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(false);
  const [rejecting, setRejecting] = useState<RegistrationItem | null>(null);
  const [reason, setReason] = useState('');
  const [selected, setSelected] = useState<string[]>([]);
  const [rosterOpen, setRosterOpen] = useState(false);

  async function load() {
    setLoading(true);
    try {
      const data = await usersApi.registrations({ status, role, page, limit: 20 });
      setItems(data.items);
      setTotal(data.total);
    } catch {
      message.error('审核列表加载失败');
      setItems([]);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [status, role, page]);

  return (
    <div className="stack">
      <h1 className="page-title">注册审核</h1>
      <p className="meta">
        学生账号为「班级 姓名」，命中在册名单免审核直接开通；教师账号为 18 位身份证号码，需实验员审核。
      </p>
      <div className="row" style={{ flexWrap: 'wrap' }}>
        <Segmented
          value={status}
          onChange={(v) => {
            setStatus(v as ApprovalStatus);
            setPage(1);
            setSelected([]);
          }}
          options={[
            { label: '待审核', value: 'pending' },
            { label: '已通过', value: 'approved' },
            { label: '已驳回', value: 'rejected' },
          ]}
        />
        <Select
          allowClear
          placeholder="全部身份"
          style={{ width: 140 }}
          value={role}
          onChange={(v) => {
            setRole(v);
            setPage(1);
            setSelected([]);
          }}
          options={[
            { value: 'student', label: '学生' },
            { value: 'teacher', label: '教师' },
          ]}
        />
        <Button className="touch" onClick={() => setRosterOpen(true)}>
          学生名单（免审核）
        </Button>
        <span className="meta">共 {total} 条</span>
      </div>
      <BatchBar
        count={selected.length}
        actions={[
          { key: 'approve', label: '批量通过' },
          {
            key: 'reject',
            label: '批量驳回',
            danger: true,
            reason: '信息不符合要求，请核对后重新提交',
            confirm: '统一驳回原因：信息不符合要求，请核对后重新提交。',
          },
          { key: 'delete', label: '批量删除', danger: true, confirm: '真删除账号，不只是驳回。' },
        ]}
        onRun={(action, why) =>
          usersApi.batchReview(selected, action as 'approve' | 'reject' | 'delete', why)
        }
        onDone={() => {
          setSelected([]);
          void load();
        }}
      />
      {items.length === 0 && !loading ? (
        <EmptyState text="暂无注册申请。" />
      ) : (
        <Table
          rowKey="id"
          loading={loading}
          dataSource={items}
          scroll={{ x: 1040 }}
          pagination={{ current: page, pageSize: 20, total, onChange: setPage }}
          rowSelection={{ selectedRowKeys: selected, onChange: (keys) => setSelected(keys as string[]) }}
          columns={[
            { title: '姓名', dataIndex: 'name' },
            { title: '账号', dataIndex: 'principal', render: (v: string) => <span className="mono">{v}</span> },
            { title: '身份', dataIndex: 'role', render: (v: string) => ROLE_LABEL[v] ?? v },
            {
              title: '班级 / 教研组',
              dataIndex: 'class_name',
              render: (v: string | null) => v || <span className="meta">未填</span>,
            },
            {
              title: '手机号',
              dataIndex: 'phone',
              render: (v: string | null) => (v ? <span className="mono">{v}</span> : <span className="meta">未录</span>),
            },
            { title: '提交时间', dataIndex: 'submitted_at', render: (v: string) => formatDateTime(v) },
            { title: '状态', dataIndex: 'status', render: (v: ApprovalStatus) => STATUS_LABEL[v] },
            { title: '驳回原因', dataIndex: 'reject_reason', render: (v: string | null) => v || '—' },
            {
              title: '操作',
              width: 210,
              render: (_, row) => (
                <Space size={4} wrap>
                  {row.status === 'pending' ? (
                    <>
                      <Button
                        type="primary"
                        size="small"
                        onClick={async () => {
                          await usersApi.approveRegistration(row.id);
                          message.success('已通过');
                          await load();
                        }}
                      >
                        通过
                      </Button>
                      <Button
                        size="small"
                        danger
                        onClick={() => {
                          setRejecting(row);
                          setReason('');
                        }}
                      >
                        驳回
                      </Button>
                    </>
                  ) : null}
                  <Popconfirm
                    title="删除这条注册申请？"
                    description={
                      row.status === 'approved'
                        ? '该申请已通过，删除会同时停用并移除对应账号，请确认不再需要此账号。'
                        : '从审核队列移除，对应账号会被停用并移除，删除动作写入审计日志。'
                    }
                    okText="删除"
                    okButtonProps={{ danger: true }}
                    onConfirm={async () => {
                      try {
                        await usersApi.remove(row.id);
                        message.success('注册申请已删除');
                        await load();
                      } catch (e) {
                        message.error(e instanceof Error ? e.message : '删除失败');
                      }
                    }}
                  >
                    <Button size="small" type="link" danger>删除</Button>
                  </Popconfirm>
                </Space>
              ),
            },
          ]}
        />
      )}
      <Modal
        title={`驳回 ${rejecting?.name ?? ''} 的注册申请`}
        open={Boolean(rejecting)}
        onCancel={() => setRejecting(null)}
        onOk={async () => {
          const text = reason.trim();
          if (!text) {
            message.warning('请填写驳回原因');
            return;
          }
          if (!rejecting) return;
          await usersApi.rejectRegistration(rejecting.id, text);
          message.success('已驳回，申报人可查看原因后重新提交');
          setRejecting(null);
          await load();
        }}
      >
        <Form layout="vertical">
          <Form.Item label="驳回原因（申报人可见）" required>
            <Input.TextArea rows={3} maxLength={200} showCount value={reason} onChange={(e) => setReason(e.target.value)} />
          </Form.Item>
        </Form>
      </Modal>
      <RosterModal open={rosterOpen} onClose={() => setRosterOpen(false)} />
    </div>
  );
}

/** 学生免审核白名单：批量粘贴导入 + 批量删除。 */
function RosterModal(props: { open: boolean; onClose: () => void }) {
  const [rows, setRows] = useState<RosterItem[]>([]);
  const [selected, setSelected] = useState<string[]>([]);
  const [text, setText] = useState('');
  const [mode, setMode] = useState<'merge' | 'replace'>('merge');
  const [busy, setBusy] = useState(false);

  async function load() {
    try {
      const data = await rosterApi.list({ page: 1, limit: 200 });
      setRows(data.items);
    } catch {
      message.error('名单加载失败');
    }
  }

  useEffect(() => {
    if (props.open) void load();
  }, [props.open]);

  async function doImport() {
    const parsed = parseRosterText(text);
    if (!parsed.length) {
      message.warning('没有可导入的行，请按「班级,姓名」每行一条填写');
      return;
    }
    setBusy(true);
    try {
      const r = await rosterApi.import(parsed, mode);
      message.success(`新增 ${r.created ?? 0} 条，更新 ${r.updated ?? 0} 条，跳过 ${r.skipped?.length ?? 0} 条`);
      setText('');
      await load();
    } catch (e) {
      message.error(e instanceof Error ? e.message : '导入失败');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      title="学生名单 · 免审核白名单"
      open={props.open}
      onCancel={props.onClose}
      footer={null}
      width={760}
    >
      <p className="meta">
        学生注册时按「班级 + 姓名」精确匹配本名单，命中即直接开通并强制首次改密；未命中仍进审核队列。
      </p>
      <Input.TextArea
        rows={5}
        value={text}
        onChange={(e) => setText(e.target.value)}
        placeholder={'每行一条，例如：\n高一二班,张三,高一\n高一二班,李四\n高三一班,王五'}
      />
      <div className="row" style={{ flexWrap: 'wrap', marginTop: 12 }}>
        <Select
          value={mode}
          onChange={setMode}
          style={{ width: 180 }}
          options={[
            { value: 'merge', label: '追加合并（默认）' },
            { value: 'replace', label: '清空后整批替换' },
          ]}
        />
        <Button type="primary" className="touch" loading={busy} onClick={() => void doImport()}>
          批量导入
        </Button>
        <span className="meta">当前 {rows.length} 条</span>
      </div>
      <BatchBar
        count={selected.length}
        actions={[{ key: 'delete', label: '批量移出名单', danger: true }]}
        onRun={() => rosterApi.batchDelete(selected)}
        onDone={() => {
          setSelected([]);
          void load();
        }}
      />
      <Table
        rowKey="id"
        size="small"
        dataSource={rows}
        pagination={false}
        scroll={{ y: 260 }}
        rowSelection={{ selectedRowKeys: selected, onChange: (keys) => setSelected(keys as string[]) }}
        columns={[
          { title: '班级', dataIndex: 'class_name' },
          { title: '姓名', dataIndex: 'name' },
          { title: '年级', dataIndex: 'grade', render: (v: string | null) => v || '—' },
          {
            title: '操作',
            render: (_, r) => (
              <Button
                size="small"
                danger
                onClick={async () => {
                  await rosterApi.remove(r.id);
                  await load();
                }}
              >
                移除
              </Button>
            ),
          },
        ]}
      />
    </Modal>
  );
}
