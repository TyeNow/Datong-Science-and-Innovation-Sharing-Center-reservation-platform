import { useMemo, useState } from 'react';
import { Alert, Col, Empty, Progress, Row, Select, Space, Table, Tooltip } from 'antd';
import { TeamOutlined } from '@ant-design/icons';
import {
  classPortraitApi,
  type ClassPortrait,
  type ClassSummary,
} from '../../../services/suite';
import { LoadBox, Panel, StatCard, useLoader } from './HubCommon';

/**
 * V2.4 · 班级维度成长画像
 *
 * 班主任 / 年级组长视角。成长报告只服务单个学生，
 * 这里补上「这个班整体长成什么样」这一层。
 *
 * 刻意不做的事：不排榜、不给名次、不公布总分。
 * 同班之间只呈现各自的曲线形状与分布，管理者看到的是分布而不是排名。
 */

const DIM_LABELS: Record<string, string> = {
  D1: '问题提出与假设',
  D2: '证据与推理',
  D3: '方案与变量控制',
  D4: '合作与表达',
  D5: '迭代与改进',
  D6: '规范与安全',
};

/** 成长曲线（折线图，纯 SVG）。 */
function CurveChart(props: { portrait: ClassPortrait }) {
  const { curve, class_curve: classCurve } = props.portrait;
  const months = classCurve.map((m) => m.month);
  if (months.length === 0) {
    return <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="本学期还没有实验记录，无法绘制成长曲线" />;
  }
  const w = 620;
  const h = 220;
  const padL = 38;
  const padB = 26;
  const maxV = Math.max(
    1,
    ...classCurve.map((m) => m.total),
    ...curve.flatMap((c) => c.points.map((p) => p.total)),
  );
  const x = (i: number) => padL + (i * (w - padL - 12)) / Math.max(1, months.length - 1);
  const y = (v: number) => h - padB - (v / maxV) * (h - padB - 14);
  const palette = ['#01507c', '#c9922f', '#3a8f72', '#8a5ba6', '#c25b3a', '#2b7ea8', '#8f7a2f', '#5b6b7a'];

  return (
    <div style={{ overflowX: 'auto' }}>
      <svg viewBox={`0 0 ${w} ${h}`} width="100%" height={h} role="img" aria-label="班级成长曲线">
        {[0, 0.25, 0.5, 0.75, 1].map((r) => (
          <g key={r}>
            <line x1={padL} y1={y(maxV * r)} x2={w - 12} y2={y(maxV * r)} stroke="#e4ecf3" strokeWidth="1" />
            <text x={padL - 6} y={y(maxV * r) + 4} fontSize="10" fill="#8ea4b5" textAnchor="end">
              {Math.round(maxV * r)}
            </text>
          </g>
        ))}
        <polyline
          points={classCurve.map((m, i) => `${x(i)},${y(m.total)}`).join(' ')}
          fill="none"
          stroke="#b7c6d4"
          strokeWidth="3"
          strokeLinejoin="round"
          strokeDasharray="6 4"
        />
        {curve.slice(0, 8).map((c, ci) => {
          const color = palette[ci % palette.length];
          const pts = c.points.map((p) => {
            const idx = months.indexOf(p.month);
            return `${x(idx)},${y(p.total)}`;
          });
          return (
            <g key={c.student_id}>
              <polyline points={pts.join(' ')} fill="none" stroke={color} strokeWidth="1.6" strokeLinejoin="round" />
              {c.points.map((p) => (
                <circle key={p.month} cx={x(months.indexOf(p.month))} cy={y(p.total)} r="2.6" fill={color} />
              ))}
            </g>
          );
        })}
        {months.map((m, i) => (
          <text key={m} x={x(i)} y={h - 8} fontSize="10" fill="#8ea4b5" textAnchor="middle">
            {m.slice(5)}
          </text>
        ))}
      </svg>
      <div style={{ fontSize: 12, color: '#5b6b7a', marginTop: 6 }}>
        灰色虚线为班级累计曲线；彩色实线为同学各自的累计曲线（最多显示 8 人，悬停表格可见全部）。
      </div>
    </div>
  );
}

/** 小组进度雷达（五维）。 */
function GroupRadar(props: { values: Record<string, number>; color?: string }) {
  const keys = ['members', 'stage_progress', 'records', 'iteration', 'equipment'];
  const labels = ['成员数', '阶段进度', '实验记录', '迭代轮次', '器材多样'];
  const cx = 110;
  const cy = 96;
  const r = 72;
  const n = keys.length;
  const pt = (i: number, ratio: number) => {
    const a = -Math.PI / 2 + (i * 2 * Math.PI) / n;
    return [cx + Math.cos(a) * r * ratio, cy + Math.sin(a) * r * ratio] as const;
  };
  const shape = keys.map((k, i) => pt(i, Math.max(0.04, (props.values[k] ?? 0) / 100)).join(',')).join(' ');
  return (
    <svg viewBox="0 0 220 200" width="100%" height={200} role="img" aria-label="小组进度雷达">
      {[0.25, 0.5, 0.75, 1].map((ratio) => (
        <polygon
          key={ratio}
          points={keys.map((_, i) => pt(i, ratio).join(',')).join(' ')}
          fill="none"
          stroke="#e4ecf3"
          strokeWidth="1"
        />
      ))}
      {keys.map((_, i) => {
        const [px, py] = pt(i, 1);
        return <line key={i} x1={cx} y1={cy} x2={px} y2={py} stroke="#eef3f7" strokeWidth="1" />;
      })}
      <polygon points={shape} fill="rgba(1,80,124,.14)" stroke={props.color ?? '#01507c'} strokeWidth="2" strokeLinejoin="round" />
      {keys.map((k, i) => {
        const [px, py] = pt(i, 1.24);
        return (
          <text key={k} x={px} y={py} fontSize="10" fill="#4a5b6b" textAnchor="middle" dominantBaseline="middle">
            {labels[i]}
          </text>
        );
      })}
    </svg>
  );
}

/**
 * @param mode 'student' 时是学生视角：
 *   - 班级固定为自己班，不给下拉（后端也只给这一班）；
 *   - 隐藏「学生逐人明细」——学生不该看到同学的逐人数据；
 *   - 保留班级聚合与曲线，那是「我们班整体长成什么样」。
 */
export function ClassPortraitPanel(props: { mode?: 'staff' | 'student' } = {}) {
  const isStudent = props.mode === 'student';
  const [className, setClassName] = useState<string>('');

  const classes = useLoader<{ school_year: string; items: ClassSummary[] }>(
    () => classPortraitApi.classes(),
    [],
  );
  const current = className || classes.data?.items[0]?.class_name || '';
  const portrait = useLoader<ClassPortrait>(
    () => (current ? classPortraitApi.detail({ class_name: current }) : Promise.reject(new Error('请先选择班级'))),
    [current],
  );

  const studentColumns = useMemo(
    () => [
      { title: '学生', dataIndex: 'name', key: 'name' },
      { title: '实验会话', dataIndex: 'sessions', key: 'sessions' },
      { title: '实验记录', dataIndex: 'records', key: 'records' },
      { title: '迭代轮次', dataIndex: 'max_iteration', key: 'max_iteration' },
      { title: '失败复盘', dataIndex: 'failures', key: 'failures' },
      { title: '器材种类', dataIndex: 'equipment_kinds', key: 'equipment_kinds' },
      { title: '课题', dataIndex: 'projects', key: 'projects' },
      { title: '报告章节', dataIndex: 'reports', key: 'reports' },
    ],
    [],
  );

  const groupColumns = useMemo(
    () => [
      { title: '课题', dataIndex: 'title', key: 'title' },
      { title: '成员', dataIndex: 'members', key: 'members' },
      {
        title: '阶段进度',
        key: 'stage',
        render: (_: unknown, r: ClassPortrait['groups'][number]) =>
          r.stages > 0 ? `${r.stages_done}/${r.stages}` : '未建阶段',
      },
      { title: '实验记录', dataIndex: 'records', key: 'records' },
      { title: '迭代轮次', dataIndex: 'max_iteration', key: 'max_iteration' },
      { title: '器材种类', dataIndex: 'equipment_kinds', key: 'equipment_kinds' },
      {
        title: '进度雷达',
        key: 'radar',
        width: 240,
        render: (_: unknown, r: ClassPortrait['groups'][number]) => (
          <div style={{ maxWidth: 220 }}>
            <GroupRadar values={r.radar} />
          </div>
        ),
      },
    ],
    [],
  );

  const agg = portrait.data?.aggregate;
  const pdata = portrait.data;

  return (
    <div className="v2hub-classportrait">
      <Panel
        title="班级成长画像"
        extra={
          isStudent ? null : (
            <Space>
              <Select
                style={{ minWidth: 180 }}
                placeholder="选择班级"
                value={current || undefined}
                loading={classes.loading}
                onChange={(v) => setClassName(v)}
                options={(classes.data?.items ?? []).map((c) => ({
                  value: c.class_name,
                  label: `${c.class_name}（${c.students} 人）`,
                }))}
              />
            </Space>
          )
        }
      >
        <LoadBox loading={classes.loading} error={classes.error} onRetry={classes.reload}>
          {classes.data && classes.data.items.length === 0 ? (
            <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="还没有班级数据，先在注册审核里补齐学生班级" />
          ) : null}
        </LoadBox>
      </Panel>

      {pdata ? (
        <>
          <Row gutter={[12, 12]} style={{ marginTop: 12 }}>
            <Col xs={12} md={6}>
              <StatCard label="班级人数" value={agg?.students ?? 0} hint={`活跃 ${agg?.active_students ?? 0} 人`} tone="blue" />
            </Col>
            <Col xs={12} md={6}>
              <StatCard label="人均实验记录" value={agg?.avg_records ?? 0} hint={`班级累计 ${agg?.records ?? 0} 条`} tone="green" />
            </Col>
            <Col xs={12} md={6}>
              <StatCard label="平均迭代轮次" value={agg?.avg_iteration ?? 0} hint="失败后重来的次数" tone="gold" />
            </Col>
            <Col xs={12} md={6}>
              <StatCard label="失败复盘率" value={`${agg?.failure_reflect_rate ?? 0}%`} hint="写了失败原因的比例" tone="purple" />
            </Col>
          </Row>

          <Row gutter={[12, 12]} style={{ marginTop: 12 }}>
            <Col xs={24} lg={14}>
              <Panel title="同班成长曲线对比">
                <CurveChart portrait={pdata} />
              </Panel>
            </Col>
            <Col xs={24} lg={10}>
              <Panel title="班级实验素养画像">
                <div className="v2hub-buckets">
                  {pdata.buckets.map((b) => (
                    <div key={b.label} className="v2hub-bucket">
                      <div className="v2hub-bucket-label">{b.label}</div>
                      <Progress
                        percent={
                          pdata.aggregate.students > 0
                            ? Math.round((b.count / pdata.aggregate.students) * 100)
                            : 0
                        }
                        format={() => `${b.count} 人`}
                        size="small"
                      />
                    </div>
                  ))}
                </div>
                <div style={{ marginTop: 12 }}>
                  <div style={{ fontSize: 12, color: '#5b6b7a', marginBottom: 6 }}>六维评价等级均值（来自教师评价，不给总分）</div>
                  <Row gutter={[8, 8]}>
                    {pdata.dimensions.map((d) => (
                      <Col xs={12} key={d.key}>
                        <Tooltip title={`样本 ${d.samples} 条评价`}>
                          <div className="v2hub-dim">
                            <span>{DIM_LABELS[d.key] ?? d.key}</span>
                            <b>{d.samples > 0 ? d.avg_level.toFixed(2) : '—'}</b>
                          </div>
                        </Tooltip>
                      </Col>
                    ))}
                  </Row>
                </div>
              </Panel>
            </Col>
          </Row>

          <Panel title="课题内小组进度" style={{ marginTop: 12 }}>
            {pdata.groups.length === 0 ? (
              <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="本班还没有课题记录" />
            ) : (
              <Table
                rowKey="project_id"
                size="small"
                columns={groupColumns}
                dataSource={pdata.groups}
                pagination={false}
                scroll={{ x: 900 }}
              />
            )}
          </Panel>

          {isStudent ? null : (
          <Panel title="学生逐人明细" style={{ marginTop: 12 }}>
            {pdata.students.length === 0 ? (
              <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="本班还没有学生数据" />
            ) : (
              <Table
                rowKey="student_id"
                size="small"
                columns={studentColumns}
                dataSource={pdata.students}
                pagination={{ pageSize: 10, showSizeChanger: false }}
                scroll={{ x: 800 }}
              />
            )}
          </Panel>
          )}

          <Alert
            style={{ marginTop: 12 }}
            type="info"
            showIcon
            icon={<TeamOutlined />}
            message="画像只呈现分布与形状，不排榜、不公布总分与名次"
            description="学生账号只能看到自己那一行与自己班级的聚合值，看不到同班同学的明细。"
          />
        </>
      ) : null}
    </div>
  );
}
