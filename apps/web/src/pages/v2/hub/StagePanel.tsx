import { Button, Input, Popconfirm, Space, Table, Tag } from 'antd';
import { useState } from 'react';
import { suiteApi, type SuiteRow } from '../../../services/suite';
import { LoadBox, Panel, asList, asText, notifyErr, notifyOk, useLoader } from './HubCommon';

/**
 * 灵感 4 · 课题流程化
 *
 * 选题 → 开题 → 中期 → 结题。每个节点有交付要求与审核状态。
 * 让班级共建里的「课题库」能一键立项，形成"想法 → 立项 → 过程 → 成果"的漏斗。
 */

const STAGE_STATUS: Record<string, { label: string; color: string }> = {
  todo: { label: '待开始', color: 'default' },
  doing: { label: '进行中', color: 'blue' },
  submitted: { label: '待审核', color: 'gold' },
  passed: { label: '已通过', color: 'green' },
  rejected: { label: '已驳回', color: 'red' },
};

export function StagePanel(props: { projectId?: string }) {
  const [projectId, setProjectId] = useState(props.projectId ?? '');
  const stages = useLoader(
    () => (projectId ? suiteApi.stages(projectId) : Promise.resolve(null)),
    [projectId],
  );
  const templates = useLoader(() => suiteApi.stageTemplates(), []);
  const items = asList<SuiteRow>(stages.data?.items);

  async function init() {
    if (!projectId) {
      notifyErr('请先填写课题编号');
      return;
    }
    try {
      const out = await suiteApi.initStages(projectId);
      notifyOk(`已铺 ${out.count} 个流程节点`);
      stages.reload();
    } catch (e) {
      notifyErr(e instanceof Error ? e.message : '初始化失败');
    }
  }

  async function review(id: string, status: string) {
    try {
      await suiteApi.reviewStage(id, { status });
      notifyOk('节点状态已更新');
      stages.reload();
    } catch (e) {
      notifyErr(e instanceof Error ? e.message : '更新失败');
    }
  }

  return (
    <div className="v2hub-stack">
      <Panel
        title="课题流程"
        extra={
          <Space wrap>
            <Input
              style={{ width: 260 }}
              placeholder="课题编号 UUID"
              value={projectId}
              onChange={(e) => setProjectId(e.target.value.trim())}
            />
            <Button size="small" type="primary" onClick={() => void init()}>按模板铺节点</Button>
            <Button size="small" onClick={stages.reload}>刷新</Button>
          </Space>
        }
      >
        <div className="suite-note">
          课题流程把「想做什么」变成「做到哪一步」：每个节点写清楚要交什么、谁来审。
          模板共 {asList<SuiteRow>(templates.data?.items).length} 个。
        </div>
        {!projectId ? (
          <div className="meta" style={{ marginTop: 8 }}>在上方填入课题编号（UUID）即可查看该课题的流程节点。</div>
        ) : (
          <LoadBox
            loading={stages.loading}
            error={stages.error}
            empty={items.length === 0}
            emptyText="该课题还没有流程节点，点「按模板铺节点」自动生成。"
            onRetry={stages.reload}
          >
            <div className="suite-stage-list">
              {items.map((s) => {
                const meta = STAGE_STATUS[asText(s.status)] ?? { label: asText(s.status), color: 'default' };
                return (
                  <div className="suite-stage" key={asText(s.id)}>
                    <div className="suite-stage-no">{asText(s.stage_no)}</div>
                    <div className="suite-stage-main">
                      <div className="suite-stage-head">
                        <strong>{asText(s.title)}</strong>
                        <Tag color={meta.color}>{meta.label}</Tag>
                        {asText(s.due_date) ? <span className="meta">截止 {asText(s.due_date).slice(0, 10)}</span> : null}
                      </div>
                      {asText(s.requirement) ? <p className="suite-stage-req">{asText(s.requirement)}</p> : null}
                      {asText(s.review_note) ? (
                        <p className="meta">审核意见：{asText(s.review_note)} · {asText(s.reviewer_name) || '—'}</p>
                      ) : null}
                      <Space size={4} wrap style={{ marginTop: 8 }}>
                        <Button size="small" onClick={() => void review(asText(s.id), 'doing')}>标记进行中</Button>
                        <Button size="small" type="link" onClick={() => void review(asText(s.id), 'submitted')}>提交</Button>
                        <Button size="small" type="link" onClick={() => void review(asText(s.id), 'passed')}>通过</Button>
                        <Popconfirm
                          title="驳回该节点？"
                          description="驳回后学生需要重新提交。"
                          okText="驳回"
                          okButtonProps={{ danger: true }}
                          onConfirm={() => void review(asText(s.id), 'rejected')}
                        >
                          <Button size="small" type="link" danger>驳回</Button>
                        </Popconfirm>
                      </Space>
                    </div>
                  </div>
                );
              })}
            </div>
          </LoadBox>
        )}
      </Panel>

      <Panel title="阶段模板" extra={<span className="meta">新建课题时的默认节点</span>}>
        <LoadBox loading={templates.loading} error={templates.error} empty={asList<SuiteRow>(templates.data?.items).length === 0} emptyText="还没有阶段模板">
          <Table
            size="small"
            rowKey="id"
            pagination={false}
            dataSource={asList<SuiteRow>(templates.data?.items)}
            columns={[
              { title: '顺序', dataIndex: 'sort_no', width: 70 },
              { title: '模板', dataIndex: 'name', width: 140 },
              { title: '节点', dataIndex: 'title', width: 160 },
              { title: '交付要求', dataIndex: 'requirement', render: (v: string) => asText(v) || '—' },
            ]}
          />
        </LoadBox>
      </Panel>
    </div>
  );
}
