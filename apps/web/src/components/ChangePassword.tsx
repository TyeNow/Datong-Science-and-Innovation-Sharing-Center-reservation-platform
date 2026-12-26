import { Alert, Button, Form, Input, Select, Space, Typography } from 'antd';
import { useEffect, useState } from 'react';
import { changePassword, me } from '../services/auth';
import { classApi } from '../services/classes';
import { clearSession } from '../stores/session';
import { ApiError } from '../lib/http';
import { AuthHeader } from './AuthHeader';
import type { ClassOption } from '../types/api';

/**
 * 首次登录改密。
 *
 * 教师第一次登录时必须同时定下任教班级 —— 这不是流程上的繁琐，
 * 而是权限的前提：老师能看到哪些班的画像与共建，取决于他带哪几个班。
 * 后端在教师没有归属记录时强制要求 class_ids，漏了会回 400。
 */
export function ChangePasswordPage() {
  const [old_password, setOld] = useState('');
  const [new_password, setNew] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const [needClass, setNeedClass] = useState(false);
  const [classOptions, setClassOptions] = useState<ClassOption[]>([]);
  const [classIds, setClassIds] = useState<string[]>([]);
  const [classesLoading, setClassesLoading] = useState(false);

  useEffect(() => {
    void (async () => {
      try {
        const user = await me();
        if (!user.need_class_selection) return;
        setNeedClass(true);
        setClassesLoading(true);
        const opts = await classApi.options();
        setClassOptions(opts);
      } catch {
        // 拉不到班级清单不该拦住改密 —— 后端会兜住，提示语以服务端为准
      } finally {
        setClassesLoading(false);
      }
    })();
  }, []);

  const disabled =
    old_password.length < 6 ||
    // 新密码与注册口径统一为至少 8 位，避免后端 DTO 拒绝造成前后端割裂。
    new_password.length < 8 ||
    (needClass && classIds.length === 0) ||
    classesLoading;

  return (
    <div className="auth-page">
      <AuthHeader />
      <div className="auth-main">
        <div className="auth-card" style={{ maxWidth: 440 }}>
          <h1>首次登录请修改密码</h1>
          <p className="auth-subtitle">修改成功后可重新登录；如非本人操作，请退出并联系实验员。</p>
          <Form layout="vertical">
            <Form.Item label="原密码">
              <Input.Password value={old_password} onChange={(e) => setOld(e.target.value)} />
            </Form.Item>
            <Form.Item label="新密码" extra="至少 8 位">
              <Input.Password value={new_password} onChange={(e) => setNew(e.target.value)} />
            </Form.Item>
            {needClass ? (
              <Form.Item
                label="你任教哪几个班"
                required
                extra="这决定了你能在成长工作台里看到哪些班的画像与共建。可以多选，之后由管理员调整。"
              >
                <Select
                  mode="multiple"
                  allowClear
                  placeholder={classesLoading ? '正在读取班级…' : '选择你任教的班级'}
                  value={classIds}
                  onChange={setClassIds}
                  loading={classesLoading}
                  options={classOptions.map((c) => ({
                    value: c.id,
                    label: `${c.name}（${c.grade} · ${c.school_year}）`,
                  }))}
                  optionFilterProp="label"
                />
              </Form.Item>
            ) : null}
            {error ? <Typography.Text type="danger">{error}</Typography.Text> : null}
            <Space direction="vertical" size={12} style={{ width: '100%', marginTop: 8 }}>
              <Button
                type="primary"
                block
                className="touch"
                disabled={disabled}
                loading={loading}
                onClick={async () => {
                  setLoading(true);
                  setError('');
                  try {
                    await changePassword(
                      old_password,
                      new_password,
                      needClass ? classIds : undefined,
                    );
                    clearSession();
                    window.location.replace('/login');
                  } catch (e) {
                    setError(e instanceof ApiError ? e.message : '改密失败');
                  } finally {
                    setLoading(false);
                  }
                }}
              >
                保存并重新登录
              </Button>
              {needClass ? (
                <Alert
                  type="info"
                  showIcon
                  message="选好任教班级才能完成改密"
                  description="这是权限设置，不是走形式：带哪些班决定了你看得到哪些班的数据。"
                />
              ) : null}
            </Space>
          </Form>
        </div>
      </div>
    </div>
  );
}
