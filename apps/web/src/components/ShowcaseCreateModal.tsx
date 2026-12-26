import { Alert, Form, Input, Modal, Select, Space, Typography } from 'antd';
import { useEffect, useState } from 'react';
import { RichTextEditor } from './RichTextEditor';
import { useStudentOptions } from '../hooks/useStudentOptions';
import { showcasesApi } from '../services/resources';
import type { CreateShowcaseRequest } from '../types/api';

/**
 * V2.6.5 · 新建成果（管理员 / 教师）
 *
 * 一件事：**成果归谁**。
 *
 * 以前只有管理员能建成果，且建出来的是「平台级成果」——不归属任何学生，
 * 学生自己在「我的成果」里看不到。这在「谁做的是谁的成果」这件事上是错的：
 * 老师带学生做完实验，成果应该记在那个学生名下。
 *
 * 所以这里有两个归属口径，界面上必须让人一眼看出区别：
 *  - 不选学生 → 平台级成果，进首页成果墙，公开与否由建的人定；
 *  - 选了学生 → 归属该学生，只出现在他的「我的成果」里，
 *    想上首页仍要走「申请公开 → 审核」，管理员与老师在审核里定档。
 *
 * 教师只能给本班学生记成果（后端按 teacher_classes 校验，越权会 403）。
 */

export type ShowcaseAuthorScope = 'platform' | 'student';

export function ShowcaseCreateModal(props: {
  open: boolean;
  onClose: () => void;
  onCreated: () => void;
  /** 教师只能给本班学生记；管理员可以选任意学生，也可以做平台级成果 */
  role: 'admin' | 'teacher';
}) {
  const [form] = Form.useForm();
  const [scope, setScope] = useState<ShowcaseAuthorScope>('platform');
  const [bodyHtml, setBodyHtml] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const students = useStudentOptions(props.open && scope === 'student');

  useEffect(() => {
    if (!props.open) return;
    setError('');
    setBodyHtml('');
    setScope(props.role === 'teacher' ? 'student' : 'platform');
    form.setFieldsValue({
      title: '',
      summary: '',
      contains_minors: true,
      consent_status: 'verified',
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.open, props.role]);

  async function submit() {
    const v = await form.validateFields();
    setSaving(true);
    setError('');
    try {
      const body: CreateShowcaseRequest = {
        title: v.title,
        summary: v.summary || undefined,
        body_html: bodyHtml || undefined,
        contains_minors: v.contains_minors ?? true,
        consent_status: v.consent_status ?? 'verified',
      };
      if (scope === 'student') {
        if (!v.author_id) throw new Error('请选择这条成果归属的学生');
        body.author_id = v.author_id;
        // 归属学生的成果默认校内可见，公开与否由学生申请、审核人定档
        body.visibility = 'school_only';
      } else {
        body.visibility = v.visibility ?? 'internet_public';
      }
      await showcasesApi.create(body);
      props.onCreated();
      props.onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : '创建失败');
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal
      title="新建成果"
      open={props.open}
      onCancel={props.onClose}
      onOk={() => void submit()}
      okText="创建"
      confirmLoading={saving}
      width={720}
      destroyOnClose
    >
      <Form form={form} layout="vertical">
        <Form.Item label="归属">
          <Select
            value={scope}
            onChange={setScope}
            options={
              props.role === 'teacher'
                ? [{ value: 'student', label: '记给某个学生（本班）' }]
                : [
                    { value: 'platform', label: '平台成果（首页成果墙，不归属学生）' },
                    { value: 'student', label: '记给某个学生' },
                  ]
            }
            style={{ width: '100%' }}
          />
        </Form.Item>

        {scope === 'student' ? (
          <Form.Item
            name="author_id"
            label="归属学生"
            required
            extra="成果会出现在这个学生的「我的成果」里；要不要公开到首页，由学生申请、你审核。"
          >
            <Select
              showSearch
              filterOption={false}
              onSearch={students.search}
              onFocus={students.ensureLoaded}
              loading={students.loading}
              placeholder="搜姓名或学号，打开就有候选"
              options={students.options}
              style={{ width: '100%' }}
              notFoundContent={students.loading ? '正在找…' : '没找到这个学生，换个关键词试试'}
            />
          </Form.Item>
        ) : (
          <Alert
            type="info"
            showIcon
            message="平台成果不归属任何学生"
            description="它会出现在首页成果墙。若这条成果是某个学生做的，请改选「记给某个学生」，否则那个学生的成果页里看不到它。"
          />
        )}

        <Form.Item name="title" label="标题" rules={[{ required: true, message: '请填写标题' }]}>
          <Input maxLength={120} showCount placeholder="例如：自制简易光谱仪与色散实验" />
        </Form.Item>

        <Form.Item name="summary" label="摘要">
          <Input maxLength={2000} showCount placeholder="一句话说清做了什么、得到了什么" />
        </Form.Item>

        <Form.Item label="正文">
          <RichTextEditor initialHtml={bodyHtml} onChange={setBodyHtml} />
        </Form.Item>

        {scope === 'platform' ? (
          <Form.Item name="visibility" label="可见性" initialValue="internet_public">
            <Select
              options={[
                { value: 'internet_public', label: '互联网公开' },
                { value: 'campus_network_readonly', label: '校园网只读' },
                { value: 'school_only', label: '校内可见' },
              ]}
            />
          </Form.Item>
        ) : null}

        <Space size={16} wrap>
          <Form.Item name="contains_minors" label="涉及未成年人" valuePropName="checked">
            <Select
              style={{ width: 160 }}
              options={[
                { value: true, label: '是' },
                { value: false, label: '否' },
              ]}
            />
          </Form.Item>
          <Form.Item name="consent_status" label="授权状态">
            <Select
              style={{ width: 180 }}
              options={[
                { value: 'verified', label: '已核验' },
                { value: 'not_applicable', label: '不适用（无未成年人）' },
                { value: 'unverified', label: '未核验' },
              ]}
            />
          </Form.Item>
        </Space>

        {scope === 'platform' ? (
          <Typography.Text type="secondary">
            涉及未成年人且授权未核验的成果不能发布到互联网 —— 创建后还需要在列表里补齐授权。
          </Typography.Text>
        ) : null}
      </Form>

      {error ? (
        <Typography.Text type="danger" style={{ display: 'block', marginTop: 12 }}>
          {error}
        </Typography.Text>
      ) : null}
    </Modal>
  );
}
