import { Button, Select, Space, Table, Tag } from 'antd';
import { useState } from 'react';
import { useStudentOptions } from '../../../hooks/useStudentOptions';
import { suiteApi, type SuiteRow } from '../../../services/suite';
import { getUser } from '../../../stores/session';
import { LoadBox, Panel, StatCard, asList, asText, fmtDay, notifyErr, notifyOk, useLoader } from './HubCommon';

/**
 * 灵感 2 · 成长档案时间线
 *
 * 把散在课题、随手记、共建、量表、评价、会话里的成长痕迹聚成一条时间轴。
 * 口径：只跟自己比。不给总分、不排名、不做跨学生比较。
 */

const KIND_META: Record<string, { label: string; color: string }> = {
  session: { label: '实验会话', color: 'cyan' },
  record: { label: '实验档案', color: 'blue' },
  scale: { label: '量表', color: 'purple' },
  cobuild: { label: '共建贡献', color: 'green' },
  assessment: { label: '教师评价', color: 'gold' },
};

export function TimelinePanel() {
  const role = getUser()?.role ?? 'student';
  const isStudent = role === 'student';
  const [studentId, setStudentId] = useState('');
  const { options: studentOptions, loading: studentsLoading, search: searchStudents, ensureLoaded: ensureStudents } =
    useStudentOptions(!isStudent);
  // 教师 / 管理员必须先选学生：后端对非学生角色强制要求 student_id，
  // 空调用会返回 40001「请先选择学生」。未选时不要打接口，改成友好引导，
  // 与「成长报告」面板保持一致，避免一进面板就是红色报错 + 无意义的重试按钮。
  const needPick = !isStudent && !studentId;

  const data = useLoader(
    () => (needPick
      ? Promise.resolve({ student_id: '', school_year: '', items: [], snapshots: [] })
      : suiteApi.timeline(studentId ? { student_id: studentId } : {})),
    [studentId, needPick],
  );

  const items = asList<SuiteRow>(data.data?.items);
  const snapshots = asList<SuiteRow>(data.data?.snapshots);

  async function snapshot() {
    if (needPick) return;
    try {
      await suiteApi.createSnapshot({ student_id: studentId || undefined });
      notifyOk('学期快照已生成');
      data.reload();
    } catch (e) {
      notifyErr(e instanceof Error ? e.message : '生成失败');
    }
  }

  const counts = {
    session: items.filter((x) => asText(x.kind) === 'session').length,
    record: items.filter((x) => asText(x.kind) === 'record').length,
    scale: items.filter((x) => asText(x.kind) === 'scale').length,
    cobuild: items.filter((x) => asText(x.kind) === 'cobuild').length,
    assessment: items.filter((x) => asText(x.kind) === 'assessment').length,
  };

  return (
    <div className="v2hub-stack">
      <div className="v2hub-stats v2hub-stats--4">
        <StatCard label="成长痕迹" value={items.length} hint="本学年累计" tone="blue" />
        <StatCard label="实验会话" value={counts.session} hint="到场并归档" tone="cyan" />
        <StatCard label="实验档案" value={counts.record} hint="含失败记录" tone="green" />
        <StatCard label="共建贡献" value={counts.cobuild} hint="留给下一届的知识" tone="purple" />
      </div>

      <Panel
        title="成长时间线"
        extra={
          <Space wrap>
            {!isStudent ? (
              <Select
                showSearch
                allowClear
                placeholder="选择学生（可搜索姓名 / 学号）"
                style={{ width: 260 }}
                value={studentId || undefined}
                options={studentOptions}
                loading={studentsLoading}
                onFocus={ensureStudents}
                onSearch={searchStudents}
                // 服务端搜索，学生是接口返回的，本地再过滤一遍会筛没了
                filterOption={false}
                onChange={(v) => setStudentId(v ?? '')}
              />
            ) : null}
            <Button size="small" disabled={needPick} onClick={() => void snapshot()}>生成学期快照</Button>
            <Button size="small" disabled={needPick} onClick={data.reload}>刷新</Button>
          </Space>
        }
      >
        <div className="suite-note">
          这条时间线只呈现<strong>该生自己的</strong>成长痕迹，不给总分、不排名、不与他人比较。
        </div>
        <LoadBox
          loading={data.loading}
          error={data.error}
          empty={items.length === 0}
          emptyText={needPick
            ? '请先在上方选择学生，即可查看该生的成长时间线。'
            : '还没有成长痕迹。做一次实验、写一条随手记、发一条共建，这里就会亮起来。'}
          onRetry={data.reload}
        >
          <Table
            size="small"
            rowKey={(r) => `${asText(r.kind)}-${asText(r.ref_id)}`}
            pagination={{ pageSize: 12, showSizeChanger: false }}
            dataSource={items}
            columns={[
              { title: '时间', dataIndex: 'happened_at', width: 150, render: (v: string) => fmtDay(v).slice(0, 10) },
              {
                title: '类型', dataIndex: 'kind', width: 110,
                render: (v: string) => {
                  const m = KIND_META[asText(v)] ?? { label: asText(v), color: 'default' };
                  return <Tag color={m.color}>{m.label}</Tag>;
                },
              },
              { title: '内容', dataIndex: 'title', render: (v: string) => asText(v) || '—' },
              {
                title: '课题', dataIndex: 'project_title', width: 180,
                render: (v: string) => asText(v) || '—',
              },
              {
                title: '失败记录', dataIndex: 'has_failure', width: 90,
                render: (v: number) => (v ? <Tag color="gold">有</Tag> : <span className="meta">—</span>),
              },
            ]}
          />
        </LoadBox>
      </Panel>

      <Panel title="学期快照" extra={<span className="meta">只跟自己比：上学期 ↔ 这学期</span>}>
        <LoadBox
          loading={data.loading}
          error={data.error}
          empty={snapshots.length === 0}
          emptyText={needPick
            ? '请先选择学生，再为其生成学期快照。'
            : '还没有学期快照。点上方「生成学期快照」把当前状态定格，之后就能对比自己的变化。'}
        >
          <Table
            size="small"
            rowKey="id"
            pagination={false}
            dataSource={snapshots}
            columns={[
              { title: '学年', dataIndex: 'school_year', width: 110 },
              { title: '学期', dataIndex: 'term', width: 80, render: (v: string) => (v === '下' ? '下学期' : '上学期') },
              { title: '课题', dataIndex: 'projects', width: 80 },
              { title: '实验档案', dataIndex: 'records', width: 90 },
              { title: '量表', dataIndex: 'scales', width: 70 },
              { title: '共建贡献', dataIndex: 'contributions', width: 90 },
              { title: '失败反思', dataIndex: 'reflections', width: 90 },
              { title: '定格时间', dataIndex: 'snapshot_at', width: 150, render: (v: string) => fmtDay(v) },
            ]}
          />
        </LoadBox>
      </Panel>
    </div>
  );
}
