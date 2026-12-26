import { Button, Input, InputNumber, Modal, Popconfirm, Select, Space, Table, Tag } from 'antd';
import { useState } from 'react';
import { usersApi } from '../../../services/resources';
import { v2Api } from '../../../services/v2';
import { v2extApi, type V2Row } from '../../../services/v2ext';
import { getUser } from '../../../stores/session';
import { LoadBox, Panel, StatCard, asList, asText, notifyErr, notifyOk, useLoader } from './HubCommon';

/** 每行：student_id,round,instrument,class_name,dim1:分数;dim2:分数,备注 */
function parseBatch(text: string): V2Row[] {
  const out: V2Row[] = [];
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#') || line.startsWith('student_id')) continue;
    const parts = line.split(',').map((x) => x.trim());
    if (parts.length < 4) continue;
    const [student_id, round, instrument, class_name, scoreText = '', note = ''] = parts;
    const scores: Record<string, number> = {};
    for (const seg of scoreText.split(/[;；]/)) {
      const [k, v] = seg.split(/[:：]/).map((x) => x.trim());
      if (k && v !== undefined && Number.isFinite(Number(v))) scores[k] = Number(v);
    }
    if (!student_id || Object.keys(scores).length === 0) continue;
    out.push({ student_id, round, instrument, class_name, dimension_scores: scores, note, batch_no: 'batch' });
  }
  return out;
}

export function DataPanel() {
  const [instrument, setInstrument] = useState<string | undefined>();
  const tpl = useLoader(() => v2extApi.scaleTemplates(), []);
  const analytics = useLoader(() => v2extApi.analytics({ instrument }), [instrument]);
  const records = useLoader(() => v2extApi.scaleRecords(), []);
  // 老「量表统计」页的学期汇总列表与删除入口，下线后迁入此处
  const statRows = useLoader(() => v2Api.stats(), []);
  const [batchOpen, setBatchOpen] = useState(false);
  const [batchText, setBatchText] = useState('');
  const [tplOpen, setTplOpen] = useState(false);
  const [tplForm, setTplForm] = useState({ instrument: '', name: '', dimensions: '' });
  const [busy, setBusy] = useState(false);
  // 老「量表统计」页下线后迁入的单条录入、学期汇总与量规发布能力
  const [singleOpen, setSingleOpen] = useState(false);
  const [singleForm, setSingleForm] = useState({
    student_id: '', round: 'pre' as 'pre' | 'post', instrument: '', scores: '', note: '',
  });
  const [studentOptions, setStudentOptions] = useState<{ value: string; label: string }[]>([]);
  const [statOpen, setStatOpen] = useState(false);
  const [statForm, setStatForm] = useState({
    term: '上', class_name: '', experiment_count: 0,
    student_participation_count: 0, exhibition_count: 0,
  });
  const [rubricOpen, setRubricOpen] = useState(false);
  const rubrics = useLoader(() => v2Api.rubrics(), []);
  const isAdmin = getUser()?.role === 'admin';

  async function submitBatch() {
    const items = parseBatch(batchText);
    if (items.length === 0) {
      notifyErr('没有解析到有效行，请检查格式');
      return;
    }
    setBusy(true);
    try {
      const r = await v2extApi.scaleBatch({ items });
      notifyOk(`成功录入 ${r.inserted} 条，跳过 ${r.skipped ?? 0} 条`);
      setBatchOpen(false);
      setBatchText('');
      analytics.reload();
      records.reload();
    } catch (e) {
      notifyErr(e instanceof Error ? e.message : '录入失败');
    } finally {
      setBusy(false);
    }
  }

  async function submitTemplate() {
    let dims: { key: string; label: string }[] = [];
    try {
      dims = tplForm.dimensions.split(/[,，\n]/).map((x) => x.trim()).filter(Boolean).map((x) => {
        const [key, label] = x.split(/[:：]/).map((y) => y.trim());
        return { key: key || x, label: label || key || x };
      });
    } catch {
      notifyErr('维度格式不正确');
      return;
    }
    if (!tplForm.instrument.trim() || !tplForm.name.trim() || dims.length === 0) {
      notifyErr('请填写量表编号、名称与维度');
      return;
    }
    setBusy(true);
    try {
      await v2extApi.createTemplate({
        instrument: tplForm.instrument.trim(),
        name: tplForm.name.trim(),
        dimensions: dims,
        description: '由量表统计工作台创建',
        max_score: dims.length * 5,
      });
      notifyOk('量表模板已保存');
      setTplOpen(false);
      setTplForm({ instrument: '', name: '', dimensions: '' });
      tpl.reload();
    } catch (e) {
      notifyErr(e instanceof Error ? e.message : '保存失败');
    } finally {
      setBusy(false);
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

  function parseScores(text: string): Record<string, number> {
    const scores: Record<string, number> = {};
    for (const seg of text.split(/[;；,，\n]/)) {
      const [k, v] = seg.split(/[:：]/).map((x) => x.trim());
      if (k && v !== undefined && v !== '' && Number.isFinite(Number(v))) scores[k] = Number(v);
    }
    return scores;
  }

  async function submitSingle() {
    const dimension_scores = parseScores(singleForm.scores);
    if (!singleForm.student_id || !singleForm.instrument.trim() || Object.keys(dimension_scores).length === 0) {
      notifyErr('请填写学生、量表编号与至少一个维度分数');
      return;
    }
    setBusy(true);
    try {
      await v2Api.createScale({
        student_id: singleForm.student_id,
        round: singleForm.round,
        instrument: singleForm.instrument.trim(),
        dimension_scores,
        note: singleForm.note.trim() || undefined,
      });
      notifyOk('前后测记录已录入');
      setSingleOpen(false);
      setSingleForm({ student_id: '', round: 'pre', instrument: '', scores: '', note: '' });
      analytics.reload();
      records.reload();
    } catch (e) {
      notifyErr(e instanceof Error ? e.message : '录入失败');
    } finally {
      setBusy(false);
    }
  }

  async function submitStat() {
    setBusy(true);
    try {
      await v2Api.createStat({
        term: statForm.term,
        class_name: statForm.class_name.trim() || undefined,
        experiment_count: Number(statForm.experiment_count) || 0,
        student_participation_count: Number(statForm.student_participation_count) || 0,
        exhibition_count: Number(statForm.exhibition_count) || 0,
      });
      notifyOk('学期汇总已保存');
      setStatOpen(false);
    } catch (e) {
      notifyErr(e instanceof Error ? e.message : '保存失败');
    } finally {
      setBusy(false);
    }
  }

  async function publishRubric(id: string) {
    try {
      await v2Api.publishRubric(id);
      notifyOk('量规已发布');
      rubrics.reload();
    } catch (e) {
      notifyErr(e instanceof Error ? e.message : '发布失败');
    }
  }

  const dims = analytics.data?.dimensions ?? [];
  const classes = analytics.data?.classes ?? [];
  const dist = analytics.data?.distribution ?? [];
  const maxDist = Math.max(1, ...dist.map((d) => d.count));

  return (
    <div className="v2hub-stack">
      <div className="v2hub-stats v2hub-stats--4">
        <StatCard label="本学年样本" value={analytics.data?.sample_count ?? 0} hint="前后测合计" tone="blue" />
        <StatCard label="分析维度" value={dims.length} hint="按量表维度聚合" tone="purple" />
        <StatCard label="参与班级" value={classes.length} hint="按班级汇总" tone="green" />
        <StatCard label="量表模板" value={asList(tpl.data?.items).length} hint="内置 + 自建" tone="gold" />
      </div>

      <div className="v2hub-two-col">
        <Panel
          title="量表模板"
          extra={<Button size="small" type="link" onClick={() => setTplOpen(true)}>新建模板</Button>}
        >
          <LoadBox loading={tpl.loading} error={tpl.error} empty={asList(tpl.data?.items).length === 0} onRetry={tpl.reload}>
            <div className="v2hub-list">
              {asList(tpl.data?.items).map((t, i) => (
                <div className="v2hub-list-row" key={i}>
                  <Tag color="blue">{asText(t.instrument)}</Tag>
                  <span>{asText(t.name)}</span>
                  <span className="meta">{asList(t.dimensions).length} 维 · 满分 {asText(t.max_score)}</span>
                  {asText(t.created_by) ? (
                    <Popconfirm
                      title="删除该量表模板？"
                      description="内置模板不可删除；自建模板删除后不影响已录入数据。"
                      okText="删除"
                      okButtonProps={{ danger: true }}
                      onConfirm={() => void v2extApi.deleteTemplate(asText(t.id)).then(() => {
                        notifyOk('模板已删除');
                        tpl.reload();
                      }).catch(() => notifyErr('删除失败'))}
                    >
                      <Button size="small" type="link" danger>删除</Button>
                    </Popconfirm>
                  ) : <span className="meta">内置</span>}
                </div>
              ))}
            </div>
          </LoadBox>
        </Panel>

        <Panel title="批量录入与导出" extra={<span className="meta">支持一次粘贴多条</span>}>
          <p className="muted" style={{ marginTop: 0 }}>
            每行格式：<code>学生UUID, pre|post, 量表编号, 班级, 维度:分数;维度:分数, 备注</code>
          </p>
          <Space wrap>
            <Button type="primary" onClick={() => setBatchOpen(true)}>批量录入</Button>
            <Button onClick={() => setSingleOpen(true)}>录入前后测</Button>
            <Button onClick={() => setStatOpen(true)}>录入学期汇总</Button>
            <Button onClick={() => { setRubricOpen(true); rubrics.reload(); }}>量规版本</Button>
            <Button onClick={() => void v2extApi.exportScale({}).catch(() => notifyErr('导出失败'))}>导出量表数据</Button>
            <Select
              allowClear
              placeholder="按量表筛选分析"
              style={{ width: 190 }}
              value={instrument}
              onChange={setInstrument}
              options={asList(tpl.data?.items).map((t) => ({ value: asText(t.instrument), label: asText(t.name) }))}
            />
          </Space>
        </Panel>
      </div>

      <Panel
        title="量表记录"
        extra={<span className="meta">逐条核对与删除 · 最近 {asList(records.data?.items).length} 条</span>}
      >
        <LoadBox
          loading={records.loading}
          error={records.error}
          empty={asList(records.data?.items).length === 0}
          emptyText="本学年还没有量表记录"
          onRetry={records.reload}
        >
          <Table
            size="small"
            rowKey="id"
            pagination={{ pageSize: 8, showSizeChanger: false }}
            dataSource={asList(records.data?.items)}
            columns={[
              { title: '学生', dataIndex: 'student_name', width: 110, render: (v: string) => v || '—' },
              { title: '班级', dataIndex: 'class_name', width: 110, render: (v: string) => v || '—' },
              { title: '轮次', dataIndex: 'round', width: 80, render: (v: string) => <Tag color={v === 'post' ? 'green' : 'blue'}>{v === 'post' ? '后测' : '前测'}</Tag> },
              { title: '量表', dataIndex: 'instrument', width: 140 },
              { title: '总分', dataIndex: 'raw_total', width: 90, render: (v: number) => v ?? '—' },
              { title: '测评日期', dataIndex: 'administered_at', width: 120, render: (v: string) => asText(v).slice(0, 10) || '—' },
              {
                title: '操作', key: 'op', width: 90,
                render: (_: unknown, r: V2Row) => (
                  <Popconfirm
                    title="删除该量表记录？"
                    description="删除后相关统计会同步更新，不可恢复。"
                    okText="删除"
                    okButtonProps={{ danger: true }}
                    onConfirm={() => void v2extApi.deleteScaleResult(asText(r.id)).then(() => {
                      notifyOk('量表记录已删除');
                      records.reload();
                      analytics.reload();
                    }).catch(() => notifyErr('删除失败'))}
                  >
                    <Button size="small" type="link" danger>删除</Button>
                  </Popconfirm>
                ),
              },
            ]}
          />
        </LoadBox>
      </Panel>

      <Panel
        title="学期汇总记录"
        extra={<span className="meta">逐条核对与删除 · 共 {asList(statRows.data).length} 条</span>}
      >
        <LoadBox
          loading={statRows.loading}
          error={statRows.error}
          empty={asList(statRows.data).length === 0}
          emptyText="本学年还没有学期汇总"
          onRetry={statRows.reload}
        >
          <Table
            size="small"
            rowKey="id"
            pagination={{ pageSize: 8, showSizeChanger: false }}
            dataSource={asList(statRows.data)}
            columns={[
              { title: '学年', dataIndex: 'school_year', width: 110 },
              { title: '学期', dataIndex: 'term', width: 80, render: (v: string) => (v === '下' ? '下学期' : '上学期') },
              { title: '班级', dataIndex: 'class_name', width: 130, render: (v: string) => v || '全校' },
              { title: '实验数', dataIndex: 'experiment_count', width: 90 },
              { title: '参与学生', dataIndex: 'student_participation_count', width: 100 },
              { title: '展示数', dataIndex: 'exhibition_count', width: 90 },
              {
                title: '操作', key: 'op', width: 90,
                render: (_: unknown, r: V2Row) => (
                  <Popconfirm
                    title="删除这条学期汇总？"
                    description="汇总数据会从统计中移除，不可恢复。"
                    okText="删除"
                    okButtonProps={{ danger: true }}
                    onConfirm={() => void v2extApi.deleteStat(asText(r.id)).then(() => {
                      notifyOk('学期汇总已删除');
                      statRows.reload();
                      analytics.reload();
                    }).catch(() => notifyErr('删除失败'))}
                  >
                    <Button size="small" type="link" danger>删除</Button>
                  </Popconfirm>
                ),
              },
            ]}
          />
        </LoadBox>
      </Panel>

      <Panel title="前后测维度对比" extra={<Button size="small" type="link" onClick={analytics.reload}>刷新</Button>}>
        <LoadBox loading={analytics.loading} error={analytics.error} empty={dims.length === 0} emptyText="暂无量表数据，先批量录入" onRetry={analytics.reload}>
          <Table
            size="small"
            rowKey="key"
            pagination={false}
            dataSource={dims}
            columns={[
              { title: '维度', dataIndex: 'key', width: 160 },
              { title: '前测均分', dataIndex: 'pre', width: 110 },
              { title: '后测均分', dataIndex: 'post', width: 110 },
              {
                title: '增值',
                dataIndex: 'gain',
                width: 110,
                render: (v: number) => <Tag color={v > 0 ? 'green' : v < 0 ? 'red' : 'default'}>{v > 0 ? `+${v}` : v}</Tag>,
              },
              { title: '前测样本', dataIndex: 'pre_n', width: 100 },
              { title: '后测样本', dataIndex: 'post_n', width: 100 },
            ]}
          />
        </LoadBox>
      </Panel>

      <div className="v2hub-two-col">
        <Panel title="班级增值对比">
          {classes.length === 0 ? <div className="meta">暂无班级数据</div> : (
            <Table
              size="small"
              rowKey="name"
              pagination={false}
              dataSource={classes}
              columns={[
                { title: '班级', dataIndex: 'name' },
                { title: '前测', dataIndex: 'pre' },
                { title: '后测', dataIndex: 'post' },
                { title: '增值', dataIndex: 'gain', render: (v: number) => <span style={{ color: v >= 0 ? 'var(--rp-success)' : 'var(--rp-danger)' }}>{v > 0 ? `+${v}` : v}</span> },
                { title: '样本', dataIndex: 'n' },
              ]}
            />
          )}
        </Panel>
        <Panel title="总分分布">
          {dist.every((d) => d.count === 0) ? <div className="meta">暂无分布数据</div> : (
            <div className="v2hub-bars">
              {dist.map((d) => (
                <div className="v2hub-bar" key={d.bucket}>
                  <span>{d.bucket}</span>
                  <i style={{ width: `${(d.count / maxDist) * 100}%` }} />
                  <b>{d.count}</b>
                </div>
              ))}
            </div>
          )}
        </Panel>
      </div>

      <Modal title="批量录入量表数据" open={batchOpen} onCancel={() => setBatchOpen(false)} onOk={() => void submitBatch()} confirmLoading={busy} okText="导入" width={640} destroyOnClose>
        <p className="muted">示例：<code>d3f1...,pre,innovation_v1,高一二班,curiosity:4;ideation:3,第一次测评</code></p>
        <Input.TextArea rows={10} value={batchText} onChange={(e) => setBatchText(e.target.value)} placeholder="每行一条，最多 200 行" />
      </Modal>

      <Modal title="新建量表模板" open={tplOpen} onCancel={() => setTplOpen(false)} onOk={() => void submitTemplate()} confirmLoading={busy} okText="保存" destroyOnClose>
        <div className="v2hub-form">
          <label>量表编号（英文）</label>
          <Input value={tplForm.instrument} onChange={(e) => setTplForm({ ...tplForm, instrument: e.target.value })} placeholder="如：collab_v1" />
          <label>量表名称</label>
          <Input value={tplForm.name} onChange={(e) => setTplForm({ ...tplForm, name: e.target.value })} placeholder="如：协作能力量表" />
          <label>维度（每行或逗号分隔，格式 key:中文名）</label>
          <Input.TextArea rows={4} value={tplForm.dimensions} onChange={(e) => setTplForm({ ...tplForm, dimensions: e.target.value })} placeholder={'communication:沟通表达\nresponsibility:责任担当'} />
        </div>
      </Modal>

      {/* 老「量表统计」页下线后迁入：单条前后测录入 */}
      <Modal title="录入一次前后测" open={singleOpen} onCancel={() => setSingleOpen(false)} onOk={() => void submitSingle()} confirmLoading={busy} okText="保存结果" destroyOnClose>
        <div className="v2hub-form">
          <label>学生 *</label>
          <Select
            showSearch
            filterOption={false}
            placeholder="输入姓名或学号搜索"
            style={{ width: '100%' }}
            value={singleForm.student_id || undefined}
            options={studentOptions}
            onSearch={(q) => void searchStudents(q)}
            onChange={(v) => setSingleForm({ ...singleForm, student_id: v ?? '' })}
          />
          <label>轮次</label>
          <Select
            value={singleForm.round}
            style={{ width: '100%' }}
            onChange={(v) => setSingleForm({ ...singleForm, round: v })}
            options={[{ value: 'pre', label: '前测' }, { value: 'post', label: '后测' }]}
          />
          <label>量表 / 工具名称 *</label>
          <Input value={singleForm.instrument} onChange={(e) => setSingleForm({ ...singleForm, instrument: e.target.value })} placeholder="如：TTCT 维度参照" />
          <label>维度分数 *（格式 维度:分数，多个用分号或换行分隔）</label>
          <Input.TextArea rows={4} value={singleForm.scores} onChange={(e) => setSingleForm({ ...singleForm, scores: e.target.value })} placeholder={'curiosity:4;ideation:3\npersistence:5'} />
          <label>备注</label>
          <Input value={singleForm.note} onChange={(e) => setSingleForm({ ...singleForm, note: e.target.value })} placeholder="本次施测说明（可选）" />
          <small>按形成性评价口径只记录维度得分，不给总分、不排名。</small>
        </div>
      </Modal>

      {/* 老「量表统计」页下线后迁入：学期汇总录入 */}
      <Modal title="录入学期汇总" open={statOpen} onCancel={() => setStatOpen(false)} onOk={() => void submitStat()} confirmLoading={busy} okText="保存汇总" destroyOnClose>
        <div className="v2hub-form">
          <label>学期</label>
          <Select value={statForm.term} style={{ width: '100%' }} onChange={(v) => setStatForm({ ...statForm, term: v })} options={[{ value: '上', label: '上学期' }, { value: '下', label: '下学期' }]} />
          <label>班级（留空为全校）</label>
          <Input value={statForm.class_name} onChange={(e) => setStatForm({ ...statForm, class_name: e.target.value })} placeholder="如 高2026届3班" />
          <label>各类实验开展次数</label>
          <InputNumber min={0} style={{ width: '100%' }} value={statForm.experiment_count} onChange={(v) => setStatForm({ ...statForm, experiment_count: Number(v ?? 0) })} />
          <label>学生参与次数</label>
          <InputNumber min={0} style={{ width: '100%' }} value={statForm.student_participation_count} onChange={(v) => setStatForm({ ...statForm, student_participation_count: Number(v ?? 0) })} />
          <label>创新活动学生参展次数</label>
          <InputNumber min={0} style={{ width: '100%' }} value={statForm.exhibition_count} onChange={(v) => setStatForm({ ...statForm, exhibition_count: Number(v ?? 0) })} />
          <small>同一学年 + 学期 + 班级重复录入会覆盖原值。</small>
        </div>
      </Modal>

      {/* 老「量表统计」页下线后迁入：量规版本与发布 */}
      <Modal title="量规版本" open={rubricOpen} onCancel={() => setRubricOpen(false)} footer={null} width={640} destroyOnClose>
        <LoadBox loading={rubrics.loading} error={rubrics.error} empty={asList(rubrics.data?.items).length === 0} onRetry={rubrics.reload}>
          <div className="v2hub-list">
            {asList(rubrics.data?.items).map((r, i) => (
              <div className="v2hub-list-row" key={i}>
                <Tag color={asText(r.status) === 'published' ? 'green' : 'default'}>
                  {asText(r.status) === 'published' ? '已发布' : '草稿'}
                </Tag>
                <strong>{asText(r.version_label)}</strong>
                <span className="meta">{asList(r.dimensions).length} 维</span>
                {isAdmin && asText(r.status) !== 'published' ? (
                  <Button size="small" onClick={() => void publishRubric(asText(r.id))}>发布此版本</Button>
                ) : null}
              </div>
            ))}
          </div>
        </LoadBox>
      </Modal>
    </div>
  );
}
