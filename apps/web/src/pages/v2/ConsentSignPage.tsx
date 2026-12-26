import { Alert, Button, Checkbox, Empty, Form, Input, Spin, Tag } from 'antd';
import { DeveloperCredit } from '../../components/DeveloperCredit';
import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { SafetyCertificateOutlined, CloseCircleOutlined } from '../../icons';
import {
  consentApi,
  type ConsentAgreementItem,
  type ConsentPublicView,
} from '../../services/suite';

/**
 * V2.4 · 未成年人授权书（家长端，免账号）
 *
 * 家长没有账号，凭学校发的一次性链接打开本页面：
 *  1. 看清授权范围与孩子的基本信息；
 *  2. 勾选条款并电子签署；
 *  3. 任何时候都可以撤回 —— 撤回后孩子已对外公开的内容会被系统收回。
 *
 * 刻意不做的事：不要求家长注册账号；不收集身份证号等敏感信息；
 * 不替家长判断该不该授权；不隐藏撤回入口。
 */
export function ConsentSignPage() {
  const { token = '' } = useParams();
  const [data, setData] = useState<ConsentPublicView | null>(null);
  const [agreement, setAgreement] = useState<ConsentAgreementItem[]>([]);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [signing, setSigning] = useState(false);
  const [revoking, setRevoking] = useState(false);
  const [signed, setSigned] = useState(false);
  const [revoked, setRevoked] = useState(false);
  const [form] = Form.useForm();

  useEffect(() => {
    let alive = true;
    Promise.all([consentApi.publicView(token), consentApi.agreement()])
      .then(([v, a]) => {
        if (!alive) return;
        setData(v);
        setAgreement(a.items);
      })
      .catch((e: unknown) => {
        if (alive) setError(e instanceof Error ? e.message : '链接无法访问');
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [token]);

  async function doSign(values: { signed_by: string; note?: string; agreed_items?: string[] }) {
    setSigning(true);
    try {
      await consentApi.sign(token, {
        signed_by: values.signed_by,
        agreed_items: values.agreed_items,
        note: values.note,
      });
      setSigned(true);
      const v = await consentApi.publicView(token);
      setData(v);
    } catch (e) {
      setError(e instanceof Error ? e.message : '签署失败');
    } finally {
      setSigning(false);
    }
  }

  async function doRevoke() {
    setRevoking(true);
    try {
      await consentApi.revokeByToken(token, { reason: '家长在本页面主动撤回' });
      setRevoked(true);
      const v = await consentApi.publicView(token);
      setData(v);
    } catch (e) {
      setError(e instanceof Error ? e.message : '撤回失败');
    } finally {
      setRevoking(false);
    }
  }

  const status = data?.status ?? '';

  return (
    <div className="v2-shared-page">
      <div className="v2-shared-wrap">
        <Spin spinning={loading}>
          {data ? (
            <>
              <header className="v2-shared-head">
                <h1>未成年人授权书</h1>
                <p>
                  {data.student_name}
                  {data.class_name ? ` · ${data.class_name}` : ''}
                  {data.grade ? ` · ${data.grade}` : ''}
                </p>
              </header>

              <section className="v2-shared-sec">
                <div style={{ marginBottom: 10 }}>
                  当前状态：
                  <Tag
                    color={
                      status === 'verified'
                        ? 'green'
                        : status === 'signed'
                          ? 'blue'
                          : status === 'revoked'
                            ? 'red'
                            : status === 'expired'
                              ? 'orange'
                              : 'default'
                    }
                  >
                    {data.status_label}
                  </Tag>
                </div>

                <Alert
                  type="info"
                  showIcon
                  icon={<SafetyCertificateOutlined />}
                  message="这份授权是您孩子在学校科创活动中的展示授权"
                  description={
                    <div>
                      <p style={{ margin: '4px 0' }}>授权范围：{data.scope_labels.join('、')}</p>
                      {data.expires_at ? (
                        <p style={{ margin: '4px 0' }}>有效期至：{data.expires_at.slice(0, 10)}</p>
                      ) : null}
                      {data.signed_at ? (
                        <p style={{ margin: '4px 0' }}>
                          已于 {data.signed_at.slice(0, 10)} 由 {data.signed_by} 签署
                        </p>
                      ) : null}
                      {data.revoke_reason ? (
                        <p style={{ margin: '4px 0' }}>撤回原因：{data.revoke_reason}</p>
                      ) : null}
                    </div>
                  }
                />
              </section>

              {signed ? (
                <section className="v2-shared-sec">
                  <Alert
                    type="success"
                    showIcon
                    message="签署成功"
                    description="学校会尽快核验这份授权。核验通过后，相关成果才会按授权范围公开。"
                  />
                </section>
              ) : null}

              {revoked ? (
                <section className="v2-shared-sec">
                  <Alert
                    type="warning"
                    showIcon
                    message="授权已撤回"
                    description="孩子此前已对外公开的相关内容已被系统收回（改为校内可见）。内容本身不会被删除。"
                  />
                </section>
              ) : null}

              {data.can_sign ? (
                <section className="v2-shared-sec">
                  <h3>签署授权</h3>
                  <Form form={form} layout="vertical" onFinish={doSign}>
                    <Form.Item
                      name="agreed_items"
                      label="请逐项确认"
                      rules={[
                        {
                          validator: (_: unknown, v: string[]) =>
                            v && v.length > 0
                              ? Promise.resolve()
                              : Promise.reject(new Error('请至少勾选一项')),
                        },
                      ]}
                    >
                      <Checkbox.Group style={{ width: '100%' }}>
                        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                          {agreement.map((item) => (
                            <Checkbox key={item.key} value={item.key}>
                              {item.label}
                            </Checkbox>
                          ))}
                        </div>
                      </Checkbox.Group>
                    </Form.Item>
                    <Form.Item
                      name="signed_by"
                      label="签署人姓名"
                      rules={[{ required: true, message: '请填写签署人姓名' }]}
                      extra="请填写监护人姓名，与授权书留痕一致。"
                    >
                      <Input placeholder="如：张某某（母亲）" maxLength={80} />
                    </Form.Item>
                    <Form.Item name="note" label="补充说明（选填）">
                      <Input.TextArea rows={2} maxLength={500} placeholder="如有特殊情况请在此说明" />
                    </Form.Item>
                    <Button type="primary" htmlType="submit" loading={signing}>
                      确认签署
                    </Button>
                  </Form>
                </section>
              ) : null}

              {data.can_revoke ? (
                <section className="v2-shared-sec">
                  <h3>撤回授权</h3>
                  <Alert
                    type="warning"
                    showIcon
                    icon={<CloseCircleOutlined />}
                    message="您可以随时撤回这份授权"
                    description="撤回后，孩子此前已对外公开的相关成果会被系统收回为「仅校内可见」，内容本身不会被删除。撤回后如需重新授权，请联系学校重新发起。"
                  />
                  <Button danger style={{ marginTop: 10 }} loading={revoking} onClick={() => void doRevoke()}>
                    我要撤回这份授权
                  </Button>
                </section>
              ) : null}

              {error ? (
                <section className="v2-shared-sec">
                  <Alert type="error" showIcon message={error} />
                </section>
              ) : null}
            </>
          ) : !loading ? (
            <div className="v2-shared-error">
              <Empty description={error || '链接已失效或已关闭'} />
              <p>如需办理，请联系班主任或实验员重新获取授权链接。</p>
              <Link to="/">
                <Button>返回公开首页</Button>
              </Link>
            </div>
          ) : null}
        </Spin>
        <div className="v2-shared-foot">
          <SafetyCertificateOutlined /> 本页面不收集身份证号等敏感信息；签署与撤回均会留痕，便于学校与您核对。
          <DeveloperCredit variant="inline" />
        </div>
      </div>
    </div>
  );
}
