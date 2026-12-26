import { Button, Checkbox, Input, Modal, Space, Tag } from 'antd';
import { useState } from 'react';
import { studentShowcasesApi } from '../../../services/resources';
import {
  canCancelPublicRequest,
  canRequestPublic,
  publicRequestColor,
  publicRequestLabel,
  rejectNoteToShow,
} from '../../../lib/showcase-public';
import { LoadBox, Panel, asText, fmtDay, notifyErr, notifyOk, useLoader } from './HubCommon';

/**
 * V2.6.4 · 学生「我的成果」
 *
 * 口径：
 *  - 这里是学生的专属成果页，看到自己的全部成果（含未公开的）；
 *  - 首页成果墙是另一批数据（管理员发布的公开成果），学生成果默认不上首页；
 *  - 想公开就勾选「申请公开」，等本班老师或管理员审核；
 *  - 被驳回时原因直接显示在这里，学生可以改完再申请。
 */
export function MyShowcasePanel() {
  const list = useLoader(
    () => studentShowcasesApi.mine({ page: 1, limit: 100 }),
    [],
  );
  const items = list.data?.items ?? [];
  const [selected, setSelected] = useState<string[]>([]);
  const [noteOpen, setNoteOpen] = useState(false);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);

  /** 可申请公开的成果：没申请过、或被驳回后可以再申请。 */
  const requestable = items.filter((s) => canRequestPublic(s.public_request));

  function toggle(id: string, checked: boolean) {
    setSelected((prev) => (checked ? [...prev, id] : prev.filter((x) => x !== id)));
  }

  async function submitRequest(ids: string[], reason: string) {
    if (ids.length === 0) {
      notifyErr('请先勾选要申请公开的成果');
      return;
    }
    setBusy(true);
    try {
      for (const id of ids) {
        await studentShowcasesApi.requestPublic(id, reason.trim() || undefined);
      }
      notifyOk(`已提交公开申请，共 ${ids.length} 条，等待老师 / 管理员审核`);
      setNoteOpen(false);
      setNote('');
      setSelected([]);
      list.reload();
    } catch (e) {
      notifyErr(e instanceof Error ? e.message : '提交失败');
    } finally {
      setBusy(false);
    }
  }

  async function withdraw(id: string) {
    setBusy(true);
    try {
      await studentShowcasesApi.cancelPublicRequest(id);
      notifyOk('已撤回公开申请');
      list.reload();
    } catch (e) {
      notifyErr(e instanceof Error ? e.message : '撤回失败');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Panel
      title="我的成果"
      extra={
        <Space wrap size={4}>
          <Button
            size="small"
            type="primary"
            disabled={selected.length === 0}
            onClick={() => setNoteOpen(true)}
          >
            申请公开（{selected.length}）
          </Button>
          <Button size="small" onClick={list.reload}>
            刷新
          </Button>
        </Space>
      }
    >
      <p className="meta" style={{ marginTop: 0 }}>
        成果发布后只在这里可见。想公开就勾选后点「申请公开」，
        由本班老师或管理员审核；被驳回时这里会写明原因，改完可以重新申请。
      </p>

      <LoadBox
        loading={list.loading}
        error={list.error}
        empty={items.length === 0}
        emptyText="还没有成果，先去「成果」页发布一条吧"
        onRetry={list.reload}
      >
        <div className="v2hub-list">
          {items.map((s) => {
            const requestableOne = canRequestPublic(s.public_request);
            const rejectNote = rejectNoteToShow(s.public_request, s.public_request_note);
            return (
              <div className="v2hub-list-row" key={s.id}>
                <Checkbox
                  checked={selected.includes(s.id)}
                  disabled={!requestableOne}
                  onChange={(e) => toggle(s.id, e.target.checked)}
                />
                <strong>{asText(s.title)}</strong>
                <Tag color={publicRequestColor(s.public_request)}>
                  {publicRequestLabel(s.public_request)}
                </Tag>
                {canCancelPublicRequest(s.public_request) ? (
                  <Button size="small" disabled={busy} onClick={() => void withdraw(s.id)}>
                    撤回申请
                  </Button>
                ) : null}
                {requestableOne ? (
                  <Button
                    size="small"
                    onClick={() => {
                      setSelected([s.id]);
                      setNoteOpen(true);
                    }}
                  >
                    {s.public_request === 'rejected' ? '重新申请' : '申请公开'}
                  </Button>
                ) : null}
                <span className="meta">{fmtDay(s.created_at ?? s.published_at)}</span>
                {rejectNote ? (
                  <div className="meta" style={{ width: '100%', color: 'var(--rp-danger)' }}>
                    驳回原因：{rejectNote}
                  </div>
                ) : null}
              </div>
            );
          })}
        </div>
      </LoadBox>

      <Modal
        title="申请公开"
        open={noteOpen}
        onCancel={() => {
          setNoteOpen(false);
          setNote('');
        }}
        onOk={() => void submitRequest(selected, note)}
        okText="提交申请"
        confirmLoading={busy}
        destroyOnClose
      >
        <p className="meta">
          申请后由本班老师或管理员审核。通过后成果会按审核人指定的范围公开；
          未通过时原因会显示在「我的成果」里。
        </p>
        <Checkbox
          checked={selected.length > 0 && selected.length === requestable.length}
          indeterminate={selected.length > 0 && selected.length < requestable.length}
          onChange={(e) => setSelected(e.target.checked ? requestable.map((s) => s.id) : [])}
        >
          全部可申请的成果（{requestable.length} 条）
        </Checkbox>
        <div style={{ marginTop: 12 }}>
          <Input.TextArea
            rows={3}
            maxLength={500}
            showCount
            placeholder="申请说明（选填）：为什么想公开这条成果"
            value={note}
            onChange={(e) => setNote(e.target.value)}
          />
        </div>
      </Modal>
    </Panel>
  );
}
