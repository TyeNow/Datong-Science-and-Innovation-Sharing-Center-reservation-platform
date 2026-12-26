import { Alert, Button, Form, Input, Radio, Segmented, message } from 'antd';
import { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { AuthHeader } from '../components/AuthHeader';
import { CheckCircleOutlined, IdcardOutlined } from '../icons';
import { ApiError } from '../lib/http';
import { register, registrationStatus, resubmitRegistration } from '../services/auth';
import type { RegistrationCredentials, RegistrationStatus } from '../types/api';

type Mode = 'register' | 'status';
type Role = 'student' | 'teacher';

const ROLE_OPTIONS: Array<{ value: Role; label: string }> = [
  { value: 'student', label: '学生' },
  { value: 'teacher', label: '教师' },
];

/** 学生：班级 + 姓名（命中在册名单免审核）；教师：18 位身份证号码（不带 G 前缀）。 */
export function RegisterPage() {
  const nav = useNavigate();
  const [searchParams] = useSearchParams();
  // 登录页按身份跳转时带上 role，注册表单直接预选对应身份
  const initialRole: Role = searchParams.get('role') === 'teacher' ? 'teacher' : 'student';
  // 登录页「查询审核状态」直接落到查询页，不用再手动点一次 Segmented。
  const initialMode: Mode = searchParams.get('mode') === 'status' ? 'status' : 'register';
  const [mode, setMode] = useState<Mode>(initialMode);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState('');
  const [autoApproved, setAutoApproved] = useState(false);
  const [status, setStatus] = useState<RegistrationStatus | null>(null);
  const [form] = Form.useForm();
  const [statusForm] = Form.useForm();

  async function submitRegister() {
    const v = await form.validateFields();
    setLoading(true);
    setError('');
    setDone('');
    try {
      const res = await register({
        role: v.role,
        name: v.name,
        principal: v.role === 'teacher' ? v.principal : undefined,
        class_name: v.class_name,
        grade: v.grade,
        password: v.password,
        confirm_password: v.confirm_password,
      });
      message.success(res.message);
      setDone(res.message);
      setAutoApproved(Boolean(res.auto_approved));
      setStatus({
        status: res.auto_approved ? 'approved' : 'pending',
        submitted_at: new Date().toISOString(),
        name: v.name,
        role: v.role,
        class_name: v.class_name,
      });
      setMode('status');
      statusForm.setFieldsValue({
        role: v.role,
        name: v.name,
        principal: v.principal,
        class_name: v.class_name,
        password: v.password,
      });
    } catch (e) {
      setError(e instanceof ApiError ? e.message : '提交失败，请稍后重试');
    } finally {
      setLoading(false);
    }
  }

/**
 * V2.2 BUG 修复：身份切换时，antd 的 shouldUpdate + 默认 preserve=true
 * 会把卸载字段的旧值留在 form store 里。若直接展开 v，教师身份会带出
 * 空的 class_name（后端 @Length(1,30) 拒绝 →「参数校验失败」），
 * 学生身份会带出空的 principal。这里按当前 role 只保留该身份需要的字段，
 * 并丢掉空串，从根上避免脏字段进 DTO（whitelist + forbidNonWhitelisted）。
 */
function statusCredentials(v: Record<string, unknown>) {
  const role = v.role === 'teacher' ? 'teacher' : 'student';
  const base = {
    role,
    name: String(v.name ?? '').trim(),
    password: String(v.password ?? ''),
  };
  if (role === 'teacher') {
    const principal = String(v.principal ?? '').trim();
    return { ...base, ...(principal ? { principal } : {}) };
  }
  const className = String(v.class_name ?? '').trim();
  return { ...base, ...(className ? { class_name: className } : {}) };
}

  /**
   * V2.4.38 BUG 修复的兜底层。
   *
   * 根因：注册 / 审核状态两个 <Form> 曾在同一位置条件渲染，React 复用了同一个
   * 组件实例，内部 Field 仍绑定在旧 form store 上。切到「审核状态」后
   * validateFields() 只返回 role，name / password / class_name 全部丢失，
   * 请求体变成 {"role":"student","name":"","password":""}，后端只能回
   * 「请填写姓名后再查询」——用户填了姓名却一直被说没填。
   *
   * 治本是给两个 Form 各带一个 key 强制重建（见下方 JSX），这里再叠加两层保险：
   * 1. 合并 getFieldsValue(true)，即使字段注册异常也能读回 DOM 里的值；
   * 2. 发请求前显式校验，缺什么就说缺什么，绝不发空 name 让后端猜。
   */
  function readStatusCredentials(v: Record<string, unknown>): RegistrationCredentials {
    const raw = statusForm.getFieldsValue(true) as Record<string, unknown>;
    const merged: Record<string, unknown> = { ...raw };
    for (const [key, value] of Object.entries(v)) {
      if (value !== undefined && value !== null && value !== '') merged[key] = value;
    }
    return statusCredentials(merged) as RegistrationCredentials;
  }

  function missingStatusField(c: RegistrationCredentials): string {
    if (!c.name) return '请填写姓名后再查询';
    if (!c.password) return '请填写注册时设置的密码后再查询';
    if (c.role === 'teacher' && !c.principal) return '教师查询请填写 18 位身份证号码（注册账号）';
    if (c.role === 'student' && !c.class_name) return '学生查询请填写班级';
    return '';
  }

  async function queryStatus() {
    const v = await statusForm.validateFields();
    const creds = readStatusCredentials(v);
    const missing = missingStatusField(creds);
    if (missing) {
      setStatus(null);
      setError(missing);
      return;
    }
    setLoading(true);
    setError('');
    try {
      const res = await registrationStatus(creds);
      setStatus(res);
    } catch (e) {
      setStatus(null);
      const msg = e instanceof ApiError ? e.message : '查询失败，请稍后重试';
      // 后端已经把「查无记录 / 密码不对 / 频繁 / 缺字段」都写成能看懂的话，
      // 这里只在后端退回技术文案时才做兜底翻译。
      setError(
        msg.includes('参数校验')
          ? '填写信息不完整，请按身份填全班级/身份证号、姓名和密码后再查询'
          : msg.includes('频繁')
            ? '查询太频繁，请稍后再试'
            : msg,
      );
    } finally {
      setLoading(false);
    }
  }

  async function submitResubmit() {
    const v = await statusForm.validateFields();
    const creds = readStatusCredentials(v);
    const missing = missingStatusField(creds);
    if (missing) {
      setError(missing);
      return;
    }
    setLoading(true);
    setError('');
    try {
      const res = await resubmitRegistration(creds);
      message.success(res.message);
      setDone(res.message);
      setStatus({ status: 'pending', submitted_at: new Date().toISOString() });
    } catch (e) {
      setError(e instanceof ApiError ? e.message : '重新提交失败');
    } finally {
      setLoading(false);
    }
  }

  /** 学生与教师共用一套表单，按身份切换必填项。 */
  const identityFields = (formName: 'register' | 'status') => (
    <Form.Item noStyle shouldUpdate={(prev, cur) => prev.role !== cur.role}>
      {({ getFieldValue }) => {
        const role = (getFieldValue('role') as Role) || 'student';
        const isStudent = role === 'student';
        return isStudent ? (
          <>
            <Form.Item
              name="class_name"
              label="班级"
              extra="如：高一二班。与姓名一起作为登录账号"
              rules={[{ required: true, message: '请填写班级' }, { max: 30 }]}
            >
              <Input placeholder="高一二班" />
            </Form.Item>
            <Form.Item
              name="name"
              label="姓名"
              rules={[{ required: true, message: '请填写真实姓名' }, { max: 50 }]}
            >
              <Input autoComplete="name" placeholder="与学籍一致的姓名" />
            </Form.Item>
          </>
        ) : (
          <>
            <Form.Item
              name="principal"
              label="账号（18 位身份证号码）"
              extra="不再需要 G 前缀；末位 X 不区分大小写"
              rules={[
                { required: true, message: '请输入 18 位身份证号码' },
                { pattern: /^\d{17}[\dXx]$/, message: '格式应为 18 位身份证号码' },
              ]}
            >
              <Input prefix={<IdcardOutlined />} autoComplete="username" placeholder="18 位身份证号码" />
            </Form.Item>
            <Form.Item
              name="name"
              label="姓名"
              rules={[{ required: true, message: '请填写真实姓名' }, { max: 50 }]}
            >
              <Input autoComplete="name" placeholder="与教师档案一致的姓名" />
            </Form.Item>
            {formName === 'register' ? (
              <Form.Item name="class_name" label="教研组（选填）" rules={[{ max: 30 }]}>
                <Input placeholder="信息技术组" />
              </Form.Item>
            ) : null}
          </>
        );
      }}
    </Form.Item>
  );

  return (
    <div className="auth-page">
      <AuthHeader />
      <main className="auth-main">
        <section className="auth-intro">
          <p className="auth-kicker">账号注册</p>
          <h1>学生免审核，教师待审核</h1>
          <p>学生填班级与姓名，在学校名单里就直接开通；教师填 18 位身份证号码，由实验员审核。</p>
          <ul className="auth-points">
            <li>
              <CheckCircleOutlined /> 学生账号：班级 + 姓名，如「高一二班 张三」
            </li>
            <li>
              <CheckCircleOutlined /> 教师账号：18 位身份证号码，不加 G
            </li>
            <li>
              <CheckCircleOutlined /> 免审核开通后，首次登录会要求修改密码
            </li>
            <li>
              <CheckCircleOutlined /> 被驳回可查看原因并重新提交
            </li>
          </ul>
        </section>

        <div className="login-card auth-card auth-card-wide">
          <h1>注册账号</h1>
          <p className="auth-subtitle">按身份填写，学生与教师走不同审核路径</p>
          <Segmented
            block
            value={mode}
            onChange={(v) => {
              setMode(v as Mode);
              setError('');
            }}
            options={[
              { label: '注册', value: 'register' },
              { label: '审核状态', value: 'status' },
            ]}
          />
          {done ? (
            <Alert
              style={{ marginTop: 16 }}
              type={autoApproved ? 'success' : 'info'}
              showIcon
              title={done}
              description={
                autoApproved
                  ? '账号已开通，请用「班级 姓名」登录，登录后按提示立即修改密码。'
                  : '实验员审核通过后即可登录。'
              }
              action={
                autoApproved ? (
                  <Button size="small" type="primary" onClick={() => nav('/login')}>
                    去登录
                  </Button>
                ) : undefined
              }
            />
          ) : null}
          {error ? <Alert style={{ marginTop: 16 }} type="error" showIcon title={error} /> : null}

          {mode === 'register' ? (
            <Form key="register-form" form={form} layout="vertical" style={{ marginTop: 16 }} initialValues={{ role: initialRole }}>
              <Form.Item name="role" label="身份">
                <Radio.Group options={ROLE_OPTIONS} />
              </Form.Item>
              {identityFields('register')}
              <Form.Item
                name="password"
                label="密码"
                extra="至少 8 位，建议同时包含字母和数字"
                rules={[{ required: true, min: 8, message: '密码至少 8 位' }]}
              >
                <Input.Password autoComplete="new-password" />
              </Form.Item>
              <Form.Item
                name="confirm_password"
                label="确认密码"
                dependencies={['password']}
                rules={[
                  { required: true, message: '请再次输入密码' },
                  ({ getFieldValue }) => ({
                    validator: (_, value) =>
                      !value || value === getFieldValue('password')
                        ? Promise.resolve()
                        : Promise.reject(new Error('两次输入的密码不一致')),
                  }),
                ]}
              >
                <Input.Password autoComplete="new-password" />
              </Form.Item>
              <Button type="primary" block className="touch" loading={loading} onClick={submitRegister}>
                提交注册
              </Button>
            </Form>
          ) : (
            <Form
              key="status-form"
              form={statusForm}
              layout="vertical"
              style={{ marginTop: 16 }}
              initialValues={{ role: initialRole }}
            >
              <Form.Item name="role" label="身份">
                <Radio.Group options={ROLE_OPTIONS} />
              </Form.Item>
              {identityFields('status')}
              <Form.Item name="password" label="注册时设置的密码" rules={[{ required: true }]}>
                <Input.Password autoComplete="current-password" />
              </Form.Item>
              <Button block className="touch" loading={loading} onClick={queryStatus}>
                查询审核状态
              </Button>
            </Form>
          )}

          {status && mode === 'status' ? (
            <div style={{ marginTop: 16 }}>
              {status.status === 'pending' ? (
                <Alert
                  type="info"
                  showIcon
                  title="审核中"
                  description={
                    status.message ??
                    `${status.name ? `${status.name}，` : ''}实验员审核通过后即可登录。`
                  }
                />
              ) : status.status === 'approved' ? (
                <>
                  <Alert
                    type="success"
                    showIcon
                    title="账号已开通"
                    description={status.message ?? '可以直接登录；首次登录会要求修改密码。'}
                  />
                  <Button
                    type="primary"
                    block
                    className="touch"
                    style={{ marginTop: 12 }}
                    onClick={() => nav('/login')}
                  >
                    去登录
                  </Button>
                </>
              ) : (
                <>
                  <Alert
                    type="error"
                    showIcon
                    title="审核未通过"
                    description={
                      status.message ??
                      status.reject_reason ??
                      '未填写原因'
                    }
                  />
                  <p className="meta" style={{ margin: '12px 0 0' }}>
                    信息填错请重新注册；确认无误可原样重新提交，账号与密码不变。
                  </p>
                  <Button block className="touch" loading={loading} onClick={submitResubmit}>
                    重新提交申请
                  </Button>
                </>
              )}
            </div>
          ) : null}

          <div className="auth-links">
            <Link to="/login">已有账号，去登录</Link>
            <Link to="/">返回首页</Link>
          </div>
          <p className="auth-footnote">成都市第二十中学校 · 四川省成都市金牛区育英路6号</p>
        </div>
      </main>
    </div>
  );
}
