import { Button, DatePicker, Form, Input, InputNumber, Modal, Select, Table, message } from 'antd';
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { BatchBar } from '../../components/BatchBar';
import { CourseTime } from '../../components/CourseTime';
import { EmptyState } from '../../components/EmptyState';
import { StatusBadge } from '../../components/StatusBadge';
import { newClientToken } from '../../lib/client-token';
import { courseStatusLabel } from '../../lib/status';
import { coursesApi, labsApi, periodsApi } from '../../services/resources';
import type { BatchResult, Course, Lab, Period } from '../../types/api';

export function AdminCoursesPage() {
  const [items, setItems] = useState<Course[]>([]);
  const [labs, setLabs] = useState<Lab[]>([]);
  const [periods, setPeriods] = useState<Period[]>([]);
  const [open, setOpen] = useState(false);
  const [error, setError] = useState('');
  const [selected, setSelected] = useState<string[]>([]);

  async function load() {
    try {
      const [c, l, p] = await Promise.all([
        coursesApi.list({ page: 1, limit: 50 }),
        labsApi.list({ page: 1, limit: 50 }),
        periodsApi.list(),
      ]);
      setItems(c.items);
      setLabs(l.items);
      setPeriods(p);
      setError('');
    } catch {
      setError('课程列表失败');
    }
  }

  useEffect(() => {
    void load();
  }, []);

  async function publish(row: Course) {
    await coursesApi.publish(row.id, newClientToken());
  }

  async function remove(ids: string[]) {
    Modal.confirm({
      title: `真删除选中的 ${ids.length} 门开放课？`,
      content: '删除后课程从列表中消失（数据留存可追溯），不只是下架；已报名记录请先在报名管理中处理。',
      okText: '确认删除',
      okButtonProps: { danger: true },
      onOk: async () => {
        const r = await coursesApi.batchDelete(ids);
        message.success(`已删除 ${r.deleted ?? r.succeeded ?? 0} 门`);
        setSelected([]);
        await load();
      },
    });
  }

  return (
    <div className="stack">
      <h1 className="page-title">开放实验</h1>
      <div className="row" style={{ flexWrap: 'wrap', gap: 8 }}>
        <Button type="primary" className="touch" onClick={() => setOpen(true)}>
          发布开放课
        </Button>
        <span className="meta">支持勾选后批量发布、批量真删除</span>
      </div>
      <BatchBar
        count={selected.length}
        actions={[
          { key: 'publish', label: '批量发布', confirm: '仅草稿状态的课程会被发布，其余自动跳过。' },
          { key: 'delete', label: '批量删除', danger: true, confirm: '真删除，不只是下架。' },
        ]}
        onRun={async (action): Promise<BatchResult> => {
          if (action === 'delete') return coursesApi.batchDelete(selected);
          const targets = items.filter((c) => selected.includes(c.id) && c.status === 'draft');
          const settled = await Promise.allSettled(targets.map((c) => publish(c)));
          const skipped = items
            .filter((c) => selected.includes(c.id) && c.status !== 'draft')
            .map((c) => ({ id: c.id, reason: '仅草稿可发布' }));
          settled.forEach((s, i) => {
            if (s.status === 'rejected') {
              skipped.push({
                id: targets[i].id,
                reason: s.reason instanceof Error ? s.reason.message : '节次冲突或实验室不可预约',
              });
            }
          });
          return {
            total: selected.length,
            succeeded: settled.filter((s) => s.status === 'fulfilled').length,
            skipped,
          };
        }}
        onDone={() => {
          setSelected([]);
          void load();
        }}
      />
      {error ? (
        <EmptyState text={error} />
      ) : items.length === 0 ? (
        <EmptyState text="本周暂无开放实验课。" />
      ) : (
        <Table
          scroll={{ x: 860 }}
          rowKey="id"
          dataSource={items}
          pagination={false}
          rowSelection={{ selectedRowKeys: selected, onChange: (keys) => setSelected(keys as string[]) }}
          expandable={{
            expandedRowRender: (c) => <CourseTime course={c} />,
          }}
          columns={[
            { title: '课名', dataIndex: 'title' },
            { title: '开课日期', dataIndex: 'course_date' },
            {
              title: '状态',
              render: (_, r) => <StatusBadge status={r.status} label={courseStatusLabel(r.status)} />,
            },
            { title: '容量', dataIndex: 'capacity' },
            { title: '已报', dataIndex: 'enrolled_count' },
            {
              title: '操作',
              render: (_, r) => (
                <div className="row">
                  {r.status === 'draft' ? (
                    <Button
                      className="touch"
                      type="primary"
                      onClick={() =>
                        Modal.confirm({
                          title: '发布开放课',
                          content: '发布后该房间对应节次立即占用，报名截止不释放。',
                          onOk: async () => {
                            try {
                              await publish(r);
                              message.success(`已发布「${r.title}」`);
                              await load();
                            } catch (e) {
                              message.error(e instanceof Error ? e.message : '发布失败');
                            }
                          },
                        })
                      }
                    >
                      发布
                    </Button>
                  ) : null}
                  <Button className="touch" size="small" danger onClick={() => void remove([r.id])}>
                    删除
                  </Button>
                </div>
              ),
            },
          ]}
        />
      )}
      <CreateCourseModal
        open={open}
        labs={labs}
        periods={periods}
        onClose={() => setOpen(false)}
        onOk={() => void load()}
      />
    </div>
  );
}

function CreateCourseModal(props: {
  open: boolean;
  labs: Lab[];
  periods: Period[];
  onClose: () => void;
  onOk: () => void;
}) {
  const [form] = Form.useForm();
  const [saving, setSaving] = useState(false);
  return (
    <Modal
      title="发布开放课"
      open={props.open}
      onCancel={props.onClose}
      okText="创建并发布"
      confirmLoading={saving}
      onOk={async () => {
        let v;
        try {
          v = await form.validateFields();
        } catch {
          return;
        }
        setSaving(true);
        try {
          const created = await coursesApi.create({
            title: v.title,
            lab_id: v.lab_id,
            course_date: v.course_date.format('YYYY-MM-DD'),
            period_ids: v.period_ids,
            signup_open_at: v.signup[0].toISOString(),
            signup_close_at: v.signup[1].toISOString(),
            capacity: v.capacity,
          });
          // 创建草稿后直接发布：只建草稿会让「发布开放课」看起来毫无反应。
          try {
            await coursesApi.publish(created.id, newClientToken());
            message.success(`已发布「${created.title}」，对应节次立即占用`);
          } catch (e) {
            message.warning(
              `草稿已保存，但自动发布失败：${e instanceof Error ? e.message : '请检查冲突'}。可在列表点「发布」重试。`,
            );
          }
          form.resetFields();
          props.onOk();
          props.onClose();
        } catch (e) {
          message.error(e instanceof Error ? e.message : '创建失败，请检查必填项');
        } finally {
          setSaving(false);
        }
      }}
    >
      <Form form={form} layout="vertical">
        <Form.Item name="title" label="课名" rules={[{ required: true }]}>
          <Input />
        </Form.Item>
        <Form.Item name="lab_id" label="实验室" rules={[{ required: true }]}>
          <Select options={props.labs.map((l) => ({ value: l.id, label: `${l.room_code} ${l.name}` }))} />
        </Form.Item>
        <Form.Item name="course_date" label="开课日期" rules={[{ required: true }]}>
          <DatePicker />
        </Form.Item>
        <Form.Item name="period_ids" label="节次" rules={[{ required: true }]}>
          <Select mode="multiple" options={props.periods.map((p) => ({ value: p.id, label: p.name }))} />
        </Form.Item>
        <Form.Item name="signup" label="报名开始 / 报名截止" rules={[{ required: true }]}>
          <DatePicker.RangePicker showTime />
        </Form.Item>
        <Form.Item name="capacity" label="容量" rules={[{ required: true }]}>
          <InputNumber min={1} />
        </Form.Item>
      </Form>
      {props.periods.length === 0 ? (
        <p className="muted">
          节次目录为空，无法创建开放课。请先到 <Link to="/admin/labs">实验室与节次</Link> 导入常用节次。
        </p>
      ) : null}
    </Modal>
  );
}
