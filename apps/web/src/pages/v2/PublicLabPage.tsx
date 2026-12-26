import { Alert, Button, Empty, Spin, Table, Tag } from 'antd';
import { DeveloperCredit } from '../../components/DeveloperCredit';
import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { SafetyCertificateOutlined } from '../../icons';
import { suiteApi, type SuiteRow } from '../../services/suite';
import { formatTime } from '../../lib/format';
import { asList, asText } from './hub/HubCommon';

/**
 * 实验室二维码落地页（灵感 3 / 6）
 *
 * 贴在实验室门口的码，扫码即可看到：今天谁在用、这间实验室有什么设备与风险、
 * 最近在这里做了什么。匿名可访问——门口的人不一定有账号。
 */
export function PublicLabPage() {
  const { labId = '' } = useParams();
  const [data, setData] = useState<SuiteRow | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let alive = true;
    suiteApi
      .labQrPayload(labId)
      .then((d) => { if (alive) setData(d); })
      .catch((e: unknown) => { if (alive) setError(e instanceof Error ? e.message : '无法获取信息'); })
      .finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
  }, [labId]);

  const lab = (data?.lab ?? null) as SuiteRow | null;
  const today = asList<SuiteRow>(data?.today);
  const recent = asList<SuiteRow>(data?.recent);

  return (
    <div className="v2-shared-page">
      <div className="v2-shared-wrap">
        <Spin spinning={loading}>
          {lab ? (
            <>
              <header className="v2-shared-head">
                <h1>{asText(lab.name)}</h1>
                <p>
                  实验室编号 {asText(lab.room_code)}
                  {asText(lab.open_status) === 'open' ? ' · 开放中' : ' · 未开放'}
                </p>
              </header>

              {asList<string>(lab.hazards).length > 0 ? (
                <Alert
                  type="warning"
                  showIcon
                  message="安全提示"
                  description={
                    <div>
                      本实验室涉及以下风险项，请遵守现场规范：
                      {asList<string>(lab.hazards).map((h) => (
                        <Tag key={h} color="orange">{h}</Tag>
                      ))}
                    </div>
                  }
                  style={{ marginBottom: 16 }}
                />
              ) : null}

              <section className="v2-shared-sec">
                <h3>今天在这里</h3>
                {today.length === 0 ? (
                  <div className="meta">今天暂无已批准的预约。</div>
                ) : (
                  <Table
                    size="small"
                    rowKey="id"
                    pagination={false}
                    dataSource={today}
                    columns={[
                      { title: '时间', dataIndex: 'starts_at', width: 150, render: (v: string) => formatTime(v) },
                      { title: '使用者', dataIndex: 'user_name', width: 110 },
                      { title: '班级', dataIndex: 'class_name', render: (v: string) => asText(v) || '—' },
                    ]}
                  />
                )}
              </section>

              <section className="v2-shared-sec">
                <h3>最近的实验</h3>
                {recent.length === 0 ? (
                  <div className="meta">还没有实验记录。</div>
                ) : (
                  <Table
                    size="small"
                    rowKey="id"
                    pagination={{ pageSize: 6, showSizeChanger: false }}
                    dataSource={recent}
                    columns={[
                      { title: '日期', dataIndex: 'session_date', width: 110, render: (v: string) => asText(v).slice(0, 10) },
                      { title: '状态', dataIndex: 'status', width: 90 },
                      { title: '学生', dataIndex: 'student_name', width: 110, render: (v: string) => asText(v) || '—' },
                      { title: '课题', dataIndex: 'project_title', render: (v: string) => asText(v) || '—' },
                    ]}
                  />
                )}
              </section>
            </>
          ) : !loading ? (
            <div className="v2-shared-error">
              <Empty description={error || '实验室不存在'} />
              <Link to="/"><Button>返回公开首页</Button></Link>
            </div>
          ) : null}
        </Spin>
        <div className="v2-shared-foot">
          <SafetyCertificateOutlined /> 本页面只展示实验室的公开信息，不含预约详情与个人信息。
          <DeveloperCredit variant="inline" />
        </div>
      </div>
    </div>
  );
}
