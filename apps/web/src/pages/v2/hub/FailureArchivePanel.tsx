import { useMemo, useState } from 'react';
import {
  Alert,
  Button,
  Col,
  Empty,
  Form,
  Input,
  Modal,
  Progress,
  Row,
  Select,
  Space,
  Table,
  Tag,
  Timeline,
  Tooltip,
} from 'antd';
import {
  CheckCircleOutlined,
  ExperimentOutlined,
  PlusOutlined,
  ThunderboltOutlined,
} from '@ant-design/icons';
import {
  classPortraitApi,
  failureArchiveApi,
  type FailureCase,
  type FailureCategoryMeta,
  type FailureIteration,
} from '../../../services/suite';
import { v2Api } from '../../../services/v2';
import { getUser } from '../../../stores/session';
import { LoadBox, Panel, StatCard, notifyErr, notifyOk, useLoader } from './HubCommon';

/**
 * V2.4 · 失败与试错档案（灵感 4）
 *
 * 成长档案里原来只有「做成了什么」。这里补上「没做成什么」：
 *  1. 结构化记一条失败 —— 没做成什么 / 为什么 / 下一版改什么，系统自动归类原因；
 *  2. 迭代过程 —— 一个课题的失败与改进连成时间线，回答「我试了几次才成功」；
 *  3. 教师视角 —— 班级最常在哪一步卡住、还有哪些失败没复盘。
 *
 * 刻意不做的事：不排榜、不打分、不推断因果。
 * 分类只把文字归到九个常见桶里，命中不了就归「其他 / 未说明」。
 */

const STATUS_TEXT: Record<string, string> = {
  open: '待复盘',
  resolved: '已解决',
};

/** 失败原因分类的颜色：教师一眼能看出问题集中在哪一类。 */
const CATEGORY_COLOR: Record<string, string> = {
  operation: 'volcano',
  reagent: 'gold',
  equipment: 'geekblue',
  timing: 'cyan',
  variable: 'purple',
  measurement: 'blue',
  safety: 'red',
  design: 'magenta',
  other: 'default',
};

/** 迭代时间线：失败 → 原因 → 改进 → 是否解决。 */
function IterationTimeline(props: { groups: FailureIteration[] }) {
  if (props.groups.length === 0) {
    return <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="还没有失败档案" />;
  }
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      {props.groups.map((g) => (
        <div key={g.project_id} className="v2hub-failgroup">
          <div className="v2hub-failgroup-head">
            <strong>{g.title}</strong>
            <Space size={4} wrap>
              <Tag color="blue">共试 {g.attempts} 次</Tag>
              <Tag color="green">已解决 {g.resolved}</Tag>
              {g.open > 0 ? <Tag color="orange">待复盘 {g.open}</Tag> : null}
              {props.groups.length > 1 && g.student_name ? (
                <Tag>{g.student_name}</Tag>
              ) : null}
            </Space>
          </div>
          <Timeline
            items={g.steps.map((s) => ({
              color: s.status === 'resolved' ? 'green' : 'orange',
              children: (
                <div>
                  <Space size={4} wrap>
                    <b>第 {s.attempt_no} 次尝试</b>
                    <Tag color={CATEGORY_COLOR[s.category] ?? 'default'}>{s.category_label}</Tag>
                    <Tag color={s.status === 'resolved' ? 'green' : 'orange'}>
                      {STATUS_TEXT[s.status] ?? s.status}
                    </Tag>
                    {s.occurred_on ? <span className="meta">{s.occurred_on}</span> : null}
                  </Space>
                  <div style={{ marginTop: 4 }}>{s.symptom}</div>
                  {s.cause ? (
                    <div className="meta" style={{ marginTop: 2 }}>
                      原因：{s.cause}
                    </div>
                  ) : null}
                  {s.change ? (
                    <div className="meta" style={{ marginTop: 2 }}>
                      改进：{s.change}
                    </div>
                  ) : null}
                </div>
              ),
            }))}
          />
        </div>
      ))}
    </div>
  );
}

export function FailureArchivePanel() {
  const role = getUser()?.role ?? 'student';
  const isStudent = role === 'student';
  const [className, setClassName] = useState<string>('');
  const [categoryFilter, setCategoryFilter] = useState<string>('');
  const [statusFilter, setStatusFilter] = useState<string>('');
  const [creating, setCreating] = useState(false);
  const [saving, setSaving] = useState(false);
  const [form] = Form.useForm();

  const meta = useLoader(() => failureArchiveApi.categories(), []);
  const categories: FailureCategoryMeta[] = meta.data?.items ?? [];

  // 学生看不到班级列表接口（该接口限教师/管理员），这里直接跳过
  const classes = useLoader(
    () => (isStudent ? Promise.resolve({ school_year: '', items: [] }) : classPortraitApi.classes()),
    [isStudent],
  );
  const currentClass = className || classes.data?.items[0]?.class_name || '';

  // 学生看自己；教师/管理员可切班级
  const scopeQuery = useMemo(() => {
    if (isStudent) return {};
    return currentClass ? { class_name: currentClass } : {};
  }, [isStudent, currentClass]);

  const list = useLoader(
    () => failureArchiveApi.list({ ...scopeQuery, category: categoryFilter || undefined, status: statusFilter || undefined }),
    [scopeQuery, categoryFilter, statusFilter],
  );
  const summary = useLoader(() => failureArchiveApi.summary(scopeQuery), [scopeQuery]);
  const iteration = useLoader(() => failureArchiveApi.iteration(scopeQuery), [scopeQuery]);
  const projects = useLoader(
    () => v2Api.projects({ page: 1, page_size: 100 }).catch(() => ({ items: [] })),
    [],
  );

  async function submit(values: {
    project_id?: string;
    symptom?: string;
    cause?: string;
    change?: string;
    category?: string;
  }) {
    if (!values.project_id) {
      notifyErr('请先选择课题');
      return;
    }
    setSaving(true);
    try {
      const r = await failureArchiveApi.create({
        project_id: values.project_id,
        symptom: values.symptom,
        cause: values.cause,
        change: values.change,
        category: values.category,
      });
      notifyOk(
        r.auto_attributed
          ? `已记录，并自动归类为「${r.category_label}」`
          : `已记录，分类为「${r.category_label}」`,
      );
      setCreating(false);
      form.resetFields();
      list.reload();
      summary.reload();
      iteration.reload();
    } catch (e) {
      notifyErr(e instanceof Error ? e.message : '保存失败');
    } finally {
      setSaving(false);
    }
  }

  async function markResolved(row: FailureCase) {
    try {
      await failureArchiveApi.update(row.id, { status: 'resolved' });
      notifyOk('已标记为解决');
      list.reload();
      summary.reload();
      iteration.reload();
    } catch (e) {
      notifyErr(e instanceof Error ? e.message : '操作失败');
    }
  }

  const caseColumns = useMemo(
    () => [
      { title: '课题', dataIndex: 'project_title', key: 'project_title' },
      {
        title: '第几次',
        dataIndex: 'attempt_no',
        key: 'attempt_no',
        width: 80,
        render: (v: number) => `第 ${v} 次`,
      },
      {
        title: '原因分类',
        dataIndex: 'category',
        key: 'category',
        width: 110,
        render: (v: string, r: FailureCase) => (
          <Tag color={CATEGORY_COLOR[v] ?? 'default'}>{r.category_label}</Tag>
        ),
      },
      { title: '没做成什么', dataIndex: 'symptom', key: 'symptom' },
      {
        title: '原因与改进',
        key: 'detail',
        render: (_: unknown, r: FailureCase) => (
          <div className="meta">
            {r.cause ? <div>原因：{r.cause}</div> : null}
            {r.change ? <div>改进：{r.change}</div> : null}
            {!r.cause && !r.change ? <span>还没写原因分析</span> : null}
          </div>
        ),
      },
      {
        title: '状态',
        dataIndex: 'status',
        key: 'status',
        width: 100,
        render: (v: string) => (
          <Tag color={v === 'resolved' ? 'green' : 'orange'}>{STATUS_TEXT[v] ?? v}</Tag>
        ),
      },
      {
        title: '操作',
        key: 'op',
        width: 90,
        render: (_: unknown, r: FailureCase) =>
          r.status === 'resolved' ? null : (
            <Button size="small" type="link" onClick={() => markResolved(r)}>
              标记解决
            </Button>
          ),
      },
    ],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [list.data],
  );

  const items = list.data?.items ?? [];
  const sum = summary.data;
  const it = iteration.data;

  return (
    <div className="v2hub-failarchive">
      <Panel
        title="失败与试错档案"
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
            <Select
              style={{ minWidth: 130 }}
              placeholder="原因分类"
              allowClear
              value={categoryFilter || undefined}
              onChange={(v) => setCategoryFilter(v ?? '')}
              options={categories.map((c) => ({ value: c.key, label: c.label }))}
            />
            <Select
              style={{ minWidth: 110 }}
              placeholder="状态"
              allowClear
              value={statusFilter || undefined}
              onChange={(v) => setStatusFilter(v ?? '')}
              options={[
                { value: 'open', label: '待复盘' },
                { value: 'resolved', label: '已解决' },
              ]}
            />
            <Button type="primary" size="small" icon={<PlusOutlined />} onClick={() => setCreating(true)}>
              记一次失败
            </Button>
          </Space>
        }
      >
        <LoadBox loading={summary.loading} error={summary.error} onRetry={summary.reload}>
          {sum ? (
            <Row gutter={[12, 12]}>
              <Col xs={12} md={6}>
                <StatCard label="失败档案" value={sum.total_cases} hint={`涉及 ${sum.projects} 个课题`} tone="blue" />
              </Col>
              <Col xs={12} md={6}>
                <StatCard label="已解决" value={sum.resolved} hint={`解决率 ${sum.resolved_rate}%`} tone="green" />
              </Col>
              <Col xs={12} md={6}>
                <StatCard label="待复盘" value={sum.open} hint="还没写改进措施" tone="gold" />
              </Col>
              <Col xs={12} md={6}>
                <StatCard
                  label="平均迭代"
                  value={sum.avg_attempt}
                  hint={`${sum.students} 人有失败记录`}
                  tone="purple"
                />
              </Col>
            </Row>
          ) : null}
        </LoadBox>
      </Panel>

      <Row gutter={[12, 12]} style={{ marginTop: 12 }}>
        <Col xs={24} lg={14}>
          <Panel title="迭代过程 · 我试了几次才成功">
            <LoadBox loading={iteration.loading} error={iteration.error} onRetry={iteration.reload}>
              <IterationTimeline groups={it?.items ?? []} />
            </LoadBox>
          </Panel>
        </Col>
        <Col xs={24} lg={10}>
          <Panel title="失败原因分布">
            <LoadBox loading={summary.loading} error={summary.error} onRetry={summary.reload}>
              {sum && sum.buckets.some((b) => b.count > 0) ? (
                <div className="v2hub-buckets">
                  {sum.buckets
                    .filter((b) => b.count > 0)
                    .map((b) => (
                      <Tooltip key={b.key} title={b.hint}>
                        <div className="v2hub-bucket">
                          <div className="v2hub-bucket-label">{b.label}</div>
                          <Progress
                            percent={b.rate}
                            format={() => `${b.count} 条`}
                            size="small"
                            strokeColor={b.key === 'safety' ? 'var(--rp-danger)' : undefined}
                          />
                        </div>
                      </Tooltip>
                    ))}
                </div>
              ) : (
                <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="还没有可归类的失败记录" />
              )}
            </LoadBox>

            {sum && sum.open_items.length > 0 ? (
              <div style={{ marginTop: 12 }}>
                <div style={{ fontSize: 12, color: 'var(--rp-muted)', marginBottom: 6 }}>
                  待复盘清单（{sum.open_items.length} 条）
                </div>
                {sum.open_items.slice(0, 6).map((o) => (
                  <div key={o.id} className="v2hub-failopen">
                    <Space size={4} wrap>
                      <Tag color={CATEGORY_COLOR[o.category] ?? 'default'}>{o.category_label}</Tag>
                      <span className="meta">{o.project_title}</span>
                      {!isStudent ? <span className="meta">{o.student_name}</span> : null}
                    </Space>
                    <div style={{ marginTop: 2 }}>{o.symptom}</div>
                  </div>
                ))}
              </div>
            ) : null}
          </Panel>
        </Col>
      </Row>

      <Panel title="失败档案明细" style={{ marginTop: 12 }}>
        <LoadBox
          loading={list.loading}
          error={list.error}
          onRetry={list.reload}
          empty={items.length === 0}
          emptyText="还没有失败档案。实验没成功也值得记一条 —— 这是成长档案里最有价值的部分。"
        >
          <Table
            rowKey="id"
            size="small"
            columns={caseColumns}
            dataSource={items}
            pagination={{ pageSize: 10, showSizeChanger: false }}
            scroll={{ x: 1000 }}
          />
        </LoadBox>
      </Panel>

      <Alert
        style={{ marginTop: 12 }}
        type="info"
        showIcon
        icon={<ThunderboltOutlined />}
        message="失败档案不参与评分、不排名、不推断因果"
        description="失败原因分类只是把文字归到九个常见桶里，命中不了就归「其他 / 未说明」，不会替学生下结论。"
      />

      <Modal
        title="记一次失败"
        open={creating}
        onCancel={() => setCreating(false)}
        onOk={() => form.submit()}
        confirmLoading={saving}
        okText="保存"
        destroyOnClose
      >
        <Form form={form} layout="vertical" onFinish={submit}>
          <Form.Item
            name="project_id"
            label="课题"
            rules={[{ required: true, message: '请选择课题' }]}
          >
            <Select
              placeholder="这次失败发生在哪个课题"
              options={(projects.data?.items ?? []).map((p) => ({
                value: p.id,
                label: p.title,
              }))}
            />
          </Form.Item>
          <Form.Item
            name="symptom"
            label="没做成什么"
            rules={[{ required: true, message: '请写清这次没做成什么' }]}
          >
            <Input.TextArea
              rows={3}
              placeholder="例如：加热后溶液出现浑浊，无法判定是否为沉淀"
            />
          </Form.Item>
          <Form.Item name="cause" label="为什么没成功">
            <Input.TextArea rows={2} placeholder="例如：加热温度未控住，实际比目标高约 20℃" />
          </Form.Item>
          <Form.Item name="change" label="下一版改什么">
            <Input.TextArea rows={2} placeholder="例如：改用水浴加热并加温度计监控" />
          </Form.Item>
          <Form.Item name="category" label="失败原因分类" extra="不选则由系统按关键词自动归类，归不准可以自己改">
            <Select
              allowClear
              placeholder="自动归类"
              options={categories.map((c) => ({ value: c.key, label: c.label }))}
            />
          </Form.Item>
          <Alert
            type="warning"
            showIcon
            icon={<ExperimentOutlined />}
            message="写失败不会被扣分，也不会出现在任何评优材料里"
            description="这份记录会出现在你的成长报告「迭代过程」里，用来说明你是怎么把问题解决掉的。"
          />
        </Form>
      </Modal>

      {sum && sum.total_cases > 0 ? (
        <div className="meta" style={{ marginTop: 10 }}>
          <CheckCircleOutlined /> {sum.note}
        </div>
      ) : null}
    </div>
  );
}

