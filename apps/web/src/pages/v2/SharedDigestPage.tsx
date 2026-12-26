import { Alert, Button, Empty, Input, Radio, Space, Spin, Table, Tag } from 'antd';
import { DeveloperCredit } from '../../components/DeveloperCredit';
import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { SafetyCertificateOutlined } from '../../icons';
import { parentFeedbackApi, type SuiteRow } from '../../services/suite';
import { asList, asText } from './hub/HubCommon';

/**
 * 家长学期简报页（灵感 6）
 *
 * 匿名可访问：链接即凭证。不需要家长账号，这是刻意的设计——
 * 家长只需要「看到孩子这一学期做了什么」，不需要再造一套账号体系。
 */
export function SharedDigestPage() {
  const { token = '' } = useParams();
  const [data, setData] = useState<SuiteRow | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [kind, setKind] = useState('ack');
  const [content, setContent] = useState('');
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState(false);
  const [fbError, setFbError] = useState('');

  useEffect(() => {
    let alive = true;
    // 走新的家长反馈接口：它会按可见性配置裁剪内容，并检查有效期。
    parentFeedbackApi
      .digest(token)
      .then((d) => { if (alive) setData(d as SuiteRow); })
      .catch((e: unknown) => { if (alive) setError(e instanceof Error ? e.message : '链接无法访问'); })
      .finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
  }, [token]);

  const projects = asList<SuiteRow>(data?.projects);
  const records = asList<SuiteRow>(data?.records);
  const contributions = asList<SuiteRow>(data?.contributions);
  const hiddenScopes = (data?.hidden_scopes as string[] | undefined) ?? [];
  const myFeedback = asList<SuiteRow>(data?.my_feedback);

  async function sendFeedback() {
    if (!content.trim()) {
      setFbError('请写点什么，哪怕只是一句「看过了」');
      return;
    }
    setSending(true);
    setFbError('');
    try {
      await parentFeedbackApi.submitFeedback(token, { kind, content: content.trim() });
      setSent(true);
      setContent('');
      const d = await parentFeedbackApi.digest(token);
      setData(d as SuiteRow);
    } catch (e) {
      setFbError(e instanceof Error ? e.message : '提交失败');
    } finally {
      setSending(false);
    }
  }

  return (
    <div className="v2-shared-page">
      <div className="v2-shared-wrap">
        <Spin spinning={loading}>
          {data ? (
            <>
              <header className="v2-shared-head">
                <h1>{asText(data.student_name)} 的学期成长简报</h1>
                <p>
                  {asText(data.class_name) || '—'} · {asText(data.school_year)} 学年
                  {asText(data.term) === '下' ? '下学期' : '上学期'}
                </p>
              </header>

              <section className="v2-shared-sec">
                <h3>做了什么课题</h3>
                {projects.length === 0 ? (
                  <div className="meta">本学期还没有课题记录。</div>
                ) : (
                  <Table
                    size="small"
                    rowKey="id"
                    pagination={false}
                    dataSource={projects}
                    columns={[
                      { title: '课题', dataIndex: 'title' },
                      {
                        title: '状态', dataIndex: 'status', width: 100,
                        render: (v: string) => (
                          <Tag color={asText(v) === 'closed' ? 'green' : 'blue'}>
                            {asText(v) === 'closed' ? '已结题' : asText(v) === 'archived' ? '已归档' : '进行中'}
                          </Tag>
                        ),
                      },
                      { title: '进度', dataIndex: 'progress', width: 80, render: (v: number) => `${v ?? 0}%` },
                    ]}
                  />
                )}
              </section>

              <section className="v2-shared-sec">
                <h3>实验记录</h3>
                {records.length === 0 ? (
                  <div className="meta">本学期还没有实验记录。</div>
                ) : (
                  <Table
                    size="small"
                    rowKey="id"
                    pagination={{ pageSize: 8, showSizeChanger: false }}
                    dataSource={records}
                    columns={[
                      { title: '日期', dataIndex: 'happened_at', width: 110, render: (v: string) => asText(v).slice(0, 10) },
                      { title: '课题', dataIndex: 'project_title', width: 160 },
                      { title: '研究问题', dataIndex: 'question', render: (v: string) => asText(v) || '—' },
                      { title: '反思', dataIndex: 'reflection', render: (v: string) => asText(v) || '—' },
                    ]}
                  />
                )}
              </section>

              <section className="v2-shared-sec">
                <h3>给下一届留下的知识</h3>
                {contributions.length === 0 ? (
                  <div className="meta">还没有共建贡献。</div>
                ) : (
                  <Table
                    size="small"
                    rowKey="id"
                    pagination={false}
                    dataSource={contributions}
                    columns={[
                      { title: '类型', dataIndex: 'post_type', width: 100 },
                      { title: '标题', dataIndex: 'title' },
                      { title: '内容', dataIndex: 'body', render: (v: string) => asText(v).slice(0, 80) },
                    ]}
                  />
                )}
              </section>

              {hiddenScopes.length ? (
                <section className="v2-shared-sec">
                  <Alert
                    type="info"
                    showIcon
                    message="有部分内容按学校设置未展示"
                    description={`以下维度已由学校或学生关闭：${hiddenScopes.join('、')}。如需了解，请直接联系班主任。`}
                  />
                </section>
              ) : null}

              <section className="v2-shared-sec">
                <h3>给老师留一句话</h3>
                {sent ? (
                  <Alert
                    type="success"
                    showIcon
                    message="已收到，谢谢"
                    description="您的话会直接出现在孩子的工作台里，老师也能看到。"
                  />
                ) : (
                  <>
                    <Radio.Group
                      value={kind}
                      onChange={(e) => setKind(e.target.value)}
                      optionType="button"
                      buttonStyle="solid"
                      options={[
                        { value: 'ack', label: '看过了' },
                        { value: 'praise', label: '想说两句' },
                        { value: 'concern', label: '有点疑问' },
                        { value: 'suggest', label: '提个建议' },
                      ]}
                    />
                    <Input.TextArea
                      style={{ marginTop: 10 }}
                      rows={3}
                      maxLength={1000}
                      value={content}
                      onChange={(e) => setContent(e.target.value)}
                      placeholder="哪怕只是一句「看过了」，老师也会知道您关注了孩子的成长。"
                    />
                    {fbError ? (
                      <div style={{ color: '#cf1322', marginTop: 6 }}>{fbError}</div>
                    ) : null}
                    <Button
                      type="primary"
                      style={{ marginTop: 10 }}
                      loading={sending}
                      onClick={() => void sendFeedback()}
                    >
                      提交
                    </Button>
                    <div className="meta" style={{ marginTop: 8 }}>
                      这里只做沟通，不打分、不生成任何评价结论。
                    </div>
                  </>
                )}
              </section>

              {myFeedback.length ? (
                <section className="v2-shared-sec">
                  <h3>我留过的话</h3>
                  <Space direction="vertical" style={{ width: '100%' }}>
                    {myFeedback.map((f) => (
                      <div key={asText(f.id)}>
                        <Tag>{asText(f.kind)}</Tag>
                        <span>{asText(f.content)}</span>
                        <div className="meta">{asText(f.created_at).slice(0, 10)}</div>
                      </div>
                    ))}
                  </Space>
                </section>
              ) : null}
            </>
          ) : !loading ? (
            <div className="v2-shared-error">
              <Empty description={error || '链接已失效或已关闭'} />
              <p>学期简报由班主任或学生本人生成。如需查看，请联系班主任重新获取链接。</p>
              <Link to="/"><Button>返回公开首页</Button></Link>
            </div>
          ) : null}
        </Spin>
        <div className="v2-shared-foot">
          <SafetyCertificateOutlined /> 本页面只展示该生自己的成长轨迹，不含分数、排名与他人数据；请勿转发。
          <DeveloperCredit variant="inline" />
        </div>
      </div>
    </div>
  );
}
