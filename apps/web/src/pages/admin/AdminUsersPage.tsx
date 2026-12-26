import { Badge, Button, Form, Input, Modal, Select, Switch, Table, Tag, message } from 'antd';
import { useEffect, useState } from 'react';
import { BatchBar } from '../../components/BatchBar';
import { EmptyState } from '../../components/EmptyState';
import { formatDate } from '../../lib/format';
import { usersApi } from '../../services/resources';
import { ClassAssignmentModal } from './ClassAssignmentModal';
import type { Role, UserAccount, UserPermissionAction } from '../../types/api';

const ROLE_META: Record<Role, { label: string; color: string }> = {
  admin: { label: '管理员 / 实验员', color: 'blue' },
  teacher: { label: '教师', color: 'green' },
  student: { label: '学生', color: 'default' },
};

const BATCH_ACTIONS = [
  { key: 'set_role:teacher', label: '设为教师' },
  { key: 'set_role:student', label: '设为学生' },
  { key: 'set_role:admin', label: '设为管理员', confirm: '管理员可管理全校数据与账号，请确认。' },
  { key: 'enable', label: '批量启用' },
  { key: 'disable', label: '批量停用', danger: true, confirm: '停用后该账号立即无法登录。' },
  { key: 'revoke', label: '强制下线' },
  { key: 'delete', label: '批量删除', danger: true, confirm: '真删除，账号将从列表消失。' },
];

export function AdminUsersPage() {
  const [items, setItems] = useState<UserAccount[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [keyword, setKeyword] = useState('');
  const [searched, setSearched] = useState('');
  const [roleFilter, setRoleFilter] = useState<string | undefined>();
  const [statusFilter, setStatusFilter] = useState<string | undefined>();
  const [selected, setSelected] = useState<string[]>([]);
  const [editing, setEditing] = useState<UserAccount | null>(null);
  const [assigning, setAssigning] = useState<UserAccount | null>(null);
  const [error, setError] = useState('');

  async function load() {
    try {
      const res = await usersApi.list({
        page,
        limit: 20,
        ...(searched ? { keyword: searched } : {}),
        ...(roleFilter ? { role: roleFilter } : {}),
        ...(statusFilter ? { status: statusFilter } : {}),
      });
      setItems(res.items);
      setTotal(res.total);
      setError('');
    } catch (e) {
      setError(e instanceof Error ? e.message : '账号列表加载失败');
    }
  }

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [page, searched, roleFilter, statusFilter]);

  function deleteOne(u: UserAccount) {
    Modal.confirm({
      title: `删除账号「${u.name}」？`,
      content: '真删除：账号将被停用并移出列表，已产生的预约与申请记录仍保留。',
      okText: '确认删除',
      okButtonProps: { danger: true },
      onOk: async () => {
        await usersApi.remove(u.id);
        message.success('已删除');
        await load();
      },
    });
  }

  return (
    <div className="stack">
      <h1 className="page-title">账号与权限</h1>
      <p className="meta">
        管理全校账号的角色与可用状态。共 {total} 个账号。系统会自动阻止修改当前登录账号，并至少保留一名启用中的管理员。
      </p>

      <div className="row" style={{ flexWrap: 'wrap' }}>
        <Input.Search
          allowClear
          placeholder="按账号或姓名搜索"
          value={keyword}
          onChange={(e) => setKeyword(e.target.value)}
          onSearch={(v) => { setPage(1); setSearched(v.trim()); }}
          style={{ maxWidth: 260 }}
        />
        <Select
          allowClear
          placeholder="角色"
          value={roleFilter}
          onChange={(v) => { setPage(1); setRoleFilter(v); }}
          style={{ width: 160 }}
          options={[
            { value: 'admin', label: '管理员 / 实验员' },
            { value: 'teacher', label: '教师' },
            { value: 'student', label: '学生' },
          ]}
        />
        <Select
          allowClear
          placeholder="状态"
          value={statusFilter}
          onChange={(v) => { setPage(1); setStatusFilter(v); }}
          style={{ width: 130 }}
          options={[
            { value: 'active', label: '启用' },
            { value: 'disabled', label: '停用' },
          ]}
        />
        <Button onClick={() => void load()}>刷新</Button>
      </div>

      <BatchBar
        count={selected.length}
        actions={BATCH_ACTIONS}
        onRun={(key) => {
          const [action, role] = key.split(':');
          return usersApi.batchPermissions(selected, action as UserPermissionAction, role as Role | undefined);
        }}
        onDone={() => {
          setSelected([]);
          void load();
        }}
      />

      {error ? (
        <EmptyState text={error} kind="image" />
      ) : items.length === 0 ? (
        <EmptyState text="没有符合条件的账号" kind="image" />
      ) : (
        <Table
          rowKey="id"
          scroll={{ x: 940 }}
          dataSource={items}
          rowSelection={{ selectedRowKeys: selected, onChange: (keys) => setSelected(keys as string[]) }}
          pagination={{ current: page, pageSize: 20, total, onChange: setPage, showSizeChanger: false }}
          columns={[
            { title: '账号', dataIndex: 'principal', width: 220 },
            { title: '姓名', dataIndex: 'name', width: 110 },
            {
              title: '角色',
              dataIndex: 'role',
              width: 150,
              render: (r: Role) => <Tag color={ROLE_META[r]?.color}>{ROLE_META[r]?.label ?? r}</Tag>,
            },
            {
              title: '状态',
              dataIndex: 'status',
              width: 100,
              render: (s: string) => <Badge status={s === 'active' ? 'success' : 'error'} text={s === 'active' ? '启用' : '停用'} />,
            },
            {
              title: '所在班级 / 教研组',
              width: 160,
              render: (_, u) => (
                <span className="meta">
                  {u.role === 'teacher' ? u.class_name || u.grade || '—' : u.class_name || '未分班'}
                </span>
              ),
            },
            {
              title: '手机号',
              width: 130,
              render: (_, u) => <span className="meta">{u.phone || '未登记'}</span>,
            },
            {
              title: '创建时间',
              width: 130,
              render: (_, u) => <span className="meta">{u.created_at ? formatDate(u.created_at) : '—'}</span>,
            },
            {
              title: '操作',
              width: 210,
              fixed: 'right',
              render: (_, u) => (
                <div className="row">
                  <Button className="touch" size="small" onClick={() => setEditing(u)}>设置权限</Button>
                  {u.role !== 'admin' ? (
                    <Button className="touch" size="small" onClick={() => setAssigning(u)}>
                      {u.role === 'teacher' ? '任教班级' : '所在班级'}
                    </Button>
                  ) : null}
                  <Button className="touch" size="small" danger onClick={() => deleteOne(u)}>删除</Button>
                </div>
              ),
            },
          ]}
        />
      )}

      <EditModal item={editing} onClose={() => setEditing(null)} onOk={() => void load()} />
      <ClassAssignmentModal
        item={assigning}
        onClose={() => setAssigning(null)}
        onSaved={() => {
          message.success('班级归属已保存');
          void load();
        }}
      />
    </div>
  );
}

function EditModal(props: { item: UserAccount | null; onClose: () => void; onOk: () => void }) {
  const [form] = Form.useForm();
  const [saving, setSaving] = useState(false);
  const item = props.item;

  useEffect(() => {
    if (!item) return;
    form.setFieldsValue({
      name: item.name,
      role: item.role,
      status: item.status,
      reset_password: '',
      force_revoke: false,
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [item]);

  return (
    <Modal
      title={`设置权限 · ${item?.name ?? ''}`}
      open={Boolean(item)}
      onCancel={props.onClose}
      okText="保存"
      confirmLoading={saving}
      onOk={async () => {
        if (!item) return;
        const v = await form.validateFields();
        setSaving(true);
        try {
          const body: Parameters<typeof usersApi.patch>[1] = {
            name: v.name,
            role: v.role,
            status: v.status,
            force_revoke: Boolean(v.force_revoke),
          };
          if (v.reset_password) body.reset_password = v.reset_password;
          await usersApi.patch(item.id, body);
          message.success('权限已更新');
          props.onOk();
          props.onClose();
        } catch (e) {
          message.error(e instanceof Error ? e.message : '保存失败');
        } finally {
          setSaving(false);
        }
      }}
    >
      <p className="meta" style={{ marginTop: 0 }}>登录账号：{item?.principal}</p>
      <Form form={form} layout="vertical">
        <Form.Item name="name" label="姓名" rules={[{ required: true }]}>
          <Input />
        </Form.Item>
        <Form.Item name="role" label="角色 / 权限" rules={[{ required: true }]}>
          <Select
            options={[
              { value: 'student', label: '学生 — 查看安排、提交申请、报名开放课' },
              { value: 'teacher', label: '教师 — 预约实验室、代学生申请、填写记录' },
              { value: 'admin', label: '管理员 / 实验员 — 全校资源、审核、账号与规则' },
            ]}
          />
        </Form.Item>
        <Form.Item name="status" label="账号状态" rules={[{ required: true }]}>
          <Select options={[{ value: 'active', label: '启用' }, { value: 'disabled', label: '停用（立即无法登录）' }]} />
        </Form.Item>
        <Form.Item name="reset_password" label="重置密码（留空表示不修改）" extra="填写后该账号下次登录需先修改密码">
          <Input.Password placeholder="至少 6 位" />
        </Form.Item>
        <Form.Item name="force_revoke" label="强制下线" valuePropName="checked" extra="立即使该账号已签发的登录令牌失效">
          <Switch />
        </Form.Item>
      </Form>
    </Modal>
  );
}
