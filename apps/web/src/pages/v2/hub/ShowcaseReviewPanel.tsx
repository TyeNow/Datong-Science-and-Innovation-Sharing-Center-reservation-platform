import { Button, Input, Modal, Select, Space, Table, Tag } from 'antd';
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { showcasesApi } from '../../../services/resources';
import type { Showcase } from '../../../types/api';
import {
  DEFAULT_APPROVED_VISIBILITY,
  canReviewPublic,
  publicRequestColor,
  publicRequestLabel,
  visibilityOptionsFor,
} from '../../../lib/showcase-public';
import { ShowcaseCreateModal } from '../../../components/ShowcaseCreateModal';
import { showcaseScopeHint } from '../../../lib/showcase-scope';
import { LoadBox, Panel, asText, fmtDay, notifyErr, notifyOk, useLoader } from './HubCommon';

/**
 * V2.6.4 · 学生成果审核（教师 / 管理员）
 *
 * 两个视图：
 *  - 待公开审核：学生勾了「申请公开」的成果。教师只看到本班学生的，管理员看到全部。
 *  - 本班学生成果：全部学生成果（不只是待审核的），支持按班级 / 状态 / 可见性 / 关键词筛选。
 *
 * 审核动作：
 *  - 通过 → public_request = approved，status = published，可见性按审核人给的档位落库；
 *  - 驳回 → 必须写原因，原因直接展示给学生。
 */
export function ShowcaseReviewPanel(props: { role: string }) {
  const navigate = useNavigate();
  const canReview = props.role === 'admin' || props.role === 'teacher';
  // V2.6.5：成果的「新建」也归到成果页，不再散落在成长工作台各处
  const [creating, setCreating] = useState(false);
  // V2.9.9：教师 / 管理员进成果页先看「学生成果」列表（浏览为主），
  // 待公开审核作为第二个标签；列表里点标题即可进详情（按角色走 for-me 接口）。
  const [tab, setTab] = useState<'review' | 'students'>('students');
  const [keyword, setKeyword] = useState('');
  const [applied, setApplied] = useState('');
  const [className, setClassName] = useState('');
  const [requestState, setRequestState] = useState<string | undefined>(undefined);
  const [visibility, setVisibility] = useState<string | undefined>(undefined);

  const list = useLoader(
    () =>
      tab === 'review'
        ? showcasesApi.reviewList({
            page: 1,
            limit: 100,
            keyword: applied || undefined,
            class_name: className.trim() || undefined,
            public_request: requestState,
            visibility,
          })
        : showcasesApi.studentList({
            page: 1,
            limit: 100,
            keyword: applied || undefined,
            class_name: className.trim() || undefined,
            public_request: requestState,
            visibility,
          }),
    [tab, applied, className, requestState, visibility],
  );
  const items = list.data?.items ?? [];

  const [target, setTarget] = useState<Showcase | null>(null);
  const [action, setAction] = useState<'approve' | 'reject'>('approve');
  const [note, setNote] = useState('');
  const [approveVisibility, setApproveVisibility] = useState(DEFAULT_APPROVED_VISIBILITY);
  const [busy, setBusy] = useState(false);

  function openReview(row: Showcase, next: 'approve' | 'reject') {
    setTarget(row);
    setAction(next);
    setNote('');
    setApproveVisibility(DEFAULT_APPROVED_VISIBILITY);
  }

  async function submitReview() {
    if (!target) return;
    if (action === 'reject' && !note.trim()) {
      notifyErr('驳回必须填写原因');
      return;
    }
    setBusy(true);
    try {
      await showcasesApi.reviewPublic(target.id, {
        action,
        note: note.trim() || undefined,
        ...(action === 'approve' ? { visibility: approveVisibility } : {}),
      });
      notifyOk(action === 'approve' ? '已通过，成果按所选范围公开' : '已驳回，原因会展示给学生');
      setTarget(null);
      list.reload();
    } catch (e) {
      notifyErr(e instanceof Error ? e.message : '审核失败');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Panel
      title="学生成果与公开申请"
      extra={
        <Space wrap size={4}>
          {canReview ? (
            <Button size="small" type="primary" onClick={() => setCreating(true)}>
              新建成果
            </Button>
          ) : null}
          <Button size="small" onClick={list.reload}>
            刷新
          </Button>
        </Space>
      }
    >
      <p className="meta" style={{ marginTop: 0 }}>
        {showcaseScopeHint(props.role)}（只显示你可见范围的学生成果）
      </p>
      <Space wrap size={8} style={{ marginBottom: 12 }}>
        <Button
          size="small"
          type={tab === 'review' ? 'primary' : 'default'}
          onClick={() => setTab('review')}
        >
          待公开审核
        </Button>
        <Button
          size="small"
          type={tab === 'students' ? 'primary' : 'default'}
          onClick={() => setTab('students')}
        >
          学生成果
        </Button>
      </Space>

      <Space wrap size={8} style={{ marginBottom: 12 }}>
        <Input
          placeholder="搜索标题 / 摘要"
          style={{ width: 200 }}
          value={keyword}
          allowClear
          onChange={(e) => setKeyword(e.target.value)}
          onPressEnter={() => setApplied(keyword.trim())}
        />
        <Input
          placeholder="班级"
          style={{ width: 140 }}
          value={className}
          allowClear
          onChange={(e) => setClassName(e.target.value)}
        />
        <Select
          allowClear
          placeholder="公开申请状态"
          style={{ width: 140 }}
          value={requestState}
          onChange={setRequestState}
          options={[
            { value: 'pending', label: '待审核' },
            { value: 'approved', label: '已通过' },
            { value: 'rejected', label: '已驳回' },
            { value: 'none', label: '未申请' },
          ]}
        />
        <Select
          allowClear
          placeholder="可见性"
          style={{ width: 140 }}
          value={visibility}
          onChange={setVisibility}
          options={[
            { value: 'school_only', label: '校内可见' },
            { value: 'campus_network_readonly', label: '校园网只读' },
            { value: 'internet_public', label: '互联网公开' },
          ]}
        />
        <Button type="primary" onClick={() => setApplied(keyword.trim())}>
          筛选
        </Button>
      </Space>

      <LoadBox
        loading={list.loading}
        error={list.error}
        empty={items.length === 0}
        emptyText={tab === 'review' ? '暂无待公开审核的成果' : '暂无学生成果'}
        onRetry={list.reload}
      >
        <Table
          rowKey="id"
          size="small"
          pagination={false}
          scroll={{ x: 900 }}
          dataSource={items}
          columns={[
            {
              title: '标题',
              dataIndex: 'title',
              render: (_, r) => (
                <Button
                  type="link"
                  size="small"
                  style={{ padding: 0, height: 'auto' }}
                  onClick={() => navigate(`/showcase/${r.id}`)}
                >
                  {asText(r.title)}
                </Button>
              ),
            },
            {
              title: '作者',
              render: (_, r) => (
                <span className="meta">
                  {asText(r.author_name)} · {asText(r.author_class_name) || '未归班'}
                </span>
              ),
            },
            {
              title: '公开申请',
              render: (_, r) => (
                <Tag color={publicRequestColor(r.public_request)}>
                  {publicRequestLabel(r.public_request)}
                </Tag>
              ),
            },
            {
              title: '可见性',
              render: (_, r) =>
                r.visibility === 'school_only'
                  ? '校内可见'
                  : r.visibility === 'campus_network_readonly'
                    ? '校园网只读'
                    : '互联网公开',
            },
            {
              title: '时间',
              render: (_, r) => <span className="meta">{fmtDay(r.created_at)}</span>,
            },
            {
              title: '操作',
              render: (_, r) =>
                canReview && canReviewPublic(r.public_request) ? (
                  <Space size={4}>
                    <Button size="small" onClick={() => openReview(r, 'approve')}>
                      通过
                    </Button>
                    <Button size="small" danger onClick={() => openReview(r, 'reject')}>
                      驳回
                    </Button>
                  </Space>
                ) : (
                  <span className="meta">—</span>
                ),
            },
          ]}
        />
      </LoadBox>

      <Modal
        title={action === 'approve' ? '通过公开申请' : '驳回公开申请'}
        open={target !== null}
        onCancel={() => setTarget(null)}
        onOk={() => void submitReview()}
        okText={action === 'approve' ? '通过' : '驳回'}
        okButtonProps={{ danger: action === 'reject' }}
        confirmLoading={busy}
        destroyOnClose
      >
        <p className="meta">
          {asText(target?.title)}
          {target?.author_name ? ` · ${target.author_name}` : ''}
        </p>
        {action === 'approve' ? (
          <div style={{ marginBottom: 12 }}>
            <div className="meta" style={{ marginBottom: 4 }}>
              通过后的可见范围
            </div>
            <Select
              style={{ width: '100%' }}
              value={approveVisibility}
              onChange={setApproveVisibility}
              options={visibilityOptionsFor(
                target?.contains_minors,
                target?.consent_status,
              )}
            />
          </div>
        ) : null}
        <Input.TextArea
          rows={3}
          maxLength={500}
          showCount
          placeholder={action === 'reject' ? '驳回原因（必填，会直接展示给学生）' : '审核留言（选填）'}
          value={note}
          onChange={(e) => setNote(e.target.value)}
        />
      </Modal>

      <ShowcaseCreateModal
        open={creating}
        role={props.role === 'admin' ? 'admin' : 'teacher'}
        onClose={() => setCreating(false)}
        onCreated={() => {
          notifyOk('成果已创建');
          list.reload();
        }}
      />
    </Panel>
  );
}
