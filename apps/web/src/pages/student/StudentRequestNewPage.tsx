import { Alert, Button, Checkbox, DatePicker, Form, Input, Modal, Select, Table, Tag, message } from 'antd';
import { useEffect, useMemo, useState } from 'react';
import { EmptyState } from '../../components/EmptyState';
import { SafetyNoticeContent } from '../../components/SafetyNotice';
import { StatusBadge } from '../../components/StatusBadge';
import { SAFETY_NOTICE_ACK, SAFETY_NOTICE_TITLE } from '../../constants/safety-notice';
import { newClientToken } from '../../lib/client-token';
import { ApiError } from '../../lib/http';
import { MISSING_REASON } from '../../lib/status';
import { equipmentApi, type EquipmentOption } from '../../services/equipment';
import { labsApi, periodsApi, requestsApi } from '../../services/resources';
import type { ExperimentRequest, Lab, Period } from '../../types/api';

const STAGES = ['初中', '高中'];
const SUBJECTS = ['化学', '物理', '生物'];

export function StudentRequestNewPage() {
  const [agreed, setAgreed] = useState(false);
  const [noticeOpen, setNoticeOpen] = useState(false);
  const [labs, setLabs] = useState<Lab[]>([]);
  const [periods, setPeriods] = useState<Period[]>([]);
  const [mine, setMine] = useState<ExperimentRequest[]>([]);
  const [options, setOptions] = useState<EquipmentOption[]>([]);
  const [optionsLoading, setOptionsLoading] = useState(false);
  const [stageFilter, setStageFilter] = useState<string>();
  const [subjectFilter, setSubjectFilter] = useState<string>();
  const [form] = Form.useForm();

  const watchedLabId = Form.useWatch('lab_id', form);
  const watchedLinks = Form.useWatch('equipment_link_ids', form) as string[] | undefined;

  async function load() {
    const [l, p, r] = await Promise.all([
      labsApi.list({ page: 1, limit: 100 }),
      periodsApi.list(),
      requestsApi.list({ page: 1, limit: 50 }),
    ]);
    setLabs(l.items);
    setPeriods(p);
    setMine(r.items);
  }

  useEffect(() => {
    void load().catch(() => message.error('加载失败'));
  }, []);

  // 选完实验室才加载该室器材；换实验室时清空已选，避免带着别室的器材提交
  useEffect(() => {
    if (!watchedLabId) {
      setOptions([]);
      return;
    }
    let alive = true;
    setOptionsLoading(true);
    void equipmentApi
      .options(watchedLabId)
      .then((res) => {
        if (!alive) return;
        setOptions(res.items);
        form.setFieldsValue({ equipment_link_ids: [], safety_ack: false });
      })
      .catch(() => {
        if (alive) setOptions([]);
      })
      .finally(() => {
        if (alive) setOptionsLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [watchedLabId, form]);

  const filteredLabs = useMemo(
    () =>
      labs.filter(
        (l) =>
          (!stageFilter || l.stage === stageFilter) &&
          (!subjectFilter || l.subject === subjectFilter),
      ),
    [labs, stageFilter, subjectFilter],
  );

  // 已选器材里是否含危险标签（含「需教师在场」也算需要确认）
  const selectedHazards = useMemo(() => {
    const picked = new Set(watchedLinks ?? []);
    return options
      .filter((o) => picked.has(o.link_id))
      .flatMap((o) => o.hazard_labels ?? []);
  }, [options, watchedLinks]);

  const selectedNames = useMemo(() => {
    const picked = new Set(watchedLinks ?? []);
    return options.filter((o) => picked.has(o.link_id)).map((o) => o.name);
  }, [options, watchedLinks]);

  return (
    <div className="stack">
      <h1 className="page-title">自主实验申请</h1>
      <div className="safety-notice-entry">
        <Checkbox checked={agreed} onChange={(e) => setAgreed(e.target.checked)}>
          我已阅读并同意
          <a
            href="#safety-notice"
            className="safety-notice-link"
            onClick={(e) => {
              e.preventDefault();
              e.stopPropagation();
              setNoticeOpen(true);
            }}
          >
            《实验室安全须知》
          </a>
          ，服从现场管理
        </Checkbox>
      </div>
      <Modal
        open={noticeOpen}
        title={SAFETY_NOTICE_TITLE}
        footer={null}
        width={720}
        onCancel={() => setNoticeOpen(false)}
      >
        <SafetyNoticeContent />
        <p className="safety-notice-ack">{SAFETY_NOTICE_ACK}</p>
        <div className="safety-notice-actions">
          <Button onClick={() => setNoticeOpen(false)}>返回</Button>
          <Button
            type="primary"
            onClick={() => {
              setAgreed(true);
              setNoticeOpen(false);
            }}
          >
            已阅读并同意
          </Button>
        </div>
      </Modal>
      <Form
        form={form}
        layout="vertical"
        onFinish={async (v) => {
          try {
            await requestsApi.create({
              lab_id: v.lab_id,
              date: v.date.format('YYYY-MM-DD'),
              period_ids: v.period_ids,
              title: v.title,
              description: `课题指导教师 ${v.advisor} 器材 ${selectedNames.join('、')}\n${v.description ?? ''}`,
              client_token: newClientToken(),
              equipment_link_ids: v.equipment_link_ids ?? [],
              safety_ack: Boolean(v.safety_ack),
            });
            form.resetFields();
            setOptions([]);
            await load();
          } catch (e) {
            message.error(e instanceof ApiError ? e.message : '提交失败');
          }
        }}
      >
        <Form.Item name="title" label="课题" rules={[{ required: true }]}>
          <Input />
        </Form.Item>
        <Form.Item name="advisor" label="课题指导教师" rules={[{ required: true }]}>
          <Input placeholder="本次课题的指导教师，与实验室指导老师可以不同" />
        </Form.Item>
        <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}>
          <Select
            allowClear
            placeholder="按学段筛选（选填）"
            style={{ width: 180 }}
            value={stageFilter}
            onChange={setStageFilter}
            options={STAGES.map((s) => ({ value: s, label: s }))}
          />
          <Select
            allowClear
            placeholder="按学科筛选（选填）"
            style={{ width: 180 }}
            value={subjectFilter}
            onChange={setSubjectFilter}
            options={SUBJECTS.map((s) => ({ value: s, label: s }))}
          />
        </div>
        <Form.Item
          name="lab_id"
          label="实验室"
          extra="括号中为该实验室的指导老师"
          rules={[{ required: true }]}
        >
          <Select
            showSearch
            optionFilterProp="label"
            options={filteredLabs.map((l) => ({
              value: l.id,
              label: `${l.room_code} ${l.display_name ?? l.name}`,
            }))}
          />
        </Form.Item>
        <Form.Item name="date" label="日期" rules={[{ required: true }]}>
          <DatePicker />
        </Form.Item>
        <Form.Item name="period_ids" label="节次" rules={[{ required: true }]}>
          <Select mode="multiple" options={periods.map((p) => ({ value: p.id, label: p.name }))} />
        </Form.Item>
        <Form.Item
          name="equipment_link_ids"
          label="器材（选填）"
          extra={watchedLabId ? '仅显示所选实验室可用的器材，可多选' : '请先选择实验室'}
        >
          <Select
            mode="multiple"
            allowClear
            loading={optionsLoading}
            disabled={!watchedLabId || options.length === 0}
            placeholder={options.length === 0 ? '该实验室暂未登记器材' : '选择本次要用的器材'}
            optionFilterProp="label"
            options={options.map((o) => ({
              value: o.link_id,
              label: `${o.name}（可用 ${o.quantity}）${(o.hazard_labels ?? []).length ? ` · ${(o.hazard_labels ?? []).join('、')}` : ''}`,
              disabled: o.status === 'maintenance',
            }))}
          />
        </Form.Item>
        {selectedHazards.length > 0 ? (
          <Alert
            type="error"
            showIcon
            style={{ marginBottom: 16 }}
            message="所选器材含危险标签，请确认安全要求"
            description={
              <div>
                <div style={{ marginBottom: 8 }}>
                  {[...new Set(selectedHazards)].map((h) => (
                    <Tag color="red" key={h}>
                      {h}
                    </Tag>
                  ))}
                </div>
                <Form.Item name="safety_ack" valuePropName="checked" noStyle>
                  <Checkbox>我已知悉上述安全要求，并将在教师或实验员在场时使用</Checkbox>
                </Form.Item>
              </div>
            }
          />
        ) : null}
        <Button type="primary" htmlType="submit" className="touch" disabled={!agreed}>
          提交申请
        </Button>
      </Form>
      <h2 className="page-title">进度</h2>
      {mine.length === 0 ? (
        <EmptyState text="还没有申请。" />
      ) : (
        <Table
          scroll={{ x: 720 }}
          rowKey="id"
          dataSource={mine}
          pagination={false}
          columns={[
            { title: '课题', dataIndex: 'title' },
            {
              title: '状态',
              render: (_, r) => <StatusBadge status={r.status} reasonType={r.reason_type} />,
            },
            {
              title: '说明',
              render: (_, r) => {
                if (r.sla_overdue && r.status === 'pending') {
                  return '已超过 2 工作日，实验员仍会处理';
                }
                if (r.status === 'rejected') return r.reject_reason || MISSING_REASON;
                return r.due_at;
              },
            },
            {
              title: '操作',
              render: (_, r) =>
                r.status === 'pending' ? (
                  <Button
                    className="touch"
                    onClick={async () => {
                      await requestsApi.withdraw(r.id);
                      await load();
                    }}
                  >
                    撤回
                  </Button>
                ) : null,
            },
          ]}
        />
      )}
    </div>
  );
}
