import { useEffect, useState } from 'react';
import { Button, Card, Col, Empty, Progress, Row, Select, Space, Statistic, Table, Tag, Tooltip } from 'antd';
import { RiseOutlined } from '@ant-design/icons';
import { useNavigate } from 'react-router-dom';
import { suiteApi, type FunnelData, type FunnelTodo, type FunnelTodos } from '../../../services/suite';
import { usersApi } from '../../../services/resources';
import { Panel, asText, useLoader } from './HubCommon';

/**
 * V2.1 · 预约 → 成长 转化漏斗
 *
 * 这个面板回答的是"这套系统到底帮学校沉淀了什么"。
 * 六个环节都是从真实状态算出来的，不是编出来的概念。
 *
 * 刻意不做的事：不给学生排名、不给横向比较。
 * 漏斗看的是系统整体效能，学生层面只有"你自己走到哪一环"。
 */
export function FunnelPanel() {
  const navigate = useNavigate();
  const [studentId, setStudentId] = useState<string>('');
  const [students, setStudents] = useState<{ id: string; name: string }[]>([]);
  const [stage, setStage] = useState<string>('');
  const [days, setDays] = useState<number>(0);

  const data = useLoader<FunnelData>(
    () => suiteApi.funnel(studentId ? { student_id: studentId } : {}),
    [studentId],
  );
  /** V2.2 · 卡点待办队列（H3）：可筛选、可跳转，不在这里改状态。 */
  const todos = useLoader<FunnelTodos>(
    () => suiteApi.funnelTodos({
      ...(studentId ? { student_id: studentId } : {}),
      ...(stage ? { stage } : {}),
      days: String(days),
    }),
    [studentId, stage, days],
  );
  // 加载中也要把骨架显示出来，避免空白页让人以为坏了

  useEffect(() => {
    let alive = true;
    void usersApi
      .list({ role: 'student', limit: 200 })
      .then((page) => {
        if (!alive) return;
        setStudents(page.items.map((u) => ({ id: u.id, name: u.name })));
      })
      .catch(() => {
        /* 学生列表拿不到不影响漏斗主视图 */
      });
    return () => {
      alive = false;
    };
  }, []);

  if (data.error) {
    return (
      <Panel title="转化漏斗">
        <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={`漏斗数据加载失败：${data.error}`} />
      </Panel>
    );
  }

  const stages = data.data?.stages ?? [];
  const durations = data.data?.durations ?? [];
  const trend = data.data?.trend ?? [];
  const scope = data.data?.scope ?? '';

  // 最该改进的一环：流失最多的那一步
  const worst = stages.reduce<{ label: string; dropped: number } | null>(
    (acc, s) => (!acc || s.dropped > acc.dropped ? { label: s.label, dropped: s.dropped } : acc),
    null,
  );

  return (
    <Panel title="预约 → 成长 转化漏斗" extra={<Tag color="blue">{scope}</Tag>}>
      <div className="funnel-body">
        <div className="funnel-toolbar">
          <Space wrap>
            <Select
              allowClear
              showSearch
              placeholder="全部学生（全校视图）"
              style={{ minWidth: 220 }}
              value={studentId || undefined}
              onChange={(v) => setStudentId(v ?? '')}
              options={students.map((s) => ({ value: s.id, label: s.name }))}
              optionFilterProp="label"
            />
            <span className="meta">选择学生可查看单个学生的推进情况</span>
          </Space>
        </div>

        {stages.length === 0 ? (
          <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="暂无数据" />
        ) : (
          <>
            <Row gutter={[12, 12]} className="funnel-stages">
              {stages.map((s) => (
                <Col key={s.key} xs={12} sm={8} md={4}>
                  <Card size="small" className="funnel-stage-card">
                    <Statistic
                      title={s.label}
                      value={s.count}
                      suffix={<span className="meta">{s.rateFromTop}%</span>}
                    />
                    <Progress
                      percent={Math.min(100, s.rateFromTop)}
                      showInfo={false}
                      size="small"
                      strokeColor={s.rateFromTop >= 80 ? 'var(--rp-success)' : s.rateFromTop >= 50 ? 'var(--rp-blue)' : 'var(--rp-danger)'}
                    />
                    {s.dropped > 0 ? (
                      <Tooltip title={`上一环到这一环流失 ${s.dropped} 条`}>
                        <div className="meta funnel-drop">↓ 流失 {s.dropped}</div>
                      </Tooltip>
                    ) : (
                      <div className="meta funnel-drop">&nbsp;</div>
                    )}
                  </Card>
                </Col>
              ))}
            </Row>

            {worst && worst.dropped > 0 ? (
              <div className="funnel-insight">
                <RiseOutlined /> 当前流失最集中的一环是「{worst.label}」，掉了 {worst.dropped} 条。
                这一环通常是流程卡点，值得优先看看。
              </div>
            ) : null}

            <Card
              size="small"
              style={{ marginBottom: 12 }}
              title="卡在哪一环 · 待办队列"
              extra={
                <Space wrap>
                  <Select
                    allowClear
                    placeholder="全部环节"
                    style={{ width: 180 }}
                    value={stage || undefined}
                    onChange={(v) => setStage(v ?? '')}
                    options={[
                      { value: 'submitted', label: '待审核预约' },
                      { value: 'session_opened', label: '通过但未开会话' },
                      { value: 'checked_in', label: '已开会话未签到' },
                      { value: 'archived', label: '进行中超 7 天未归档' },
                      { value: 'reported', label: '已归档未产出报告' },
                    ]}
                  />
                  <Select
                    style={{ width: 130 }}
                    value={days}
                    onChange={(v) => setDays(Number(v))}
                    options={[
                      { value: 0, label: '全部滞留' },
                      { value: 3, label: '滞留 ≥ 3 天' },
                      { value: 7, label: '滞留 ≥ 7 天' },
                      { value: 30, label: '滞留 ≥ 30 天' },
                    ]}
                  />
                  <Button size="small" onClick={todos.reload}>刷新</Button>
                  <Tag color="orange">共 {todos.data?.total ?? 0} 条</Tag>
                </Space>
              }
            >
              {todos.error ? (
                <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={`待办队列加载失败：${todos.error}`} />
              ) : (
                <Table<FunnelTodo>
                  size="small"
                  rowKey={(r) => `${r.stage_key}-${r.record_id}`}
                  loading={todos.loading}
                  dataSource={todos.data?.items ?? []}
                  pagination={{ pageSize: 8, showSizeChanger: false }}
                  locale={{ emptyText: '当前没有卡住的记录' }}
                  columns={[
                    {
                      title: '卡点', dataIndex: 'stage_label', key: 'stage', width: 170,
                      render: (v: string) => <Tag color="orange">{v}</Tag>,
                    },
                    { title: '记录', dataIndex: 'title', key: 'title', width: 200 },
                    { title: '学生', dataIndex: 'student_name', key: 'student', width: 110 },
                    {
                      title: '滞留', dataIndex: 'stalled_days', key: 'days', width: 90,
                      render: (v: number) => `${v ?? 0} 天`,
                    },
                    {
                      title: '操作', key: 'op', width: 110,
                      render: (_: unknown, r: { link: string }) => (
                        <Button size="small" type="link" onClick={() => navigate(r.link)}>前往处理</Button>
                      ),
                    },
                  ]}
                />
              )}
              <div className="meta" style={{ marginTop: 8 }}>
                队列只做定位，点「前往处理」会打开对应业务页；状态在业务页改，避免管理台出现第二套口径。
              </div>
            </Card>

            <Row gutter={[16, 16]}>
              <Col xs={24} lg={12}>
                <Card size="small" title="各环节耗时（中位数，天）">
                  {durations.length === 0 ? (
                    <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="暂无耗时数据" />
                  ) : (
                    <Table
                      size="small"
                      rowKey="key"
                      pagination={false}
                      dataSource={durations}
                      columns={[
                        { title: '环节', dataIndex: 'label', key: 'label' },
                        {
                          title: '中位耗时',
                          dataIndex: 'medianDays',
                          key: 'medianDays',
                          render: (v: number | null) => (v === null ? '—' : `${v} 天`),
                        },
                      ]}
                    />
                  )}
                </Card>
              </Col>
              <Col xs={24} lg={12}>
                <Card size="small" title="月度趋势">
                  {trend.length === 0 ? (
                    <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="暂无趋势数据" />
                  ) : (
                    <Table
                      size="small"
                      rowKey="month"
                      pagination={false}
                      dataSource={trend}
                      columns={[
                        { title: '月份', dataIndex: 'month', key: 'month' },
                        {
                          title: '提交',
                          dataIndex: 'submitted',
                          key: 'submitted',
                          render: (v: number) => asText(v),
                        },
                        {
                          title: '通过',
                          dataIndex: 'approved',
                          key: 'approved',
                          render: (v: number) => asText(v),
                        },
                        {
                          title: '归档',
                          dataIndex: 'archived',
                          key: 'archived',
                          render: (v: number) => asText(v),
                        },
                      ]}
                    />
                  )}
                </Card>
              </Col>
            </Row>

            <div className="meta">
              口径：提交=未删除预约；通过=已批准；会话=成长工作台自动开卡；签到=现场扫码；归档=会话已结束并写入课题档案；报告=成长报告里出现该学生内容。
              全部为存量口径，数据实时统计。
            </div>
          </>
        )}
      </div>
    </Panel>
  );
}

export default FunnelPanel;
