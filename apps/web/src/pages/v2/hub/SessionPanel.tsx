import { Button, Checkbox, Drawer, Input, InputNumber, Modal, Select, Space, Steps, Table, Tag, Alert } from 'antd';
import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { OfflineBar } from '../../../components/OfflineQueue';
import { ApiError } from '../../../lib/http';
import { offlineAdd } from '../../../services/offline-queue';
import { collectPhotoKeys, deletePhotos, photoStats, putPhoto } from '../../../services/offline-photos';
import { safetyCheckApi, suiteApi, type SafetyCheckItem, type SuiteRow } from '../../../services/suite';
import { equipmentApi, equipmentLoanApi, type EquipmentOption, type LoanItem } from '../../../services/equipment';
import { LoadBox, Panel, StatCard, asList, asText, fmtDay, notifyErr, notifyOk, useLoader } from './HubCommon';
import { getUser } from '../../../stores/session';

/**
 * 灵感 1 · 一单到底：实验会话
 *
 * 预约通过后系统自动开卡，学生在这里签到 → 补内容 → 结束归档。
 * 这条链路是"事务线接成长线"的接口：预约不再是终点，而是成长证据链的起点。
 *
 * V2.2 追加：
 *  - H2 现场证据：签到可带文字备注 + 现场照片（最多 10 张）；
 *  - H4 弱网现场模式：签到与现场记录断网时本地暂存，恢复后自动补传，顶部显示待补传条数。
 */

const STATUS_META: Record<string, { label: string; color: string }> = {
  planned: { label: '待签到', color: 'blue' },
  in_progress: { label: '进行中', color: 'gold' },
  completed: { label: '已完成', color: 'cyan' },
  archived: { label: '已归档', color: 'green' },
  cancelled: { label: '已取消', color: 'default' },
};

function isNetworkError(e: unknown) {
  return e instanceof ApiError && e.httpStatus === 0;
}

export function SessionPanel() {
  const role = getUser()?.role ?? 'student';
  const isStaff = role === 'admin' || role === 'teacher';
  // 支持 ?status=planned 直达「待签到」——教师最常问的是「今天谁还没签到」，
  // 而列表按日期倒序排，待签到的常常落在第二页，翻页才能找到。
  const [params, setParams] = useSearchParams();
  const list = useLoader(() => suiteApi.sessions(), []);
  /** V2.4 · 安全检查未完成的会话：现场没做完安全确认的卡点。 */
  const safetyPending = useLoader(
    () => (isStaff ? safetyCheckApi.pending(50) : Promise.resolve({ items: [] })),
    [isStaff],
  );
  const [status, setStatus] = useState<string | undefined>(
    () => params.get('status') ?? undefined,
  );
  const filtered = useLoader(
    () => suiteApi.sessions(status ? { status } : {}),
    [status],
  );
  const [active, setActive] = useState<string | null>(null);
  const [checkinOpen, setCheckinOpen] = useState(false);
  const [checkinToken, setCheckinToken] = useState('');
  const [checkinNote, setCheckinNote] = useState('');
  const [images, setImages] = useState<{ key: string; url: string }[]>([]);
  const [offlineMode, setOfflineMode] = useState(false);
  /** 该会话已暂存本机、尚未随签到补传的照片数。 */
  const [stagedPhotos, setStagedPhotos] = useState(0);
  const [uploading, setUploading] = useState(false);
  const [busy, setBusy] = useState(false);
  // V2.4 安全检查：签到前逐项确认，阻断项没做完不让签到
  const [checks, setChecks] = useState<SafetyCheckItem[]>([]);
  const [checksLoading, setChecksLoading] = useState(false);

  /** 签到弹窗打开时同步「本机暂存照片数」，选图/补传后也会自动刷新。 */
  useEffect(() => {
    if (!checkinOpen || !active) return;
    const sessionId = active;
    const sync = () => {
      void photoStats(sessionId)
        .then((s) => setStagedPhotos(s.count))
        .catch(() => setStagedPhotos(0));
    };
    sync();
    window.addEventListener('offline-photo-change', sync);
    return () => window.removeEventListener('offline-photo-change', sync);
  }, [checkinOpen, active]);

  const items = asList<SuiteRow>(filtered.data?.items);
  const stats = {
    total: items.length,
    planned: items.filter((x) => asText(x.status) === 'planned').length,
    doing: items.filter((x) => asText(x.status) === 'in_progress').length,
    done: items.filter((x) => ['completed', 'archived'].includes(asText(x.status))).length,
  };

  function resetCheckin() {
    setCheckinOpen(false);
    setCheckinToken('');
    setCheckinNote('');
    setImages([]);
    setOfflineMode(false);
    setChecks([]);
  }

  /** 打开签到弹窗时拉取该会话的安全检查清单。 */
  async function loadChecks(sessionId: string) {
    setChecksLoading(true);
    try {
      const r = await safetyCheckApi.session(sessionId);
      setChecks(r.items ?? []);
    } catch {
      // 清单拉不到不该挡住签到——现场网络不稳是常态，检查项可以事后补
      setChecks([]);
    } finally {
      setChecksLoading(false);
    }
  }

  /** 逐项打勾后立即提交，避免学生离开时丢勾选。 */
  async function toggleCheck(item: SafetyCheckItem, checked: boolean) {
    const sessionId = active;
    if (!sessionId) return;
    setChecks((prev) => prev.map((x) => (x.key === item.key ? { ...x, checked } : x)));
    try {
      const r = await safetyCheckApi.confirm(sessionId, [{ key: item.key, checked }]);
      setChecks(r.items ?? []);
    } catch (e) {
      setChecks((prev) => prev.map((x) => (x.key === item.key ? { ...x, checked: !checked } : x)));
      notifyErr(e instanceof Error ? e.message : '安全检查提交失败');
    }
  }

  /** 阻断项是否全部确认。 */
  function blockingPending() {
    return checks.filter((x) => x.blocking && !x.checked).length;
  }

  async function onPickImages(e: React.ChangeEvent<HTMLInputElement>) {
    if (!active) return;
    const sessionId = active;
    const picked = Array.from(e.target.files ?? []).slice(0, 10 - images.length);
    e.target.value = '';
    if (!picked.length) return;
    // 弱网/离线时只写本机，不碰网络；照片会随签到一起补传入档。
    const offline = offlineMode || !navigator.onLine;
    setUploading(true);
    try {
      if (!offline) {
        // 先把之前离线暂存的照片补上来，否则它们永远没有机会进签到记录
        try {
          const pending = await collectPhotoKeys(sessionId);
          if (pending.keys.length) {
            setImages((prev) => [
              ...prev,
              ...pending.keys.map((key) => ({ key, url: '' })),
            ].slice(0, 10));
          }
          for (const m of pending.failed) notifyErr(m);
        } catch (err) {
          notifyErr(`暂存的现场照片还没传上去：${err instanceof Error ? err.message : '请联网后重试'}`);
        }
      }
      for (const file of picked) {
        if (!file.type.startsWith('image/')) {
          notifyErr(`${file.name} 不是图片，已跳过`);
          continue;
        }
        if (offline) {
          const r = await putPhoto(file, sessionId);
          if (r.ok) {
            notifyOk(`${file.name} 已存本机，联网后随签到自动补传`);
          } else {
            notifyErr(`${file.name} 暂存失败：${r.reason ?? '本机存储不可用'}`);
          }
          continue;
        }
        try {
          const r = await suiteApi.uploadCheckinImage(sessionId, file);
          setImages((prev) => [...prev, { key: r.key, url: r.url }]);
        } catch (err) {
          notifyErr(`${file.name} 上传失败：${err instanceof Error ? err.message : '请联网后重试'}`);
        }
      }
    } finally {
      setUploading(false);
    }
  }

  async function doCheckin() {
    if (!active) return;
    const sessionId = active;
    if (!checkinToken.trim()) {
      notifyErr('请输入现场签到码');
      return;
    }
    // 安全检查是签到的前置条件：阻断项没做完就不让签到。
    // 这是整套功能存在的意义——不然它只是一个可跳过的表单。
    const pending = blockingPending();
    if (pending > 0) {
      notifyErr(`还有 ${pending} 项安全检查未确认，完成后才能签到`);
      return;
    }
    const body = {
      checkin_token: checkinToken.trim(),
      checkin_note: checkinNote.trim(),
      checkin_images: images.map((x) => x.key),
    };
    const label = `现场签到 · ${checkinToken.trim().slice(0, 6)}…`;
    const queue = () => offlineAdd({
      kind: 'checkin',
      label,
      path: `/v2-ext/suite/sessions/${sessionId}/checkin`,
      // 补传队列靠这个 id 找到该会话的暂存照片，先传照片再提交签到
      session_id: sessionId,
      body: { ...body, offline_merged: true },
    });

    if (offlineMode || !navigator.onLine) {
      queue();
      notifyOk('已本地暂存签到，联网后会自动补传');
      resetCheckin();
      return;
    }

    setBusy(true);
    try {
      // 在线签到同样要先补传暂存照片：后端签到是覆盖 checkin_images，
      // 先签到再传照片的话，照片永远进不了档。
      let imageKeys = images.map((x) => x.key);
      let photoIds: string[] = [];
      try {
        const collected = await collectPhotoKeys(sessionId);
        photoIds = collected.ids;
        imageKeys = [...new Set([...imageKeys, ...collected.keys])];
        for (const m of collected.failed) notifyErr(m);
      } catch (err) {
        if (isNetworkError(err)) {
          queue();
          notifyOk('网络不可用，签到与照片已本地暂存，恢复后自动补传');
          resetCheckin();
          return;
        }
        notifyErr(`暂存照片补传失败：${err instanceof Error ? err.message : '请稍后重试'}`);
      }
      await suiteApi.checkinWithEvidence(sessionId, {
        ...body,
        checkin_images: imageKeys,
        offline_merged: false,
      });
      if (photoIds.length) await deletePhotos(photoIds);
      notifyOk('签到成功，实验进行中');
      resetCheckin();
      filtered.reload();
      list.reload();
    } catch (e) {
      if (isNetworkError(e)) {
        queue();
        notifyOk('网络不可用，签到已本地暂存，恢复后自动补传');
        resetCheckin();
      } else {
        notifyErr(e instanceof Error ? e.message : '签到失败');
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="v2hub-stack">
      <OfflineBar />

      <div className="v2hub-stats v2hub-stats--4">
        <StatCard label="实验会话" value={stats.total} hint="由预约自动开卡" tone="blue" />
        <StatCard label="待签到" value={stats.planned} hint="到场扫码即可开始" tone="gold" />
        <StatCard label="进行中" value={stats.doing} hint="正在采集证据" tone="purple" />
        <StatCard label="已归档" value={stats.done} hint="已进入成长档案" tone="green" />
        {isStaff ? (
          <StatCard
            label="安全待确认"
            value={asList<SuiteRow>(safetyPending.data?.items).length}
            hint="现场未做完安全检查"
            tone="red"
          />
        ) : null}
      </div>

      <Panel
        title="实验会话"
        extra={
          <Space wrap>
            <Select
              allowClear
              placeholder="按状态筛选"
              style={{ width: 140 }}
              value={status}
              onChange={(v) => {
                setStatus(v);
                const next = new URLSearchParams(params);
                if (v) next.set('status', v);
                else next.delete('status');
                setParams(next, { replace: true });
              }}
              options={Object.entries(STATUS_META).map(([k, v]) => ({ value: k, label: v.label }))}
            />
            <Button size="small" onClick={filtered.reload}>刷新</Button>
          </Space>
        }
      >
        <div className="suite-note">
          预约一旦通过，系统会自动开一个实验会话：<strong>扫码签到 → 写随手记与方案 → 结束归档进课题档案</strong>。
          签到码由现场教师提供；签到时可以补文字备注与现场照片。
        </div>
        <LoadBox
          loading={filtered.loading}
          error={filtered.error}
          empty={items.length === 0}
          emptyText="还没有实验会话。预约被批准后会自动出现在这里。"
          onRetry={filtered.reload}
        >
          <Table
            size="small"
            rowKey="id"
            pagination={{ pageSize: 10, showSizeChanger: false }}
            dataSource={items}
            columns={[
              { title: '日期', dataIndex: 'session_date', width: 110, render: (v: string) => asText(v).slice(0, 10) },
              { title: '学生', dataIndex: 'student_name', width: 110 },
              { title: '班级', dataIndex: 'class_name', width: 110, render: (v: string) => v || '—' },
              { title: '实验室', dataIndex: 'lab_name', width: 140, render: (v: string) => v || '—' },
              {
                title: '状态', dataIndex: 'status', width: 100,
                render: (v: string) => {
                  const m = STATUS_META[asText(v)] ?? { label: asText(v), color: 'default' };
                  return <Tag color={m.color}>{m.label}</Tag>;
                },
              },
              {
                title: '现场证据', key: 'evidence_count', width: 100,
                render: (_: unknown, r: SuiteRow) => {
                  const imgs = Array.isArray(r.checkin_images) ? r.checkin_images.length : 0;
                  return (
                    <Space size={2}>
                      <span>{Number(r.evidence_count ?? 0)} 条</span>
                      {imgs > 0 ? <Tag color="purple">{imgs} 图</Tag> : null}
                      {r.offline_merged ? <Tag color="orange">补传</Tag> : null}
                    </Space>
                  );
                },
              },
              {
                title: '操作', key: 'op', width: 150,
                render: (_: unknown, r: SuiteRow) => (
                  <Space size={4}>
                    <Button size="small" type="link" onClick={() => setActive(asText(r.id))}>详情</Button>
                    {asText(r.status) === 'planned' ? (
                      <Button
                        size="small"
                        type="link"
                        onClick={() => {
                          setActive(asText(r.id));
                          setCheckinOpen(true);
                          void loadChecks(asText(r.id));
                        }}
                      >
                        签到
                      </Button>
                    ) : null}
                  </Space>
                ),
              },
            ]}
          />
        </LoadBox>
      </Panel>

      {isStaff ? (
        <Panel title="安全检查未完成的会话" extra={<Button size="small" onClick={safetyPending.reload}>刷新</Button>}>
          <LoadBox
            loading={safetyPending.loading}
            error={safetyPending.error}
            empty={asList<SuiteRow>(safetyPending.data?.items).length === 0}
            emptyText="没有卡住的安全检查。实验现场都完成了逐项确认。"
            onRetry={safetyPending.reload}
          >
            <Table
              size="small"
              rowKey="session_id"
              pagination={{ pageSize: 8, showSizeChanger: false }}
              dataSource={asList<SuiteRow>(safetyPending.data?.items)}
              columns={[
                { title: '日期', dataIndex: 'session_date', width: 110, render: (v: string) => asText(v).slice(0, 10) },
                { title: '学生', dataIndex: 'student_name', width: 110 },
                { title: '班级', dataIndex: 'class_name', width: 110, render: (v: string) => v || '—' },
                { title: '实验室', dataIndex: 'lab_name', width: 140, render: (v: string) => v || '—' },
                {
                  title: '操作', key: 'op', width: 100,
                  render: (_: unknown, r: SuiteRow) => (
                    <Button size="small" type="link" onClick={() => setActive(asText(r.session_id))}>
                      去处理
                    </Button>
                  ),
                },
              ]}
            />
          </LoadBox>
        </Panel>
      ) : null}

      <SessionDrawer id={active} onClose={() => setActive(null)} onChanged={() => { filtered.reload(); list.reload(); }} />

      <Modal
        title="扫码签到（可补现场证据）"
        open={checkinOpen}
        onCancel={resetCheckin}
        onOk={() => void doCheckin()}
        confirmLoading={busy}
        okText="确认签到"
        okButtonProps={{ disabled: blockingPending() > 0 }}
        destroyOnClose
      >
        <div className="v2hub-form">
          {checks.length > 0 ? (
            <div style={{ marginBottom: 12 }}>
              <Alert
                type={blockingPending() > 0 ? 'warning' : 'success'}
                showIcon
                message={
                  blockingPending() > 0
                    ? `实验前安全检查：还有 ${blockingPending()} 项必须确认`
                    : '实验前安全检查：已全部确认'
                }
                description="带「必须」标记的项目未确认前无法签到；这是动手确认，不是知情告知。"
              />
              <div style={{ marginTop: 8, maxHeight: 260, overflow: 'auto' }}>
                {checks.map((item) => (
                  <div
                    key={item.key}
                    style={{
                      display: 'flex',
                      gap: 8,
                      alignItems: 'flex-start',
                      padding: '6px 0',
                      borderBottom: '1px solid rgba(127,127,127,.12)',
                    }}
                  >
                    <Checkbox
                      checked={item.checked}
                      onChange={(e) => void toggleCheck(item, e.target.checked)}
                    />
                    <div style={{ flex: 1 }}>
                      <div>
                        {item.label}
                        {item.blocking ? (
                          <Tag color="red" style={{ marginLeft: 6 }}>
                            必须
                          </Tag>
                        ) : null}
                      </div>
                      {item.hint ? <div className="meta">{item.hint}</div> : null}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ) : null}
          {checksLoading ? <div className="meta">正在读取安全检查清单…</div> : null}
          <label>现场签到码</label>
          <Input
            value={checkinToken}
            onChange={(e) => setCheckinToken(e.target.value)}
            placeholder="教师现场提供的签到码"
            maxLength={64}
          />
          <label style={{ marginTop: 10 }}>现场文字备注（选填）</label>
          <Input.TextArea
            rows={3}
            maxLength={2000}
            showCount
            placeholder="例如：到场人数、仪器状态、临时调整的实验步骤"
            value={checkinNote}
            onChange={(e) => setCheckinNote(e.target.value)}
          />
          <label style={{ marginTop: 10 }}>现场照片（选填，最多 10 张；弱网时先存本机，联网后随签到自动补传）</label>
          <Space wrap>
            <input
              type="file"
              accept="image/*"
              multiple
              onChange={(e) => void onPickImages(e)}
              disabled={uploading || images.length >= 10}
            />
            {uploading ? <span className="meta">上传中…</span> : null}
          </Space>
          {images.length > 0 ? (
            <div className="meta" style={{ marginTop: 6 }}>已上传 {images.length} 张，签到提交后会一并入档。</div>
          ) : null}
          {stagedPhotos > 0 ? (
            <div className="meta" style={{ marginTop: 6, color: 'var(--rp-warn)' }}>
              本机暂存 {stagedPhotos} 张现场照片，联网后会先上传、再随签到一起入档。
            </div>
          ) : null}
          <Checkbox
            style={{ marginTop: 10 }}
            checked={offlineMode}
            onChange={(e) => setOfflineMode(e.target.checked)}
          >
            弱网现场模式：签到与现场照片先存本机，恢复网络后自动补传
          </Checkbox>
          {!navigator.onLine ? (
            <Alert type="warning" showIcon style={{ marginTop: 8 }} message="当前离线，签到将自动本地暂存" />
          ) : null}
        </div>
      </Modal>
    </div>
  );
}

/** 现场照片用 blob URL 渲染，保证带上登录态，不走匿名可访问的公开地址。 */
function CheckinPhoto({ k }: { k: string }) {
  const [url, setUrl] = useState('');
  useEffect(() => {
    let alive = true;
    let objectUrl = '';
    void suiteApi.checkinImageBlob(k)
      .then((u) => {
        if (alive) {
          objectUrl = u;
          setUrl(u);
        } else {
          URL.revokeObjectURL(u);
        }
      })
      .catch(() => undefined);
    return () => {
      alive = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [k]);
  return url
    ? <img src={url} alt="现场照片" style={{ width: 96, height: 96, objectFit: 'cover', borderRadius: 6 }} />
    : <div className="meta" style={{ width: 96, height: 96, display: 'grid', placeItems: 'center' }}>加载中…</div>;
}

function SessionDrawer(props: { id: string | null; onClose: () => void; onChanged: () => void }) {
  const detail = useLoader(
    () => (props.id ? suiteApi.session(props.id) : Promise.resolve(null)),
    [props.id],
  );
  const [conclusion, setConclusion] = useState('');
  const [evidenceTitle, setEvidenceTitle] = useState('');
  const [evidenceType, setEvidenceType] = useState('note');
  const [busy, setBusy] = useState(false);
  // V2.4 器材领用
  const [labOptions, setLabOptions] = useState<EquipmentOption[]>([]);
  const [picked, setPicked] = useState<Record<string, number>>({});
  const [loans, setLoans] = useState<LoanItem[]>([]);

  const s = detail.data?.session;
  const evidence = asList<SuiteRow>(detail.data?.evidence);
  const checkinNote = typeof s?.checkin_note === 'string' ? (s.checkin_note as string) : '';
  const imageKeys = Array.isArray(s?.checkin_images)
    ? (s.checkin_images as unknown[]).map(String).filter(Boolean)
    : [];

  async function complete() {
    if (!props.id) return;
    setBusy(true);
    try {
      await suiteApi.completeSession(props.id, { conclusion });
      notifyOk('会话已归档，档案已写入课题');
      setConclusion('');
      props.onChanged();
      detail.reload();
    } catch (e) {
      notifyErr(e instanceof Error ? e.message : '归档失败');
    } finally {
      setBusy(false);
    }
  }

  async function addEvidence() {
    if (!props.id) return;
    if (!evidenceTitle.trim()) {
      notifyErr('请填写证据标题');
      return;
    }
    const body = { evidence_type: evidenceType, title: evidenceTitle.trim() };
    const queue = () => offlineAdd({
      kind: 'evidence',
      label: `现场记录 · ${body.title.slice(0, 20)}`,
      path: `/v2-ext/suite/sessions/${props.id}/evidence`,
      body,
    });
    if (!navigator.onLine) {
      queue();
      notifyOk('当前离线，现场记录已暂存，联网后自动补传');
      setEvidenceTitle('');
      return;
    }
    setBusy(true);
    try {
      await suiteApi.attachEvidence(props.id, body);
      notifyOk('证据已挂到会话');
      setEvidenceTitle('');
      detail.reload();
      props.onChanged();
    } catch (e) {
      if (isNetworkError(e)) {
        queue();
        notifyOk('网络不可用，现场记录已暂存，恢复后自动补传');
        setEvidenceTitle('');
      } else {
        notifyErr(e instanceof Error ? e.message : '挂载失败');
      }
    } finally {
      setBusy(false);
    }
  }

  // V2.4：打开抽屉时加载该实验室可领用的器材与本人领用单
  const labId = asText(s?.lab_id);
  useEffect(() => {
    let alive = true;
    if (!labId) {
      setLabOptions([]);
      return () => { alive = false; };
    }
    void equipmentApi.options(labId)
      .then((r) => { if (alive) setLabOptions(r.items ?? []); })
      .catch(() => { if (alive) setLabOptions([]); });
    void equipmentLoanApi.list({ status: 'borrowed' })
      .then((r) => { if (alive) setLoans(r.items ?? []); })
      .catch(() => { if (alive) setLoans([]); });
    return () => { alive = false; };
  }, [labId, detail.data?.session?.created_at]);

  async function borrowPicked() {
    const entries = Object.entries(picked).filter(([, n]) => n > 0);
    if (!entries.length) {
      notifyErr('请先选择要领用的器材');
      return;
    }
    setBusy(true);
    try {
      for (const [linkId, n] of entries) {
        const opt = labOptions.find((o) => o.link_id === linkId);
        await equipmentLoanApi.borrow({
          equipment_lab_id: linkId,
          lab_id: labId,
          session_id: props.id ?? undefined,
          quantity: n,
          unit: '件',
        });
        if (opt) notifyOk(`已领用 ${opt.name} × ${n}`);
      }
      setPicked({});
      const r = await equipmentLoanApi.list({ status: 'borrowed' });
      setLoans(r.items ?? []);
    } catch (e) {
      notifyErr(e instanceof Error ? e.message : '领用失败');
    } finally {
      setBusy(false);
    }
  }

  const steps = [
    { title: '待签到' },
    { title: '进行中' },
    { title: '已归档' },
  ];
  const stepIndex = asText(s?.status) === 'planned' ? 0 : asText(s?.status) === 'in_progress' ? 1 : 2;

  return (
    <Drawer
      title="实验会话详情"
      open={props.id !== null}
      onClose={props.onClose}
      width={560}
      destroyOnClose
    >
      <LoadBox loading={detail.loading} error={detail.error} onRetry={detail.reload}>
        {s ? (
          <div className="v2hub-stack">
            <Steps current={stepIndex} items={steps} size="small" />
            <div className="v2hub-kv">
              <span>学生</span><strong>{asText(s.student_name)}</strong>
              <span>班级</span><strong>{asText(s.class_name) || '—'}</strong>
              <span>实验室</span><strong>{asText(s.lab_name) || '—'}</strong>
              <span>实验日期</span><strong>{asText(s.session_date).slice(0, 10)}</strong>
              <span>签到时间</span><strong>{asText(s.checked_in_at) ? fmtDay(s.checked_in_at) : '未签到'}</strong>
              <span>归档时间</span><strong>{asText(s.completed_at) ? fmtDay(s.completed_at) : '未归档'}</strong>
            </div>

            {checkinNote || imageKeys.length > 0 ? (
              <Panel title="现场证据">
                {checkinNote ? <div className="suite-note">{checkinNote}</div> : null}
                {imageKeys.length > 0 ? (
                  <Space wrap style={{ marginTop: 8 }}>
                    {imageKeys.map((k) => <CheckinPhoto key={k} k={k} />)}
                  </Space>
                ) : null}
                {s.offline_merged ? <Tag color="orange">由弱网现场模式补传合并</Tag> : null}
              </Panel>
            ) : null}

            {['planned', 'in_progress'].includes(asText(s.status)) ? (
              <Panel title="领用器材">
                <div className="suite-note" style={{ marginBottom: 8 }}>
                  签到后领用本次实验要用的器材；实验结束请在「实验室看板 → 器材领用单」登记归还，
                  损坏或缺失要如实登记，损耗才会进实验室台账。
                </div>
                {labOptions.length === 0 ? (
                  <div className="meta">该实验室暂无可领用器材。</div>
                ) : (
                  <>
                    <Table
                      size="small"
                      rowKey="link_id"
                      pagination={false}
                      dataSource={labOptions}
                      columns={[
                        { title: '器材', dataIndex: 'name' },
                        { title: '可用', dataIndex: 'quantity', width: 70 },
                        {
                          title: '领用数量', key: 'qty', width: 120,
                          render: (_: unknown, r: EquipmentOption) => (
                            <InputNumber
                              size="small"
                              min={0}
                              max={r.quantity}
                              value={picked[r.link_id] ?? 0}
                              onChange={(n: number | null) =>
                                setPicked((prev) => ({ ...prev, [r.link_id]: Number(n ?? 0) }))
                              }
                            />
                          ),
                        },
                      ]}
                    />
                    <Button
                      type="primary"
                      style={{ marginTop: 10 }}
                      loading={busy}
                      onClick={() => void borrowPicked()}
                    >
                      确认领用
                    </Button>
                  </>
                )}
                {loans.length > 0 ? (
                  <div style={{ marginTop: 12 }}>
                    <div className="meta" style={{ marginBottom: 4 }}>当前借用中：</div>
                    {loans.map((l) => (
                      <div key={l.id} className="v2hub-list-row">
                        <strong>{l.name_snapshot}</strong>
                        <span className="meta">
                          {l.quantity} {l.unit} · {l.lab_name ?? '—'} · {l.borrower_name ?? '—'}
                          {l.is_overdue ? ' · 超期未还' : ''}
                        </span>
                      </div>
                    ))}
                  </div>
                ) : null}
              </Panel>
            ) : null}

            <Panel title="挂证据">
              <Space wrap style={{ marginBottom: 10 }}>
                <Select
                  value={evidenceType}
                  style={{ width: 130 }}
                  onChange={setEvidenceType}
                  options={[
                    { value: 'note', label: '教师批注' },
                    { value: 'record', label: '实验档案' },
                    { value: 'quick', label: '随手记' },
                    { value: 'attachment', label: '现场照片' },
                    { value: 'assessment', label: '评价' },
                  ]}
                />
                <Input
                  value={evidenceTitle}
                  style={{ width: 260 }}
                  placeholder="证据标题，如：第 3 次重复实验数据"
                  onChange={(e) => setEvidenceTitle(e.target.value)}
                  maxLength={200}
                />
                <Button type="primary" loading={busy} onClick={() => void addEvidence()}>挂载</Button>
              </Space>
              <div className="meta" style={{ marginBottom: 8 }}>
                断网时这里写的现场记录会先存本机，恢复网络后自动补传。
              </div>
              {evidence.length === 0 ? (
                <div className="meta">还没有挂任何证据。随手记、实验方案、现场照片都可以挂上来。</div>
              ) : (
                <div className="v2hub-list">
                  {evidence.map((e) => (
                    <div className="v2hub-list-row" key={asText(e.id)}>
                      <Tag color="blue">{asText(e.evidence_type)}</Tag>
                      <strong>{asText(e.title)}</strong>
                      <span className="meta">{asText(e.created_by_name) || '—'} · {fmtDay(e.created_at)}</span>
                    </div>
                  ))}
                </div>
              )}
            </Panel>

            {['planned', 'in_progress'].includes(asText(s.status)) ? (
              <Panel title="结束并归档">
                <Input.TextArea
                  rows={4}
                  value={conclusion}
                  onChange={(e) => setConclusion(e.target.value)}
                  placeholder="这次实验得到了什么？哪怕是失败，也要写清楚「为什么失败」——这是最有价值的部分。"
                  maxLength={2000}
                />
                <Button
                  type="primary"
                  danger
                  style={{ marginTop: 10 }}
                  loading={busy}
                  onClick={() => void complete()}
                >
                  结束会话并归档进课题档案
                </Button>
              </Panel>
            ) : null}

            {asText(s.conclusion) ? (
              <Panel title="归档结论">
                <div className="suite-note">{asText(s.conclusion)}</div>
              </Panel>
            ) : null}
          </div>
        ) : null}
      </LoadBox>
    </Drawer>
  );
}
