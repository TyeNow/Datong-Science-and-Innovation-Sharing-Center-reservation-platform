import { Button, Form, Input, theme } from 'antd';
import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { AuthHeader } from '../components/AuthHeader';
import { CheckCircleOutlined, IdcardOutlined, TeamOutlined } from '../icons';
import { ApiError } from '../lib/http';
import { login } from '../services/auth';
import { homePath, setSession } from '../stores/session';

type LoginRole = 'student' | 'teacher' | 'legacy';

/** 仅 GitHub Pages 独立体验站注入的演示账号（生产站无此全局变量，不渲染本面板）。 */
interface DemoAccountCard {
  role: string;
  label: string;
  principal: string;
  password: string;
  name: string;
}

function getDemoAccounts(): DemoAccountCard[] {
  try {
    return (window as unknown as { __DEMO_ACCOUNTS__?: DemoAccountCard[] }).__DEMO_ACCOUNTS__ ?? [];
  } catch {
    return [];
  }
}

const POINTS: Record<LoginRole, string[]> = {
  student: [
    '学生用「班级 + 姓名」作为登录账号，中间空一格',
    '在学校名单内注册免审核，首次登录需修改密码',
    '可提交实验申请、报名开放课、查看审核结果',
  ],
  teacher: [
    '教师账号就是 18 位身份证号码，不带 G 前缀',
    '新注册由实验员审核开通，可代学生提交申请',
    '原学号、工号账号仍可正常使用',
  ],
  legacy: [
    '管理员与历史工号 / 学号账号在此登录',
    '账号为系统内登记的完整账号名，区分大小写',
    '登录后可进入对应的工作台',
  ],
};

export function LoginPage() {
  const nav = useNavigate();
  const { token } = theme.useToken();
  const demoAccounts = getDemoAccounts();
  const [demoLoadingKey, setDemoLoadingKey] = useState<string | null>(null);
  const [role, setRole] = useState<LoginRole>('student');
  const [className, setClassName] = useState('');
  const [studentName, setStudentName] = useState('');
  const [teacherId, setTeacherId] = useState('');
  const [legacyAccount, setLegacyAccount] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const normalizedId = teacherId.trim().toUpperCase();
  const idOk = /^\d{17}[\dX]$/.test(normalizedId);
  const studentPrincipal = `${className.trim().replace(/\s+/g, ' ')} ${studentName.trim().replace(/\s+/g, ' ')}`.trim();
  const principal = role === 'student' ? studentPrincipal : role === 'teacher' ? normalizedId : legacyAccount.trim();
  const disabled =
    !password ||
    (role === 'student' ? !className.trim() || !studentName.trim() : role === 'teacher' ? !idOk : !legacyAccount.trim());

  function switchRole(next: LoginRole) {
    setRole(next);
    setError('');
    setPassword('');
  }

  async function doLogin() {
    setLoading(true);
    setError('');
    try {
      const data = await login({ principal, password });
      const token = data.access_token ?? data.token;
      if (!token) throw new ApiError('登录响应缺少令牌', 50000, 500);
      const mustChange = data.user.must_change_password ?? data.must_change_password ?? false;
      setSession({ token, user: { ...data.user, must_change_password: mustChange } });
      if (mustChange) {
        nav('/change-password', { replace: true });
        return;
      }
      nav(homePath(data.user.role, false), { replace: true });
    } catch (e) {
      if (e instanceof ApiError && e.code === 42902) setError('尝试过多，请稍后');
      else if (e instanceof ApiError && e.httpStatus === 401)
        setError(
          demoAccounts.length
            ? '账号或密码不正确，请使用上方演示账号（或点击一键登录）'
            : role === 'student' ? '班级、姓名或密码不正确，或注册尚未审核通过' : '账号或密码不正确，或注册尚未审核通过',
        );
      else setError('登录失败，请稍后重试');
    } finally {
      setLoading(false);
    }
  }

  async function doDemoLogin(acc: DemoAccountCard) {
    setDemoLoadingKey(acc.principal);
    setError('');
    try {
      const data = await login({ principal: acc.principal, password: acc.password });
      const accessToken = data.access_token ?? data.token;
      if (!accessToken) throw new ApiError('登录响应缺少令牌', 50000, 500);
      const mustChange = data.user.must_change_password ?? data.must_change_password ?? false;
      setSession({ token: accessToken, user: { ...data.user, must_change_password: mustChange } });
      nav(homePath(data.user.role, false), { replace: true });
    } catch (e) {
      setError(e instanceof Error ? e.message : '演示登录失败，请稍后重试');
    } finally {
      setDemoLoadingKey(null);
    }
  }

  return (
    <div className="auth-page">
      <AuthHeader />
      <main className="auth-main">
        <section className="auth-intro">
          <p className="auth-kicker">成都市第二十中学校 · 高中教育技术保障中心</p>
          <h1>实验室预约与开放课程</h1>
          <p>面向本校高中师生开放。登录后可查看实验室、提交实验申请、报名开放课并查看审核结果。</p>
          <ul className="auth-points">
            {POINTS[role].map((text) => (
              <li key={text}><CheckCircleOutlined /> {text}</li>
            ))}
          </ul>
        </section>

        <div className="login-card auth-card">
          <h1>账号登录</h1>
          <p className="auth-subtitle">请选择身份，认证方式不同</p>

          {demoAccounts.length > 0 ? (
            <section
              aria-label="体验站演示账号"
              style={{
                marginBottom: 20,
                padding: 14,
                borderRadius: 10,
                background: token.colorFillSecondary,
                border: `1px solid ${token.colorBorderSecondary}`,
              }}
            >
              <div style={{ fontWeight: 600, marginBottom: 4, color: token.colorText }}>
                体验站演示账号（点击一键登录）
              </div>
              <p style={{ margin: '0 0 10px', fontSize: 12, color: token.colorTextSecondary }}>
                也可手动输入账号与密码；三个角色权限不同，数据仅保存在当前浏览器内存。
              </p>
              <div style={{ display: 'grid', gap: 8 }}>
                {demoAccounts.map((acc) => (
                  <Button
                    key={acc.principal}
                    data-testid={`demo-login-${acc.role}`}
                    block
                    disabled={demoLoadingKey !== null}
                    loading={demoLoadingKey === acc.principal}
                    onClick={(e) => { e.preventDefault(); void doDemoLogin(acc); }}
                    style={{ height: 'auto', padding: '10px 12px', textAlign: 'left', whiteSpace: 'normal', display: 'block' }}
                  >
                    <div style={{ display: 'block', width: '100%' }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                        <span style={{ fontWeight: 600 }}>{acc.label} · {acc.name}</span>
                        <span style={{ fontSize: 12, color: token.colorPrimary }}>一键进入 →</span>
                      </div>
                      <div style={{ fontSize: 12, color: token.colorTextSecondary, marginTop: 4, wordBreak: 'break-all' }}>
                        账号：{acc.principal}
                      </div>
                      <div style={{ fontSize: 12, color: token.colorTextSecondary, marginTop: 2 }}>
                        密码：{acc.password}
                      </div>
                    </div>
                  </Button>
                ))}
              </div>
            </section>
          ) : null}

          <div className="login-role-switch" role="tablist" aria-label="登录身份">
            <button
              role="tab"
              aria-selected={role === 'student'}
              className={role === 'student' ? 'is-active' : ''}
              onClick={() => switchRole('student')}
            >
              学生登录<small>班级 + 姓名</small>
            </button>
            <button
              role="tab"
              aria-selected={role === 'teacher'}
              className={role === 'teacher' ? 'is-active' : ''}
              onClick={() => switchRole('teacher')}
            >
              教师登录<small>身份证号</small>
            </button>
            <button
              role="tab"
              aria-selected={role === 'legacy'}
              className={role === 'legacy' ? 'is-active' : ''}
              onClick={() => switchRole('legacy')}
            >
              管理员<small>其他账号</small>
            </button>
          </div>

          <Form layout="vertical">
            {role === 'student' ? (
              <>
                <Form.Item label="班级" extra="填写注册时的班级，例如：高一二班">
                  <Input
                    prefix={<TeamOutlined />}
                    value={className}
                    onChange={(e) => { setClassName(e.target.value); setError(''); }}
                    placeholder="高一二班"
                    autoComplete="off"
                  />
                </Form.Item>
                <Form.Item label="姓名">
                  <Input
                    value={studentName}
                    onChange={(e) => { setStudentName(e.target.value); setError(''); }}
                    placeholder="本人姓名"
                    autoComplete="off"
                  />
                </Form.Item>
                <div className="login-role-note">
                  登录账号为 <strong>班级 + 空格 + 姓名</strong>：{studentPrincipal || '填完上面两项自动生成'}。
                  在学校名单内的学生注册后免审核，首次登录需改密码。
                </div>
              </>
            ) : null}

            {role === 'teacher' ? (
              <>
                <Form.Item
                  label="身份证号码"
                  extra="18 位，末位可为 X；新账号不再带 G 前缀"
                  validateStatus={teacherId && !idOk ? 'error' : undefined}
                  help={teacherId && !idOk ? '请输入 18 位身份证号码' : undefined}
                >
                  <Input
                    prefix={<IdcardOutlined />}
                    value={teacherId}
                    maxLength={18}
                    onChange={(e) => { setTeacherId(e.target.value); setError(''); }}
                    placeholder="18 位身份证号码"
                    autoComplete="off"
                  />
                </Form.Item>
                <div className="login-role-note">
                  教师账号即 <strong>18 位身份证号码本身</strong>。注册后由实验员审核开通；原学号、工号仍可在「管理员 / 其他账号」中登录。
                </div>
              </>
            ) : null}

            {role === 'legacy' ? (
              <>
                <Form.Item label="账号" extra="管理员账号，或历史工号 / 学号">
                  <Input
                    prefix={<IdcardOutlined />}
                    value={legacyAccount}
                    onChange={(e) => { setLegacyAccount(e.target.value); setError(''); }}
                    placeholder="admin 或原工号 / 学号"
                    autoComplete="username"
                  />
                </Form.Item>
                <div className="login-role-note">
                  学生请用「学生登录」，教师请用「教师登录」。此入口仅用于<strong>管理员与历史账号</strong>。
                </div>
              </>
            ) : null}

            <Form.Item label="密码" validateStatus={error ? 'error' : undefined} help={error || undefined}>
              <Input.Password
                value={password}
                onChange={(e) => { setPassword(e.target.value); setError(''); }}
                autoComplete="current-password"
                onPressEnter={() => {
                  if (!disabled && !loading) document.getElementById('login-submit')?.click();
                }}
              />
            </Form.Item>
            <Button
              id="login-submit"
              type="primary"
              htmlType="submit"
              block
              className="touch"
              disabled={disabled}
              loading={loading}
              onClick={(e) => { e.preventDefault(); void doLogin(); }}
            >
              登录
            </Button>
          </Form>

          <div className="auth-divider"><span>首次使用</span></div>
          <Button block className="touch" onClick={() => nav(`/register?role=${role === 'legacy' ? 'student' : role}`)}>
            {role === 'teacher' ? '教师注册' : '学生注册'}
          </Button>
          <div className="auth-links">
            <Link to={`/register?mode=status&role=${role === 'legacy' ? 'student' : role}`}>查询审核状态</Link>
            <Link to="/">返回首页</Link>
          </div>
          <p className="auth-footnote">成都市第二十中学校 · 四川省成都市金牛区育英路6号</p>
        </div>
      </main>
    </div>
  );
}
