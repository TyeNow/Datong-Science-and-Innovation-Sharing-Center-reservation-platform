import { Button, Input, Popconfirm, Space, Table, Tag } from 'antd';
import { useState } from 'react';
import { suiteApi, type SuiteRow } from '../../../services/suite';
import { exportGrowthExcel } from '../../../services/resources';
import { LoadBox, Panel, StatCard, asList, asText, fmtDay, notifyErr, notifyOk, useLoader } from './HubCommon';

/**
 * 灵感 7 · 数据治理
 *
 * 管理员视角：删除动作本来都留痕了，但没人看得见。这里把审计做成时间线，
 * 并提供学年归档与一键导出成长档案。
 */

export function GovernancePanel() {
  const audit = useLoader(() => suiteApi.auditTimeline({ limit: 100 }), []);
  const exports = useLoader(() => suiteApi.listExports({ limit: 50 }), []);
  const [year, setYear] = useState('');
  const [studentId, setStudentId] = useState('');
  const [busy, setBusy] = useState(false);

  const deletions = asList<SuiteRow>(audit.data?.deletions);
  const logs = asList<SuiteRow>(audit.data?.logs);
  const archives = asList<SuiteRow>(audit.data?.archives);
  const exportItems = asList<SuiteRow>(exports.data?.items);

  async function archive() {
    if (!year) {
      notifyErr('请指定学年');
      return;
    }
    setBusy(true);
    try {
      await suiteApi.archiveYear({ school_year: year });
      notifyOk('该学年已归档冻结');
      audit.reload();
    } catch (e) {
      notifyErr(e instanceof Error ? e.message : '归档失败');
    } finally {
      setBusy(false);
    }
  }

  async function restore() {
    if (!year) {
      notifyErr('请指定学年');
      return;
    }
    setBusy(true);
    try {
      await suiteApi.restoreYear({ school_year: year });
      notifyOk('该学年已解冻');
      audit.reload();
    } catch (e) {
      notifyErr(e instanceof Error ? e.message : '解冻失败');
    } finally {
      setBusy(false);
    }
  }

  async function doExportExcel() {
    if (!studentId) {
      notifyErr('请填写学生编号 UUID');
      return;
    }
    setBusy(true);
    try {
      await exportGrowthExcel(studentId, year || undefined);
      notifyOk('成长档案 Excel 已导出');
      exports.reload();
    } catch (e) {
      notifyErr(e instanceof Error ? e.message : '导出失败');
    } finally {
      setBusy(false);
    }
  }

  async function doExport() {
    if (!studentId) {
      notifyErr('请填写学生编号 UUID');
      return;
    }
    setBusy(true);
    try {
      const out = await suiteApi.growthExport({ student_id: studentId });
      const blob = new Blob([JSON.stringify(out, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `成长档案_${asText((out.student as SuiteRow)?.name)}_${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      notifyOk('成长档案已导出');
      exports.reload();
    } catch (e) {
      notifyErr(e instanceof Error ? e.message : '导出失败');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="v2hub-stack">
      <div className="v2hub-stats v2hub-stats--4">
        <StatCard label="删除留痕" value={deletions.length} hint="可追溯到人" tone="blue" />
        <StatCard label="关键操作" value={logs.length} hint="审核与变更" tone="purple" />
        <StatCard label="归档学年" value={archives.length} hint="冻结为只读" tone="gold" />
        <StatCard label="导出记录" value={exportItems.length} hint="谁导出了谁" tone="green" />
      </div>

      <Panel
        title="审计时间线"
        extra={
          <Space wrap>
            <Input
              style={{ width: 160 }}
              placeholder="学年，如 2026-2027"
              value={year}
              onChange={(e) => setYear(e.target.value.trim())}
            />
            <Button size="small" type="primary" loading={busy} onClick={() => void archive()}>归档冻结</Button>
            <Popconfirm
              title="解冻该学年？"
              description="解冻后该学年的数据可以继续写入。"
              okText="解冻"
              onConfirm={() => void restore()}
            >
              <Button size="small" loading={busy}>解冻</Button>
            </Popconfirm>
            <Button size="small" onClick={audit.reload}>刷新</Button>
          </Space>
        }
      >
        <div className="suite-note">
          所有删除都留痕：谁、什么时候、删了什么、软删还是硬删。学年归档会把一整个学年的成长数据冻结为只读。
        </div>
        <LoadBox loading={audit.loading} error={audit.error} onRetry={audit.reload}>
          <div className="suite-audit">
            <div className="suite-audit-col">
              <h4>删除留痕</h4>
              {deletions.length === 0 ? <div className="meta">暂无删除记录</div> : (
                <Table
                  size="small"
                  rowKey="id"
                  pagination={{ pageSize: 6, showSizeChanger: false }}
                  dataSource={deletions}
                  columns={[
                    { title: '模块', dataIndex: 'module', width: 110 },
                    { title: '对象', dataIndex: 'title', render: (v: string) => asText(v) || '—' },
                    {
                      title: '方式', dataIndex: 'mode', width: 80,
                      render: (v: string) => (asText(v) === 'hard' ? <Tag color="red">硬删</Tag> : <Tag color="gold">软删</Tag>),
                    },
                    { title: '操作人', dataIndex: 'actor_name', width: 100, render: (v: string) => asText(v) || '—' },
                    { title: '时间', dataIndex: 'created_at', width: 145, render: (v: string) => fmtDay(v) },
                  ]}
                />
              )}
            </div>
            <div className="suite-audit-col">
              <h4>关键业务操作</h4>
              {logs.length === 0 ? <div className="meta">暂无操作记录</div> : (
                <Table
                  size="small"
                  rowKey="id"
                  pagination={{ pageSize: 6, showSizeChanger: false }}
                  dataSource={logs}
                  columns={[
                    { title: '动作', dataIndex: 'action', width: 130 },
                    { title: '对象类型', dataIndex: 'entity_type', width: 120, render: (v: string) => asText(v) || '—' },
                    { title: '操作人', dataIndex: 'actor_name', width: 100, render: (v: string) => asText(v) || '—' },
                    { title: '时间', dataIndex: 'created_at', width: 145, render: (v: string) => fmtDay(v) },
                  ]}
                />
              )}
            </div>
          </div>
        </LoadBox>
      </Panel>

      <Panel
        title="一键导出成长档案"
        extra={
          <Space wrap>
            <Input
              style={{ width: 300 }}
              placeholder="学生编号 UUID"
              value={studentId}
              onChange={(e) => setStudentId(e.target.value.trim())}
            />
            <Button size="small" type="primary" loading={busy} onClick={() => void doExport()}>导出 JSON</Button>
            <Button size="small" loading={busy} onClick={() => void doExportExcel()}>导出 Excel</Button>
            <Button size="small" onClick={exports.reload}>刷新</Button>
          </Space>
        }
      >
        <div className="suite-note">
          综合素质评价填报用。导出内容包含课题、实验记录、量表、会话、共建贡献与教师评价，
          <strong>不含</strong>其他学生数据。每次导出都会留痕。
        </div>
        <LoadBox loading={exports.loading} error={exports.error} empty={exportItems.length === 0} emptyText="还没有导出记录">
          <Table
            size="small"
            rowKey="id"
            pagination={{ pageSize: 6, showSizeChanger: false }}
            dataSource={exportItems}
            columns={[
              { title: '学生', dataIndex: 'student_name', width: 110, render: (v: string) => asText(v) || '—' },
              { title: '学年', dataIndex: 'school_year', width: 120 },
              { title: '格式', dataIndex: 'format', width: 80 },
              { title: '操作人', dataIndex: 'operator_name', width: 110, render: (v: string) => asText(v) || '—' },
              { title: '时间', dataIndex: 'created_at', width: 150, render: (v: string) => fmtDay(v) },
            ]}
          />
        </LoadBox>
      </Panel>

      <Panel title="学年归档" extra={<span className="meta">冻结后该学年只读</span>}>
        <LoadBox loading={audit.loading} error={audit.error} empty={archives.length === 0} emptyText="还没有归档记录">
          <Table
            size="small"
            rowKey="school_year"
            pagination={false}
            dataSource={archives}
            columns={[
              { title: '学年', dataIndex: 'school_year', width: 130 },
              {
                title: '状态', dataIndex: 'status', width: 100,
                render: (v: string) => (asText(v) === 'archived' ? <Tag color="blue">已冻结</Tag> : <Tag color="green">可写入</Tag>),
              },
              { title: '课题', dataIndex: 'stats', width: 90, render: (v: unknown) => asText((v as SuiteRow)?.projects) },
              { title: '档案', dataIndex: 'stats', width: 90, render: (v: unknown) => asText((v as SuiteRow)?.records) },
              { title: '量表', dataIndex: 'stats', width: 90, render: (v: unknown) => asText((v as SuiteRow)?.scales) },
              { title: '冻结时间', dataIndex: 'frozen_at', width: 150, render: (v: string) => (asText(v) ? fmtDay(v) : '—') },
              { title: '备注', dataIndex: 'note', render: (v: string) => asText(v) || '—' },
            ]}
          />
        </LoadBox>
      </Panel>
    </div>
  );
}
