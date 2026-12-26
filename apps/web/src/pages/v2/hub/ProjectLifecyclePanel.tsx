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
  PlusOutlined,
  RocketOutlined,
  TeamOutlined,
} from '@ant-design/icons';
import {
  lifecycleApi,
  type AdvisorProfile,
  type AdvisorSuggestion,
  type Proposal,
  type ProposalField,
  type ProposalTemplate,
  type Team,
} from '../../../services/suite';
import { getUser } from '../../../stores/session';
import { LoadBox, Panel, StatCard, fmtDay, notifyErr, notifyOk, useLoader } from './HubCommon';

/**
 * V2.4 · 课题全周期 · 跨班组队 · 结题答辩包
 *
 * 此前「立项」是一个按钮：填个标题就建了课题。
 * 缺三样东西：申报时该想清楚什么（申报书模板）、
 * 谁来带（导师匹配）、结题时拿什么讲（答辩包）。
 *
 * 这里补上完整链路：
 *   模板 → 申报 → 评审立项 → 组队 → 导师 → 实验 → 答辩包
 *
 * 刻意不做的事：
 *  - 不替学生写申报内容，模板给的是「该想清楚什么」的提示，不是范文；
 *  - 不自动指派导师，导师必须本人同意；
 *  - 跨班不自动放行，必须教师审批 —— 跨班是教学决策，不是技术决定；
 *  - 不排榜、不给分，答辩包只汇总证据。
 */

const PROPOSAL_STATUS: Record<string, { label: string; color: string }> = {
  draft: { label: '草稿', color: 'default' },
  submitted: { label: '待评审', color: 'blue' },
  approved: { label: '已通过并立项', color: 'green' },
  rejected: { label: '已驳回', color: 'red' },
  withdrawn: { label: '已撤回', color: 'default' },
};

const TEAM_STATUS: Record<string, { label: string; color: string }> = {
  forming: { label: '组队中', color: 'default' },
  pending: { label: '待审批', color: 'blue' },
  approved: { label: '已批准', color: 'green' },
  rejected: { label: '已驳回', color: 'red' },
  dissolved: { label: '已解散', color: 'default' },
};

const SUBJECTS = ['化学', '物理', '生物', '数学', '信息技术', '地理', '语文', '综合'];

export function ProjectLifecyclePanel() {
  const role = getUser()?.role ?? 'student';
  const isStudent = role === 'student';
  const isStaff = role === 'admin' || role === 'teacher';

  const [statusFilter, setStatusFilter] = useState<string>('');
  const [templateId, setTemplateId] = useState<string>('');
  const [title, setTitle] = useState<string>('');
  const [subject, setSubject] = useState<string>('');
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [creating, setCreating] = useState(false);
  const [busy, setBusy] = useState(false);
  const [advisorFor, setAdvisorFor] = useState<Proposal | null>(null);
  const [suggestions, setSuggestions] = useState<AdvisorSuggestion[]>([]);
  const [teamDetail, setTeamDetail] = useState<Team | null>(null);
  const [defenseId, setDefenseId] = useState<string>('');

  const templates = useLoader(() => lifecycleApi.templates(), []);
  const proposals = useLoader(
    () => lifecycleApi.proposals(statusFilter ? { status: statusFilter } : {}),
    [statusFilter],
  );
  const teams = useLoader(() => lifecycleApi.teams(), []);
  const advisors = useLoader(() => lifecycleApi.advisors(), []);
  const defenses = useLoader(() => lifecycleApi.defenses(), []);
  const defense = useLoader(
    () => (defenseId ? lifecycleApi.defense(defenseId) : Promise.reject(new Error('未选择答辩包'))),
    [defenseId],
  );

  const template = useMemo<ProposalTemplate | null>(
    () => (templates.data?.items ?? []).find((t) => t.id === templateId) ?? null,
    [templates.data, templateId],
  );

  const proposalItems = useMemo(() => proposals.data?.items ?? [], [proposals.data]);
  const teamItems = useMemo(() => teams.data?.items ?? [], [teams.data]);
  const defenseItems = useMemo(() => defenses.data?.items ?? [], [defenses.data]);

  const stats = useMemo(() => {
    const submitted = proposalItems.filter((p) => p.status === 'submitted').length;
    const approved = proposalItems.filter((p) => p.status === 'approved').length;
    const pendingTeams = teamItems.filter((t) => t.status === 'forming' || t.status === 'pending').length;
    const crossClass = teamItems.filter((t) => t.cross_class).length;
    return { submitted, approved, pendingTeams, crossClass };
  }, [proposalItems, teamItems]);

  function pickTemplate(id: string) {
    setTemplateId(id);
    const t = (templates.data?.items ?? []).find((x) => x.id === id) ?? null;
    if (t && !subject) setSubject(t.subject);
    setAnswers({});
  }

  async function submitProposal() {
    if (!title.trim()) {
      notifyErr('请先填写课题名称');
      return;
    }
    setBusy(true);
    try {
      const out = await lifecycleApi.createProposal({
        title: title.trim(),
        subject: subject || undefined,
        template_id: templateId || undefined,
        answers,
      });
      const created = out.id;
      if (created) await lifecycleApi.submitProposal(created);
      notifyOk('申报书已提交，等待教师评审');
      setCreating(false);
      setTitle('');
      setAnswers({});
      proposals.reload();
    } catch (e) {
      notifyErr(e instanceof Error ? e.message : '提交失败');
    } finally {
      setBusy(false);
    }
  }

  async function doReview(p: Proposal, status: 'approved' | 'rejected') {
    try {
      const out = await lifecycleApi.reviewProposal(p.id, { status });
      notifyOk(status === 'approved' ? '已通过，课题已立项' : '已驳回');
      proposals.reload();
      if (out.project_id) teams.reload();
    } catch (e) {
      notifyErr(e instanceof Error ? e.message : '评审失败');
    }
  }

  async function openAdvisor(p: Proposal) {
    setAdvisorFor(p);
    setSuggestions([]);
    try {
      const out = await lifecycleApi.recommendAdvisors({
        subject: p.subject ?? '',
        title: p.title,
      });
      setSuggestions(out.items);
    } catch {
      setSuggestions([]);
    }
  }

  async function requestAdvisor(teacherId: string) {
    if (!advisorFor) return;
    try {
      await lifecycleApi.requestAdvisor(advisorFor.id, { teacher_id: teacherId });
      notifyOk('已提交导师申请，等导师本人确认');
      proposals.reload();
      setAdvisorFor(null);
    } catch (e) {
      notifyErr(e instanceof Error ? e.message : '申请失败');
    }
  }

  async function decideAdvisor(p: Proposal, accept: boolean) {
    try {
      await lifecycleApi.decideAdvisor(p.id, { accept });
      notifyOk(accept ? '已接受指导' : '已婉拒');
      proposals.reload();
    } catch (e) {
      notifyErr(e instanceof Error ? e.message : '操作失败');
    }
  }

  async function decideMember(team: Team, memberId: string, accept: boolean) {
    try {
      await lifecycleApi.decideMember(team.id, memberId, { accept });
      notifyOk(accept ? '已同意入队' : '已拒绝');
      teams.reload();
      setTeamDetail(null);
    } catch (e) {
      notifyErr(e instanceof Error ? e.message : '操作失败');
    }
  }

  async function reviewTeam(team: Team, approve: boolean) {
    try {
      const out = await lifecycleApi.reviewTeam(team.id, { approve });
      notifyOk(
        approve
          ? `已批准，${out.cross_class ? '跨班' : '同班'}团队成员已写入课题`
          : '已驳回',
      );
      teams.reload();
      setTeamDetail(null);
    } catch (e) {
      notifyErr(e instanceof Error ? e.message : '审批失败');
    }
  }

  async function generateDefense(projectId: string) {
    try {
      const out = await lifecycleApi.generateDefense(projectId);
      notifyOk(`已生成答辩包（第 ${out.version_no} 版）`);
      defenses.reload();
      setDefenseId(out.id);
    } catch (e) {
      notifyErr(e instanceof Error ? e.message : '生成失败');
    }
  }

  const proposalColumns = useMemo(
    () => [
      { title: '课题', dataIndex: 'title', key: 'title', width: 180 },
      {
        title: '学生',
        key: 'stu',
        width: 130,
        render: (_: unknown, p: Proposal) => (
          <span>
            {p.student_name}
            {p.student_class ? <span style={{ color: 'var(--rp-muted)' }}>（{p.student_class}）</span> : null}
          </span>
        ),
      },
      { title: '学科', dataIndex: 'subject', key: 'subject', width: 70, render: (v: string) => v || '—' },
      {
        title: '状态',
        dataIndex: 'status',
        key: 'status',
        width: 110,
        render: (v: string) => (
          <Tag color={PROPOSAL_STATUS[v]?.color ?? 'default'}>
            {PROPOSAL_STATUS[v]?.label ?? v}
          </Tag>
        ),
      },
      {
        title: '导师',
        key: 'advisor',
        width: 120,
        render: (_: unknown, p: Proposal) => (
          <span>
            {p.advisor_name ?? <span style={{ color: 'var(--rp-muted)' }}>未申请</span>}
            {p.advisor_decided_at ? (
              <Tag color="green" style={{ marginLeft: 4 }}>
                已确认
              </Tag>
            ) : p.advisor_requested_at ? (
              <Tag color="orange" style={{ marginLeft: 4 }}>
                待确认
              </Tag>
            ) : null}
          </span>
        ),
      },
      {
        title: '操作',
        key: 'op',
        width: 210,
        render: (_: unknown, p: Proposal) => (
          <Space size={2} wrap>
            {isStaff && p.status === 'submitted' ? (
              <>
                <Button size="small" type="link" onClick={() => void doReview(p, 'approved')}>
                  通过并立项
                </Button>
                <Button size="small" type="link" danger onClick={() => void doReview(p, 'rejected')}>
                  驳回
                </Button>
              </>
            ) : null}
            {isStudent && p.status === 'submitted' ? (
              <Button size="small" type="link" onClick={() => void lifecycleApi.withdrawProposal(p.id).then(() => proposals.reload())}>
                撤回
              </Button>
            ) : null}
            {p.status === 'submitted' || p.status === 'approved' ? (
              <Button size="small" type="link" onClick={() => void openAdvisor(p)}>
                {p.advisor_id ? '换导师' : '找导师'}
              </Button>
            ) : null}
            {p.advisor_id && p.advisor_decided_at && isStaff ? (
              <Button size="small" type="link" onClick={() => void decideAdvisor(p, true)}>
                确认指导
              </Button>
            ) : null}
            {p.project_id ? (
              <Button
                size="small"
                type="link"
                icon={<RocketOutlined />}
                onClick={() => void generateDefense(p.project_id as string)}
              >
                生成答辩包
              </Button>
            ) : null}
          </Space>
        ),
      },
    ],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [proposals.data, role],
  );

  const teamColumns = useMemo(
    () => [
      { title: '团队', dataIndex: 'name', key: 'name', width: 160 },
      {
        title: '队长',
        key: 'owner',
        width: 130,
        render: (_: unknown, t: Team) => (
          <span>
            {t.owner_name}
            {t.owner_class ? <span style={{ color: 'var(--rp-muted)' }}>（{t.owner_class}）</span> : null}
          </span>
        ),
      },
      { title: '人数', dataIndex: 'member_count', key: 'cnt', width: 60 },
      {
        title: '跨班',
        dataIndex: 'cross_class',
        key: 'cross',
        width: 70,
        render: (v: boolean | null) =>
          v === null ? <span style={{ color: 'var(--rp-muted)' }}>待审</span> : v ? (
            <Tag color="purple">跨班</Tag>
          ) : (
            <Tag>同班</Tag>
          ),
      },
      {
        title: '状态',
        dataIndex: 'status',
        key: 'status',
        width: 100,
        render: (v: string) => (
          <Tag color={TEAM_STATUS[v]?.color ?? 'default'}>{TEAM_STATUS[v]?.label ?? v}</Tag>
        ),
      },
      {
        title: '操作',
        key: 'op',
        width: 150,
        render: (_: unknown, t: Team) => (
          <Space size={2}>
            <Button size="small" type="link" onClick={() => setTeamDetail(t)}>
              成员
            </Button>
            {isStaff && (t.status === 'forming' || t.status === 'pending') ? (
              <Button size="small" type="link" onClick={() => void reviewTeam(t, true)}>
                批准
              </Button>
            ) : null}
          </Space>
        ),
      },
    ],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [teams.data, role],
  );

  const defenseColumns = useMemo(
    () => [
      { title: '课题', dataIndex: 'title', key: 'title', width: 200 },
      { title: '版本', dataIndex: 'version_no', key: 'v', width: 60, render: (v: number) => `第 ${v} 版` },
      {
        title: '证据条数',
        key: 'cnt',
        width: 90,
        render: (_: unknown, d: { summary?: { record_count?: number; failure_count?: number } | null }) =>
          `实验 ${d.summary?.record_count ?? 0} · 失败 ${d.summary?.failure_count ?? 0}`,
      },
      { title: '生成时间', dataIndex: 'generated_at', key: 'at', width: 110, render: (v: string) => fmtDay(v) },
      {
        title: '操作',
        key: 'op',
        width: 90,
        render: (_: unknown, d: { id: string }) => (
          <Button size="small" type="link" onClick={() => setDefenseId(d.id)}>
            查看
          </Button>
        ),
      },
    ],
    [],
  );

  return (
    <div className="v2hub-lifecycle">
      <Panel
        title="课题全周期"
        extra={
          <Space wrap>
            <Select
              style={{ minWidth: 140 }}
              placeholder="全部状态"
              value={statusFilter || undefined}
              allowClear
              onChange={(v) => setStatusFilter(v ?? '')}
              options={Object.entries(PROPOSAL_STATUS).map(([k, v]) => ({ value: k, label: v.label }))}
            />
            {isStudent ? (
              <Button size="small" type="primary" icon={<PlusOutlined />} onClick={() => setCreating(true)}>
                写申报书
              </Button>
            ) : null}
          </Space>
        }
      >
        <Row gutter={[12, 12]}>
          <Col xs={12} md={6}>
            <StatCard label="申报书" value={proposalItems.length} hint={`已通过 ${stats.approved} 份`} tone="blue" />
          </Col>
          <Col xs={12} md={6}>
            <StatCard label="待评审" value={stats.submitted} hint="教师审完后自动立项" tone="gold" />
          </Col>
          <Col xs={12} md={6}>
            <StatCard label="组队中" value={stats.pendingTeams} hint={`其中跨班 ${stats.crossClass} 个`} tone="purple" />
          </Col>
          <Col xs={12} md={6}>
            <StatCard label="答辩包" value={defenseItems.length} hint="每次生成都是新快照" tone="green" />
          </Col>
        </Row>
      </Panel>

      <Panel title="申报书" style={{ marginTop: 12 }}>
        <div className="suite-note">
          申报书是立项的第一步。模板由教师维护，<strong>每一栏都是在提示学生该想清楚什么</strong>，
          不是让学生抄范文。评审通过后系统自动建课题并铺好流程节点。
        </div>
        <LoadBox
          loading={proposals.loading}
          error={proposals.error}
          onRetry={proposals.reload}
          empty={proposalItems.length === 0}
          emptyText="还没有申报书"
        >
          <Table
            rowKey="id"
            size="small"
            columns={proposalColumns}
            dataSource={proposalItems}
            pagination={{ pageSize: 8, showSizeChanger: false }}
            scroll={{ x: 900 }}
          />
        </LoadBox>
      </Panel>

      <Panel
        title="跨班组队"
        style={{ marginTop: 12 }}
        extra={
          isStudent ? (
            <Button size="small" icon={<TeamOutlined />} onClick={() => setCreating(true)}>
              发起组队
            </Button>
          ) : null
        }
      >
        <div className="suite-note">
          一个课题常常需要几个班的学生一起做。流程是
          <strong>申请 → 队长确认 → 教师审批</strong>；
          跨班是教学决策，所以最后一道必须教师批，批完成员才写进课题。
        </div>
        <LoadBox
          loading={teams.loading}
          error={teams.error}
          onRetry={teams.reload}
          empty={teamItems.length === 0}
          emptyText="还没有组队"
        >
          <Table
            rowKey="id"
            size="small"
            columns={teamColumns}
            dataSource={teamItems}
            pagination={{ pageSize: 8, showSizeChanger: false }}
            scroll={{ x: 800 }}
          />
        </LoadBox>
      </Panel>

      <Panel title="结题答辩包" style={{ marginTop: 12 }}>
        <div className="suite-note">
          答辩时最怕「上周看到的东西这周被改了」。答辩包是
          <strong>生成那一刻的证据快照</strong>，之后数据再变也不影响已生成的版本。
          重新生成会得到新版本，旧版本仍在。
        </div>
        <LoadBox
          loading={defenses.loading}
          error={defenses.error}
          onRetry={defenses.reload}
          empty={defenseItems.length === 0}
          emptyText="还没有生成过答辩包"
        >
          <Table
            rowKey="id"
            size="small"
            columns={defenseColumns}
            dataSource={defenseItems}
            pagination={{ pageSize: 8, showSizeChanger: false }}
          />
        </LoadBox>
      </Panel>

      {/* ---------------- 写申报书 ---------------- */}
      <Modal
        title="写课题申报书"
        open={creating}
        onCancel={() => setCreating(false)}
        onOk={() => void submitProposal()}
        confirmLoading={busy}
        okText="提交申报"
        width={640}
        destroyOnClose
      >
        <Alert
          type="info"
          showIcon
          style={{ marginBottom: 12 }}
          message="先选模板，再照着每一栏写清楚"
          description="模板给的是「该想清楚什么」的提示，不是范文。写完提交，教师评审通过后自动立项。"
        />
        <Form layout="vertical">
          <Form.Item label="申报书模板">
            <Select
              placeholder="选择模板"
              value={templateId || undefined}
              onChange={pickTemplate}
              options={(templates.data?.items ?? []).map((t) => ({
                value: t.id,
                label: `${t.name}（${t.subject}）`,
              }))}
            />
          </Form.Item>
          <Form.Item label="课题名称" required>
            <Input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={160} />
          </Form.Item>
          <Form.Item label="学科">
            <Select
              value={subject || undefined}
              onChange={(v) => setSubject(v ?? '')}
              options={SUBJECTS.map((s) => ({ value: s, label: s }))}
            />
          </Form.Item>
          {(template?.fields ?? []).map((f: ProposalField) => (
            <Form.Item
              key={f.key}
              label={f.label}
              required={f.required}
              extra={f.guide}
              validateStatus={f.required && !(answers[f.key] ?? '').trim() ? undefined : undefined}
            >
              {f.type === 'textarea' ? (
                <Input.TextArea
                  rows={3}
                  placeholder={f.placeholder}
                  value={answers[f.key] ?? ''}
                  onChange={(e) => setAnswers({ ...answers, [f.key]: e.target.value })}
                />
              ) : (
                <Input
                  placeholder={f.placeholder}
                  value={answers[f.key] ?? ''}
                  onChange={(e) => setAnswers({ ...answers, [f.key]: e.target.value })}
                />
              )}
            </Form.Item>
          ))}
          {template && template.fields.length === 0 ? (
            <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="该模板还没有配置字段" />
          ) : null}
        </Form>
      </Modal>

      {/* ---------------- 找导师 ---------------- */}
      <Modal
        title="推荐导师"
        open={Boolean(advisorFor)}
        onCancel={() => setAdvisorFor(null)}
        footer={null}
        width={640}
      >
        {advisorFor ? (
          <>
            <Alert
              type="info"
              showIcon
              style={{ marginBottom: 12 }}
              message={`为「${advisorFor.title}」推荐导师`}
              description="系统只做推荐，最终要导师本人同意。名额已满的导师会排在后面。"
            />
            <Table
              rowKey="teacher_id"
              size="small"
              pagination={false}
              dataSource={suggestions}
              columns={[
                { title: '导师', dataIndex: 'teacher_name', key: 'n', width: 100 },
                {
                  title: '教研组',
                  dataIndex: 'teacher_group',
                  key: 'g',
                  width: 110,
                  render: (v: string | null) => v || '—',
                },
                {
                  title: '方向',
                  dataIndex: 'directions',
                  key: 'd',
                  render: (v: string | null, s: AdvisorSuggestion) =>
                    s.matched.length ? (
                      <Space size={2} wrap>
                        {s.matched.map((m) => (
                          <Tag key={m} color="green">
                            {m}
                          </Tag>
                        ))}
                      </Space>
                    ) : (
                      v || '—'
                    ),
                },
                {
                  title: '名额',
                  key: 'slot',
                  width: 90,
                  render: (_: unknown, s: AdvisorSuggestion) =>
                    s.has_slot ? (
                      <span>
                        {s.current_load}/{s.capacity}
                      </span>
                    ) : (
                      <Tag color="red">已满</Tag>
                    ),
                },
                {
                  title: '操作',
                  key: 'op',
                  width: 90,
                  render: (_: unknown, s: AdvisorSuggestion) => (
                    <Button
                      size="small"
                      type="link"
                      disabled={!s.has_slot}
                      onClick={() => void requestAdvisor(s.teacher_id)}
                    >
                      申请
                    </Button>
                  ),
                },
              ]}
            />
          </>
        ) : null}
      </Modal>

      {/* ---------------- 队伍成员 ---------------- */}
      <Modal
        title="队伍成员"
        open={Boolean(teamDetail)}
        onCancel={() => setTeamDetail(null)}
        footer={null}
        width={640}
      >
        {teamDetail ? (
          <>
            <Alert
              type={teamDetail.cross_class ? 'warning' : 'info'}
              showIcon
              style={{ marginBottom: 12 }}
              message={`${teamDetail.name}${teamDetail.class_names ? ` · ${teamDetail.class_names}` : ''}`}
              description={
                teamDetail.status === 'approved'
                  ? '已批准，成员已写入课题。'
                  : teamDetail.status === 'forming' || teamDetail.status === 'pending'
                    ? '等队长确认成员申请，之后需要教师审批才能写入课题。'
                    : teamDetail.review_note || '当前状态不可再加入。'
              }
            />
            <Table
              rowKey="id"
              size="small"
              pagination={false}
              dataSource={teamDetail.members}
              columns={[
                { title: '学生', dataIndex: 'student_name', key: 'n', width: 110 },
                {
                  title: '班级',
                  dataIndex: 'class_name',
                  key: 'c',
                  width: 100,
                  render: (v: string | null) => v || '—',
                },
                {
                  title: '角色',
                  dataIndex: 'role_in_team',
                  key: 'r',
                  width: 80,
                  render: (v: string) => (v === 'leader' ? '队长' : '成员'),
                },
                {
                  title: '状态',
                  dataIndex: 'status',
                  key: 's',
                  width: 90,
                  render: (v: string) =>
                    v === 'accepted' ? (
                      <Tag color="green">已加入</Tag>
                    ) : v === 'applied' ? (
                      <Tag color="orange">待确认</Tag>
                    ) : (
                      <Tag color="red">已拒绝</Tag>
                    ),
                },
                {
                  title: '操作',
                  key: 'op',
                  width: 130,
                  render: (_: unknown, m) =>
                    isStudent && teamDetail.owner_id === getUser()?.id && m.status === 'applied' ? (
                      <Space size={2}>
                        <Button
                          size="small"
                          type="link"
                          icon={<CheckOutlined />}
                          onClick={() => void decideMember(teamDetail, m.id, true)}
                        >
                          同意
                        </Button>
                        <Button
                          size="small"
                          type="link"
                          danger
                          onClick={() => void decideMember(teamDetail, m.id, false)}
                        >
                          拒绝
                        </Button>
                      </Space>
                    ) : null,
                },
              ]}
            />
          </>
        ) : null}
      </Modal>

      {/* ---------------- 答辩包详情 ---------------- */}
      <Modal
        title="结题答辩包"
        open={Boolean(defenseId)}
        onCancel={() => setDefenseId('')}
        footer={
          <Space>
            <Button onClick={() => window.print()}>打印 / 存为 PDF</Button>
            <Button type="primary" onClick={() => setDefenseId('')}>
              关闭
            </Button>
          </Space>
        }
        width={760}
      >
        <LoadBox loading={defense.loading} error={defense.error} onRetry={defense.reload}>
          {defense.data ? (
            <DefenseView data={defense.data} />
          ) : (
            <Empty description="未选择答辩包" />
          )}
        </LoadBox>
      </Modal>

      {isStaff ? (
        <Alert
          style={{ marginTop: 12 }}
          type="info"
          showIcon
          message="导师档案"
          description={
            <div>
              当前登记导师 {advisors.data?.items.length ?? 0} 位。导师档案决定「推荐谁」的候选范围；
              导师本人同意后才会真正成为该生的指导老师。
              <div style={{ marginTop: 6 }}>
                <Space wrap>
                  {(advisors.data?.items ?? []).slice(0, 6).map((a: AdvisorProfile) => (
                    <Tooltip key={a.id} title={`${a.directions ?? '未填方向'} · ${a.current_load}/${a.capacity}`}>
                      <Tag>
                        {a.teacher_name} · {a.subject}
                      </Tag>
                    </Tooltip>
                  ))}
                </Space>
              </div>
            </div>
          }
        />
      ) : null}
    </div>
  );
}

/** 答辩包详情渲染（打印友好）。 */
function DefenseView(props: { data: { title: string; version_no: number; content?: Record<string, unknown> } }) {
  const c = (props.data.content ?? {}) as {
    project?: Record<string, unknown>;
    records?: Array<Record<string, unknown>>;
    failures?: Array<Record<string, unknown>>;
    stages?: Array<Record<string, unknown>>;
    assessments?: Array<Record<string, unknown>>;
    consents?: Array<Record<string, unknown>>;
    summary?: Record<string, unknown>;
  };
  const p = c.project ?? {};
  const rows = Array.isArray(c.records) ? c.records : [];
  const fails = Array.isArray(c.failures) ? c.failures : [];
  const st = Array.isArray(c.stages) ? c.stages : [];
  const asm = Array.isArray(c.assessments) ? c.assessments : [];
  const cons = Array.isArray(c.consents) ? c.consents : [];
  const s = c.summary ?? {};

  return (
    <div>
      <h2 style={{ marginTop: 0 }}>{String(p.title ?? props.data.title)}</h2>
      <div style={{ color: 'var(--rp-muted)', marginBottom: 12 }}>
        {String(p.student_name ?? '')} · {String(p.class_name ?? '')} · 导师{' '}
        {String(p.advisor_name ?? '未指定')} · 第 {props.data.version_no} 版快照
      </div>
      <Row gutter={[8, 8]} style={{ marginBottom: 12 }}>
        <Col span={6}>
          <StatCard label="实验记录" value={String(s.record_count ?? 0)} tone="blue" />
        </Col>
        <Col span={6}>
          <StatCard label="失败记录" value={String(s.failure_count ?? 0)} tone="gold" />
        </Col>
        <Col span={6}>
          <StatCard label="流程节点" value={`${s.stage_passed ?? 0}/${s.stage_total ?? 0}`} tone="green" />
        </Col>
        <Col span={6}>
          <StatCard label="附件" value={String(s.attachment_count ?? 0)} tone="purple" />
        </Col>
      </Row>
      {String(p.summary ?? '') ? (
        <Alert type="info" showIcon style={{ marginBottom: 12 }} message={String(p.summary)} />
      ) : null}

      {st.length ? (
        <>
          <h3>流程节点</h3>
          <Table
            size="small"
            rowKey="id"
            pagination={false}
            dataSource={st}
            columns={[
              { title: '节点', dataIndex: 'title', key: 't' },
              { title: '要求', dataIndex: 'requirement', key: 'r', render: (v: string) => v || '—' },
              {
                title: '状态',
                dataIndex: 'status',
                key: 's',
                width: 90,
                render: (v: string) => (
                  <Tag color={v === 'passed' ? 'green' : v === 'rejected' ? 'red' : 'default'}>{v}</Tag>
                ),
              },
            ]}
          />
        </>
      ) : null}

      {rows.length ? (
        <>
          <h3>实验记录</h3>
          {rows.map((r) => (
            <div key={String(r.id)} style={{ marginBottom: 10 }}>
              <strong>第 {String(r.version_no)} 版</strong>
              {String(r.question ?? '') ? <div>问题：{String(r.question)}</div> : null}
              {String(r.hypothesis ?? '') ? <div>假设：{String(r.hypothesis)}</div> : null}
              {String(r.plan ?? '') ? <div>方案：{String(r.plan)}</div> : null}
              {String(r.reflection ?? '') ? <div>反思：{String(r.reflection)}</div> : null}
            </div>
          ))}
        </>
      ) : null}

      {fails.length ? (
        <>
          <h3>迭代过程</h3>
          <Table
            size="small"
            rowKey="id"
            pagination={false}
            dataSource={fails}
            columns={[
              { title: '第几次', dataIndex: 'attempt_no', key: 'a', width: 70 },
              { title: '现象', dataIndex: 'symptom', key: 's' },
              { title: '原因', dataIndex: 'cause', key: 'c', render: (v: string) => v || '—' },
              { title: '改进', dataIndex: 'change', key: 'g', render: (v: string) => v || '—' },
              {
                title: '状态',
                dataIndex: 'status',
                key: 'st',
                width: 80,
                render: (v: string) => (
                  <Tag color={v === 'resolved' ? 'green' : 'orange'}>{v === 'resolved' ? '已解决' : '待解决'}</Tag>
                ),
              },
            ]}
          />
        </>
      ) : null}

      {asm.length ? (
        <>
          <h3>教师评语</h3>
          {asm.map((a) => (
            <div key={String(a.id)} style={{ marginBottom: 8 }}>
              <strong>{String(a.assessor_name ?? '—')}</strong>：{String(a.comment ?? '（无评语）')}
            </div>
          ))}
        </>
      ) : null}

      {cons.length ? (
        <>
          <h3>授权情况</h3>
          <Space wrap>
            {cons.map((x) => (
              <Tag key={String(x.id)} color={x.status === 'verified' ? 'green' : 'default'}>
                {String(x.scope)} · {String(x.status)}
              </Tag>
            ))}
          </Space>
        </>
      ) : null}

      <Alert
        style={{ marginTop: 14 }}
        type="warning"
        showIcon
        message="这份快照不含任何总分或名次"
        description="答辩包只汇总过程证据，不生成综合得分，也不做同学之间的比较。"
      />
    </div>
  );
}
