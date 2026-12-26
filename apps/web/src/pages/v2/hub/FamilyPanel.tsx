import {
  Alert,
  Button,
  Input,
  Modal,
  Popconfirm,
  Select,
  Space,
  Switch,
  Table,
  Tag,
  Tooltip,
} from 'antd';
import { useState } from 'react';
import dayjs from 'dayjs';
import { usersApi } from '../../../services/resources';
import {
  parentFeedbackApi,
  suiteApi,
  type DigestScope,
  type SuiteRow,
} from '../../../services/suite';
import { getUser } from '../../../stores/session';
import { LoadBox, Panel, StatCard, asList, asText, fmtDay, notifyErr, notifyOk, useLoader } from './HubCommon';

/**
 * 灵感 6 · 家校与展示 ＋ V2.4 #7 家长端反馈回传
 *
 * 家长链接是「学期简报订阅」：不需要账号，拿到链接就能看这一学期的成长轨迹。
 *
 * #7 在此基础上补了三件事：
 *  1. 有效期与停用开关 —— 学期结束就停用，不必删链接；
 *  2. 一句话回执 —— 家长写的话直接回到学生端；
 *  3. 「哪些内容不给家长看」—— 按维度逐项开关。
 *
 * 刻意不做的事：不把家长的回执变成对孩子的评价记录；
 * 不汇总「家长满意度」变成任何形式的分数。
 */

export function FamilyPanel() {
  const role = getUser()?.role ?? 'student';
  const isStudent = role === 'student';
  const digests = useLoader(() => suiteApi.digests(), []);
  const [studentId, setStudentId] = useState('');
  const [studentOptions, setStudentOptions] = useState<{ value: string; label: string }[]>([]);
  const [year, setYear] = useState('');
  const [term, setTerm] = useState('上');
  const [busy, setBusy] = useState(false);

  const items = asList<SuiteRow>(digests.data?.items);

  // ---- #7：可见性配置与回执 ----
  const [visOpen, setVisOpen] = useState(false);
  const [visTarget, setVisTarget] = useState<{ id: string; name: string } | null>(null);
  const [fbOpen, setFbOpen] = useState(false);
  const [fbTarget, setFbTarget] = useState<{ id: string; name: string } | null>(null);
  const [expiryOpen, setExpiryOpen] = useState(false);
  const [expiryTarget, setExpiryTarget] = useState<SuiteRow | null>(null);
  const [expiryDays, setExpiryDays] = useState<number | null>(90);
  const [disableOpen, setDisableOpen] = useState(false);
  const [disableTarget, setDisableTarget] = useState<SuiteRow | null>(null);
  const [disableReason, setDisableReason] = useState('');

  const visibility = useLoader(
    () => (visTarget ? parentFeedbackApi.visibility({ student_id: visTarget.id }) : Promise.reject(new Error('未选择学生'))),
    [visTarget?.id],
  );
  const feedback = useLoader(
    () => (fbTarget ? parentFeedbackApi.feedback({ student_id: fbTarget.id }) : Promise.reject(new Error('未选择学生'))),
    [fbTarget?.id],
  );

  const visItems = visibility.data?.items ?? [];
  const fbItems = feedback.data?.items ?? [];

  /** V2.4.30 · 家长回执支持逐条删除（后端 DELETE 早已存在，这里补上前端入口）。 */
  async function removeFeedback(id: string) {
    try {
      await parentFeedbackApi.removeFeedback(id);
      notifyOk('回执已删除');
      feedback.reload();
    } catch (e) {
      notifyErr(e instanceof Error ? e.message : '删除失败');
    }
  }

  async function saveVisibility(itemsToSave: DigestScope[]) {
    if (!visTarget) return;
    try {
      for (const it of itemsToSave) {
        await parentFeedbackApi.setVisibility({
          student_id: visTarget.id,
          scope: it.scope,
          visible: it.visible,
        });
      }
      notifyOk('可见性设置已保存');
      visibility.reload();
    } catch (e) {
      notifyErr(e instanceof Error ? e.message : '保存失败');
    }
  }

  async function applyExpiry() {
    if (!expiryTarget) return;
    const expires = expiryDays ? dayjs().add(expiryDays, 'day').toISOString() : null;
    try {
      await parentFeedbackApi.updateSubscription(asText(expiryTarget.id), {
        expires_at: expires,
        enabled: true,
      });
      notifyOk(expiryDays ? `有效期已设为 ${expiryDays} 天` : '已改为长期有效');
      setExpiryOpen(false);
      digests.reload();
    } catch (e) {
      notifyErr(e instanceof Error ? e.message : '设置失败');
    }
  }

  async function applyDisable() {
    if (!disableTarget) return;
    try {
      await parentFeedbackApi.updateSubscription(asText(disableTarget.id), {
        enabled: false,
        disabled_reason: disableReason.trim() || '学校关闭了家长链接',
      });
      notifyOk('已停用该链接');
      setDisableOpen(false);
      setDisableReason('');
      digests.reload();
    } catch (e) {
      notifyErr(e instanceof Error ? e.message : '停用失败');
    }
  }

  async function searchStudents(q: string) {
    if (!q.trim()) return;
    try {
      const rows = await usersApi.searchStudents(q.trim());
      setStudentOptions(rows.map((r) => ({ value: r.id, label: `${r.name}（${r.principal}）` })));
    } catch {
      setStudentOptions([]);
    }
  }

  async function ensure() {
    setBusy(true);
    try {
      const out = await suiteApi.ensureDigest({
        student_id: studentId || undefined,
        school_year: year || undefined,
        term,
      });
      const url = `${window.location.origin}/v2/digest/${out.token}`;
      try {
        await navigator.clipboard.writeText(url);
        notifyOk('订阅链接已生成并复制');
      } catch {
        notifyOk('订阅链接已生成');
      }
      digests.reload();
    } catch (e) {
      notifyErr(e instanceof Error ? e.message : '生成失败');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="v2hub-stack">
      <div className="v2hub-stats v2hub-stats--4">
        <StatCard label="简报订阅" value={items.length} hint="家长可直接打开" tone="blue" />
        <StatCard label="无需账号" value="是" hint="凭链接访问" tone="green" />
        <StatCard
          label="已停用"
          value={items.filter((r) => r.enabled === false).length}
          hint="停用不等于删除"
          tone="gold"
        />
        <StatCard
          label="家长回执"
          value={fbItems.length}
          hint={fbItems.length ? '家长已经说过话' : '还没有回执'}
          tone="purple"
        />
      </div>

      <Panel
        title="家长学期简报"
        extra={
          <Space wrap>
            {!isStudent ? (
              <Select
                showSearch
                allowClear
                placeholder="选择学生"
                style={{ width: 230 }}
                value={studentId || undefined}
                options={studentOptions}
                onSearch={(q) => void searchStudents(q)}
                onChange={(v) => setStudentId(v ?? '')}
                // 学生是服务端搜出来的，本地再过滤一遍会筛没了：
                // antd 会拿当前 searchValue 去匹配 options，
                // 而 options 是搜索请求返回后才填上的，匹配时机对不上，
                // 表现就是「明明有接口返回 200，下拉却说暂无数据」。
                filterOption={false}
              />
            ) : null}
            <Input
              style={{ width: 120 }}
              placeholder="学年，如 2026-2027"
              value={year}
              onChange={(e) => setYear(e.target.value.trim())}
            />
            <Select
              style={{ width: 110 }}
              value={term}
              onChange={setTerm}
              options={[{ value: '上', label: '上学期' }, { value: '下', label: '下学期' }]}
            />
            <Button size="small" type="primary" loading={busy} onClick={() => void ensure()}>生成订阅链接</Button>
            <Button
              size="small"
              // 教师/管理员必须先选学生：可见范围是「按学生」配置的，
              // 没选就点只会拿到一句「请先选择学生」，不如直接禁用并说清楚。
              disabled={!isStudent && !studentId}
              title={!isStudent && !studentId ? '请先在上方选择学生' : undefined}
              onClick={() => {
                const name = studentOptions.find((o) => o.value === studentId)?.label
                  ?? (isStudent ? '我' : '');
                setVisTarget({ id: studentId, name });
                setVisOpen(true);
              }}
            >
              家长可见范围
            </Button>
            <Button
              size="small"
              disabled={!isStudent && !studentId}
              title={!isStudent && !studentId ? '请先在上方选择学生' : undefined}
              onClick={() => {
                const name = studentOptions.find((o) => o.value === studentId)?.label
                  ?? (isStudent ? '我' : '');
                setFbTarget({ id: studentId, name });
                setFbOpen(true);
              }}
            >
              家长回执
            </Button>
            <Button size="small" onClick={digests.reload}>刷新</Button>
          </Space>
        }
      >
        <div className="suite-note">
          家长拿到的链接<strong>不需要账号</strong>，打开就是这一学期的成长轨迹：课题、实验记录、共建贡献。
          不暴露排名与总分，只看得到这个孩子自己的过程。
        </div>
        <LoadBox
          loading={digests.loading}
          error={digests.error}
          empty={items.length === 0}
          emptyText="还没有简报订阅。选好学生与学期，生成链接发给家长即可。"
          onRetry={digests.reload}
        >
          <Table
            size="small"
            rowKey="id"
            pagination={{ pageSize: 8, showSizeChanger: false }}
            dataSource={items}
            columns={[
              { title: '学生', dataIndex: 'student_name', width: 110 },
              { title: '学年', dataIndex: 'school_year', width: 120 },
              { title: '学期', dataIndex: 'term', width: 80, render: (v: string) => (v === '下' ? '下学期' : '上学期') },
              {
                title: '状态', dataIndex: 'enabled', width: 120,
                render: (v: boolean, r: SuiteRow) => (
                  <Space size={2} wrap>
                    {v ? <Tag color="green">订阅中</Tag> : <Tag color="red">已停用</Tag>}
                    {r.expired ? <Tag color="orange">已过期</Tag> : null}
                    {r.disabled_reason ? (
                      <Tooltip title={asText(r.disabled_reason)}>
                        <Tag>有原因</Tag>
                      </Tooltip>
                    ) : null}
                  </Space>
                ),
              },
              {
                title: '有效期至', dataIndex: 'expires_at', width: 110,
                render: (v: string | null) => (v ? asText(v).slice(0, 10) : '长期'),
              },
              { title: '最近查看', dataIndex: 'last_viewed_at', width: 110, render: (v: string | null) => (v ? fmtDay(v) : '还没打开过') },
              {
                title: '操作', key: 'op', width: 260,
                render: (_: unknown, r: SuiteRow) => (
                  <Space size={2} wrap>
                    <Button
                      size="small"
                      type="link"
                      onClick={async () => {
                        try {
                          const out = await suiteApi.ensureDigest({
                            student_id: asText(r.student_id),
                            school_year: asText(r.school_year),
                            term: asText(r.term),
                          });
                          const url = `${window.location.origin}/v2/digest/${out.token}`;
                          await navigator.clipboard.writeText(url);
                          notifyOk('链接已复制');
                        } catch {
                          notifyErr('复制失败');
                        }
                      }}
                    >
                      复制链接
                    </Button>
                    <Button
                      size="small"
                      type="link"
                      onClick={() => {
                        setExpiryTarget(r);
                        setExpiryDays(90);
                        setExpiryOpen(true);
                      }}
                    >
                      有效期
                    </Button>
                    {r.enabled === false ? (
                      <Button
                        size="small"
                        type="link"
                        onClick={() => void parentFeedbackApi.updateSubscription(asText(r.id), {
                          enabled: true,
                        }).then(() => {
                          notifyOk('已重新启用');
                          digests.reload();
                        }).catch((e: unknown) => notifyErr(e instanceof Error ? e.message : '操作失败'))}
                      >
                        恢复
                      </Button>
                    ) : (
                      <Button
                        size="small"
                        type="link"
                        onClick={() => {
                          setDisableTarget(r);
                          setDisableReason('');
                          setDisableOpen(true);
                        }}
                      >
                        停用
                      </Button>
                    )}
                    <Popconfirm
                      title="删除该订阅？"
                      description="删除后家长手上的链接立即失效。停用更合适——链接还能恢复。"
                      okText="删除"
                      okButtonProps={{ danger: true }}
                      onConfirm={() => void suiteApi.deleteDigest(asText(r.id)).then(() => {
                        notifyOk('已删除');
                        digests.reload();
                      }).catch(() => notifyErr('删除失败'))}
                    >
                      <Button size="small" type="link" danger>删除</Button>
                    </Popconfirm>
                  </Space>
                ),
              },
            ]}
          />
        </LoadBox>
      </Panel>

      {/* ---------------- 家长可见范围 ---------------- */}
      <Modal
        title={`家长能看到什么${visTarget?.name ? ` · ${visTarget.name}` : ''}`}
        open={visOpen}
        onCancel={() => setVisOpen(false)}
        footer={
          <Space>
            <Button onClick={() => setVisOpen(false)}>关闭</Button>
            <Button type="primary" onClick={() => void saveVisibility(visItems)}>
              保存设置
            </Button>
          </Space>
        }
        width={640}
      >
        <Alert
          type="info"
          showIcon
          style={{ marginBottom: 12 }}
          message="默认全部可见"
          description="关掉某一项，家长就看不到那一类内容；随时可以再打开。家长不会收到「哪些被关掉了」的通知，只会在页面上看到一句说明。"
        />
        <LoadBox loading={visibility.loading} error={visibility.error} onRetry={visibility.reload}>
          <Table
            size="small"
            rowKey="scope"
            pagination={false}
            dataSource={visItems}
            columns={[
              { title: '内容维度', dataIndex: 'label', width: 120 },
              { title: '说明', dataIndex: 'note' },
              {
                title: '家长可见',
                key: 'v',
                width: 90,
                render: (_: unknown, it: DigestScope) => (
                  <Switch
                    checked={it.visible}
                    onChange={(checked) => {
                      const next = visItems.map((x) =>
                        x.scope === it.scope ? { ...x, visible: checked } : x,
                      );
                      // 立即落库，不让开关停在内存里
                      void parentFeedbackApi.setVisibility({
                        student_id: visTarget?.id,
                        scope: it.scope,
                        visible: checked,
                      })
                        .then(() => visibility.reload())
                        .catch((e: unknown) => notifyErr(e instanceof Error ? e.message : '保存失败'));
                      visibility.reload();
                      void next;
                    }}
                  />
                ),
              },
            ]}
          />
        </LoadBox>
      </Modal>

      {/* ---------------- 家长回执 ---------------- */}
      <Modal
        title={`家长回执${fbTarget?.name ? ` · ${fbTarget.name}` : ''}`}
        open={fbOpen}
        onCancel={() => setFbOpen(false)}
        footer={<Button onClick={() => setFbOpen(false)}>关闭</Button>}
        width={640}
      >
        <Alert
          type="warning"
          showIcon
          style={{ marginBottom: 12 }}
          message="回执只是沟通，不是评价"
          description="家长写的话原样保留，不打分、不生成结论、不会进入任何评优材料。"
        />
        <LoadBox
          loading={feedback.loading}
          error={feedback.error}
          onRetry={feedback.reload}
          empty={fbItems.length === 0}
          emptyText="还没有家长回执"
        >
          <Table
            size="small"
            rowKey="id"
            pagination={{ pageSize: 8, showSizeChanger: false }}
            dataSource={fbItems}
            columns={[
              { title: '类型', dataIndex: 'kind_label', width: 90 },
              { title: '内容', dataIndex: 'content' },
              { title: '时间', dataIndex: 'created_at', width: 110, render: (v: string) => fmtDay(v) },
              {
                title: '状态',
                dataIndex: 'read_at',
                width: 90,
                render: (v: string | null) =>
                  v ? <Tag color="green">已读</Tag> : <Tag color="orange">未读</Tag>,
              },
              {
                title: '操作',
                dataIndex: 'id',
                width: 90,
                render: (id: string) => (
                  <Popconfirm
                    title="删除这条家长回执？"
                    description="删除后不再显示；回执只是沟通，不进入任何评价材料。"
                    okText="删除"
                    okButtonProps={{ danger: true }}
                    cancelText="取消"
                    onConfirm={() => void removeFeedback(id)}
                  >
                    <Button size="small" danger>删除</Button>
                  </Popconfirm>
                ),
              },
            ]}
          />
        </LoadBox>
      </Modal>

      {/* ---------------- 有效期 ---------------- */}
      <Modal
        title="设置家长链接有效期"
        open={expiryOpen}
        onCancel={() => setExpiryOpen(false)}
        onOk={() => void applyExpiry()}
        okText="保存"
      >
        <Alert
          type="info"
          showIcon
          style={{ marginBottom: 12 }}
          message="到期后链接自动失效"
          description="学期结束就设成到期，不必手动停用。家长想继续看，可以请学校重新生成。"
        />
        <Select
          style={{ width: '100%' }}
          value={expiryDays}
          onChange={(v) => setExpiryDays(v)}
          options={[
            { value: 30, label: '30 天后过期' },
            { value: 90, label: '90 天后过期' },
            { value: 180, label: '180 天后过期' },
            { value: null, label: '长期有效（不过期）' },
          ]}
        />
      </Modal>

      {/* ---------------- 停用 ---------------- */}
      <Modal
        title="停用家长链接"
        open={disableOpen}
        onCancel={() => setDisableOpen(false)}
        onOk={() => void applyDisable()}
        okText="停用"
        okButtonProps={{ danger: true }}
      >
        <Alert
          type="warning"
          showIcon
          style={{ marginBottom: 12 }}
          message="停用不是删除"
          description="停用后家长打开会看到「该订阅已关闭」，可以随时恢复；删除则链接立即消失、不可恢复。"
        />
        <Input.TextArea
          rows={2}
          maxLength={200}
          value={disableReason}
          onChange={(e) => setDisableReason(e.target.value)}
          placeholder="停用原因（选填），如：学期结束、孩子要求不看了"
        />
      </Modal>
    </div>
  );
}
