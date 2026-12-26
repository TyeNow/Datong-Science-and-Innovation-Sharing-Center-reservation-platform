import type { CheckboxChangeEvent } from 'antd/es/checkbox';
import { Alert, AutoComplete, Button, Checkbox, Form, Input, InputNumber, Modal, Select, Space, Table, Tabs, Tag, Tooltip, Upload, message } from 'antd';
import { useEffect, useState } from 'react';
import { equipmentApi, type CategoryOption, type EquipmentItem, type ImportResult } from '../services/equipment';
import { labsApi } from '../services/resources';
import { safetyCheckApi } from '../services/suite';
import type { Lab } from '../types/api';

/**
 * V2.2 · 实验室编辑弹窗
 *
 * 三个页签：
 *  - 基本信息：名称、容量、学科、学段、指导老师（E5 完整编辑弹窗）
 *  - 器材：该实验室挂接的器材清单、增删改、Excel 模板下载 / 导出 / 批量导入
 *    （B1i 入口放实验室弹窗页签，B3a 两处分离）
 *  - 安全检查（V2.4）：按危险标签自动生成的检查项，管理员可改文案、调阻断与否、停用
 */

const STAGES = ['初中', '高中'];
const SUBJECTS = ['化学', '物理', '生物', '信息', '工程', '综合'];
const TEACHERS = ['陈方睿', '肖瀚', '王增瑶', '余莉', '王赛兰'];

export function LabEditModal(props: {
  open: boolean;
  lab: Lab | null;
  onClose: () => void;
  onOk: () => void;
}) {
  const { open, lab } = props;
  const [form] = Form.useForm();
  const [saving, setSaving] = useState(false);
  const [items, setItems] = useState<EquipmentItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [importing, setImporting] = useState(false);
  const [importResult, setImportResult] = useState<ImportResult | null>(null);
  const [editRow, setEditRow] = useState<{ id: string; name: string; quantity: number; status: string; category: string } | null>(null);
  const [categoryOptions, setCategoryOptions] = useState<CategoryOption[]>([]);
  // V2.4 安全检查项
  const [checkItems, setCheckItems] = useState<
    Array<{
      key: string;
      label: string;
      hint: string;
      hazard: string;
      blocking: boolean;
      active: boolean;
      /** V2.4 修复：该实验室当前危险标签下必须存在的项，不允许停用 */
      mandatory?: boolean;
    }>
  >([]);
  const [checkLoading, setCheckLoading] = useState(false);
  const [checkSaving, setCheckSaving] = useState(false);

  useEffect(() => {
    if (!open || !lab) return;
    form.setFieldsValue({
      name: lab.name,
      capacity: lab.capacity ?? 40,
      subject: lab.subject ?? undefined,
      stage: lab.stage ?? undefined,
      advisor_name: lab.advisor_name ?? undefined,
    });
    setImportResult(null);
    void reload(lab.id);
    void loadChecks(lab.id);
    // 器材类别是受控枚举，选项从后端取，避免前端自己写一份口径
    if (categoryOptions.length === 0) {
      void equipmentApi.categoryOptions()
        .then((r) => setCategoryOptions(r.items ?? []))
        .catch(() => setCategoryOptions([]));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, lab]);

  async function reload(labId: string) {
    setLoading(true);
    try {
      const r = await equipmentApi.list(labId);
      setItems(r.items);
    } catch {
      setItems([]);
    } finally {
      setLoading(false);
    }
  }

  async function saveBasic() {
    if (!lab) return;
    const v = await form.validateFields();
    setSaving(true);
    try {
      await labsApi.patch(lab.id, {
        name: v.name,
        capacity: v.capacity,
        subject: v.subject,
        stage: v.stage,
        advisor_name: v.advisor_name,
      });
      message.success('实验室信息已保存');
      props.onOk();
    } catch {
      message.error('保存失败');
    } finally {
      setSaving(false);
    }
  }

  async function removeEquipment(id: string) {
    if (!lab) return;
    try {
      await equipmentApi.remove(id);
      message.success('器材已删除（历史使用率保留）');
      await reload(lab.id);
    } catch {
      message.error('删除失败');
    }
  }

  async function loadChecks(labId: string) {
    setCheckLoading(true);
    try {
      const r = await safetyCheckApi.labItems(labId);
      setCheckItems((r.items ?? []).map((x) => ({ ...x, active: true })));
    } catch {
      setCheckItems([]);
    } finally {
      setCheckLoading(false);
    }
  }

  async function saveChecks() {
    if (!lab) return;
    setCheckSaving(true);
    try {
      await safetyCheckApi.saveLabItems(
        lab.id,
        checkItems.map((x) => ({
          key: x.key,
          label: x.label,
          hint: x.hint,
          blocking: x.blocking,
          active: x.active,
        })),
      );
      message.success('安全检查项已保存');
      await loadChecks(lab.id);
    } catch (e) {
      message.error(e instanceof Error ? e.message : '保存失败');
    } finally {
      setCheckSaving(false);
    }
  }

  async function unlink(linkId: string) {
    if (!lab) return;
    try {
      await equipmentApi.unlink(linkId);
      message.success('已从该实验室解绑');
      await reload(lab.id);
    } catch {
      message.error('解绑失败');
    }
  }

  return (
    <Modal
      open={open}
      title={lab ? `编辑实验室 · ${lab.name}` : '编辑实验室'}
      width={880}
      footer={null}
      onCancel={props.onClose}
    >
      <Tabs
        items={[
          {
            key: 'basic',
            label: '基本信息',
            children: (
              <Form form={form} layout="vertical">
                <Form.Item name="name" label="实验室名称" rules={[{ required: true }]}>
                  <Input />
                </Form.Item>
                <Form.Item name="capacity" label="容量">
                  <InputNumber min={1} max={999} />
                </Form.Item>
                <Form.Item name="subject" label="学科">
                  <Select allowClear options={SUBJECTS.map((s) => ({ value: s, label: s }))} />
                </Form.Item>
                <Form.Item name="stage" label="学段">
                  <Select allowClear options={STAGES.map((s) => ({ value: s, label: s }))} />
                </Form.Item>
                <Form.Item
                  name="advisor_name"
                  label="指导老师"
                  extra="选择后，学生在申请实验的实验室下拉里会看到「（指导老师：姓名）」"
                >
                  <AutoComplete
                    options={TEACHERS.map((t) => ({ value: t }))}
                    placeholder="选择或输入其他姓名"
                    allowClear
                    filterOption={(input, option) => String(option?.value ?? '').includes(input)}
                  />
                </Form.Item>
                <Button type="primary" loading={saving} onClick={() => void saveBasic()}>
                  保存基本信息
                </Button>
              </Form>
            ),
          },
          {
            key: 'equipment',
            label: '器材',
            children: (
              <div>
                <Space wrap style={{ marginBottom: 12 }}>
                  <Button onClick={() => void equipmentApi.template()}>下载导入模板</Button>
                  <Button onClick={() => void equipmentApi.exportAll()}>导出当前清单</Button>
                  <Upload
                    accept=".xlsx"
                    showUploadList={false}
                    beforeUpload={(file) => {
                      void (async () => {
                        setImporting(true);
                        try {
                          const r = await equipmentApi.importFile(file);
                          setImportResult(r);
                          message.success(
                            `导入完成：新增 ${r.created}，修改 ${r.updated}，删除 ${r.deleted}，跳过 ${r.skipped.length}`,
                          );
                          if (lab) await reload(lab.id);
                        } catch (e) {
                          message.error(e instanceof Error ? e.message : '导入失败');
                        } finally {
                          setImporting(false);
                        }
                      })();
                      return false;
                    }}
                  >
                    <Button type="primary" loading={importing}>Excel 批量导入</Button>
                  </Upload>
                </Space>
                <p className="meta" style={{ marginBottom: 12 }}>
                  模板含「实验室 / 器材名称 / 编号 / 类别 / 数量 / 危险标签 / 状态 / 备注 / 操作」列；
                  操作填新增、修改或删除，可一张表跨多间实验室。单次最多 1000 行 / 10MB。
                  类别留空默认「通用器材」，填错会被跳过并在结果里回报原因。
                </p>
                {importResult && importResult.skipped.length > 0 ? (
                  <Alert
                    type="warning"
                    showIcon
                    style={{ marginBottom: 12 }}
                    message={`跳过 ${importResult.skipped.length} 行（其余已导入）`}
                    description={
                      <div style={{ maxHeight: 120, overflow: 'auto' }}>
                        {importResult.skipped.slice(0, 20).map((s) => (
                          <div key={`${s.row}-${s.reason}`}>第 {s.row} 行：{s.reason}</div>
                        ))}
                      </div>
                    }
                  />
                ) : null}
                <Table
                  rowKey="id"
                  size="small"
                  loading={loading}
                  dataSource={items}
                  pagination={false}
                  scroll={{ x: 720 }}
                  columns={[
                    { title: '器材', dataIndex: 'name', width: 160 },
                    { title: '编号', dataIndex: 'code', width: 110 },
                    {
                      title: '危险标签',
                      width: 180,
                      render: (_, r) =>
                        r.hazard_tags.length ? (
                          <Space size={4} wrap>
                            {r.hazard_tags.map((t) => (
                              <Tag color="red" key={t}>{t}</Tag>
                            ))}
                          </Space>
                        ) : (
                          <span className="meta">无</span>
                        ),
                    },
                    {
                      title: '挂接实验室',
                      render: (_, r) =>
                        r.labs.length ? (
                          <Space size={4} wrap>
                            {r.labs.map((l) => (
                              <Tag key={l.link_id}>
                                {l.lab_name} ×{l.quantity}
                                {l.lab_id === lab?.id ? (
                                  <a
                                    style={{ marginLeft: 4 }}
                                    onClick={() => void unlink(l.link_id)}
                                  >
                                    解绑
                                  </a>
                                ) : null}
                              </Tag>
                            ))}
                          </Space>
                        ) : (
                          <span className="meta">未挂接</span>
                        ),
                    },
                    {
                      title: '操作',
                      width: 130,
                      render: (_, r) => (
                        <Space size={4}>
                          <Button
                            size="small"
                            onClick={() =>
                              setEditRow({
                                id: r.id,
                                name: r.name,
                                category: r.category || 'general',
                                quantity: r.labs.find((l) => l.lab_id === lab?.id)?.quantity ?? 1,
                                status: r.labs.find((l) => l.lab_id === lab?.id)?.status ?? 'available',
                              })
                            }
                          >
                            编辑
                          </Button>
                          <Button size="small" danger onClick={() => void removeEquipment(r.id)}>
                            删除
                          </Button>
                        </Space>
                      ),
                    },
                  ]}
                />
                <Modal
                  open={Boolean(editRow)}
                  title="编辑器材"
                  okText="保存"
                  onCancel={() => setEditRow(null)}
                  onOk={async () => {
                    if (!editRow || !lab) return;
                    try {
                      await equipmentApi.save({
                        id: editRow.id,
                        name: editRow.name,
                        category: editRow.category,
                        lab_id: lab.id,
                        quantity: editRow.quantity,
                        status: editRow.status,
                      });
                      setEditRow(null);
                      await reload(lab.id);
                    } catch {
                      message.error('保存失败');
                    }
                  }}
                >
                  <Form layout="vertical">
                    <Form.Item label="器材名称">
                      <Input value={editRow?.name} onChange={(e) => setEditRow((p) => p && { ...p, name: e.target.value })} />
                    </Form.Item>
                    <Form.Item label="器材类别">
                      <Select
                        value={editRow?.category}
                        onChange={(v) => setEditRow((p) => p && { ...p, category: v })}
                        options={categoryOptions.map((c) => ({ value: c.key, label: c.label }))}
                        placeholder="选择类别"
                      />
                    </Form.Item>
                    <Form.Item label="该实验室数量">
                      <InputNumber
                        min={0}
                        value={editRow?.quantity}
                        onChange={(v) => setEditRow((p) => p && { ...p, quantity: v ?? 1 })}
                      />
                    </Form.Item>
                    <Form.Item label="状态">
                      <Select
                        value={editRow?.status}
                        onChange={(v) => setEditRow((p) => p && { ...p, status: v })}
                        options={[
                          { value: 'available', label: '可用' },
                          { value: 'maintenance', label: '维修' },
                          { value: 'disabled', label: '停用' },
                        ]}
                      />
                    </Form.Item>
                  </Form>
                </Modal>
              </div>
            ),
          },
          {
            key: 'safety',
            label: '安全检查',
            children: (
              <div>
                <Alert
                  type="info"
                  showIcon
                  style={{ marginBottom: 12 }}
                  message="实验前安全检查项"
                  description="清单按该实验室的危险标签自动生成。带「必须」的项目未确认前，学生无法签到、也无法把实验归档。可以改文案、取消阻断或停用某一项；停用只影响以后的实验，历史确认记录保留。灰显的项由当前危险标签决定，不能停用——要减少检查项，请先调整实验室的危险标签。"
                />
                {checkLoading ? (
                  <div className="meta">正在读取检查项…</div>
                ) : (
                  <Table
                    size="small"
                    rowKey="key"
                    pagination={false}
                    dataSource={checkItems}
                    columns={[
                      {
                        title: '检查项',
                        dataIndex: 'label',
                        render: (v: string, r: { hint: string }) => (
                          <div>
                            <div>{v}</div>
                            {r.hint ? <div className="meta">{r.hint}</div> : null}
                          </div>
                        ),
                      },
                      {
                        title: '必须',
                        dataIndex: 'blocking',
                        width: 90,
                        render: (v: boolean, r: { key: string; label: string; hint: string; hazard: string; blocking: boolean; active: boolean }) => (
                          <Checkbox
                            checked={v}
                            onChange={(e: CheckboxChangeEvent) =>
                              setCheckItems((prev) =>
                                prev.map((x) => (x.key === r.key ? { ...x, blocking: e.target.checked } : x)),
                              )
                            }
                          />
                        ),
                      },
                      {
                        title: '启用',
                        dataIndex: 'active',
                        width: 130,
                        render: (v: boolean, r: { key: string; mandatory?: boolean }) => (
                          <Tooltip
                            title={
                              r.mandatory
                                ? '该项由该实验室当前的危险标签决定，不能停用。要减少检查项，请先调整实验室的危险标签。'
                                : '停用只影响以后的实验，历史确认记录保留'
                            }
                          >
                            <Checkbox
                              checked={v}
                              disabled={r.mandatory === true}
                              onChange={(e: CheckboxChangeEvent) =>
                                setCheckItems((prev) =>
                                  prev.map((x) => (x.key === r.key ? { ...x, active: e.target.checked } : x)),
                                )
                              }
                            />
                          </Tooltip>
                        ),
                      },
                    ]}
                  />
                )}
                <Space style={{ marginTop: 12 }}>
                  <Button
                    type="primary"
                    loading={checkSaving}
                    onClick={() => void saveChecks()}
                  >
                    保存检查项
                  </Button>
                  <Button onClick={() => lab && void loadChecks(lab.id)}>重新读取清单</Button>
                </Space>
                <div className="meta" style={{ marginTop: 6 }}>
                  通用底线项（安全出口、灭火器、护目镜等）始终保留且不可停用；
                  危险标签改动后新增的专属项会在下次读取时自动补进清单。
                </div>
              </div>
            ),
          },
        ]}
      />
    </Modal>
  );
}
