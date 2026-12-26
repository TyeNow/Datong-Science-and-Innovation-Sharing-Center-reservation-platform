import { Button, Empty, Spin } from 'antd';
import { DeveloperCredit } from '../../components/DeveloperCredit';
import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { SafetyCertificateOutlined } from '../../icons';
import { v2Api } from '../../services/v2';
import type { V2Report } from '../../types/v2';
import { ReportView } from './ReportView';

/** 家长限时只读报告页：匿名可访问，token 即凭证，不进入控制台外壳。 */
export function SharedReportPage() {
  const { token = '' } = useParams();
  const [report, setReport] = useState<V2Report | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let alive = true;
    v2Api.publicReport(token)
      .then((d) => { if (alive) setReport(d); })
      .catch((e: unknown) => { if (alive) setError(e instanceof Error ? e.message : '链接无法访问'); })
      .finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
  }, [token]);

  return (
    <div className="v2-shared-page">
      <div className="v2-shared-wrap">
        <Spin spinning={loading}>
          {report ? <ReportView report={report} shared /> : !loading ? (
            <div className="v2-shared-error">
              <Empty description={error || '链接已失效或已过期'} />
              <p>成长报告链接由学校教师或学生本人生成，默认 14 天有效。如需查看，请联系班主任重新获取。</p>
              <Link to="/"><Button>返回公开首页</Button></Link>
            </div>
          ) : null}
        </Spin>
        <div className="v2-shared-foot">
          <SafetyCertificateOutlined /> 本页面为只读分享，不含量表原始分数；请勿转发，过期自动失效。
          <DeveloperCredit variant="inline" />
        </div>
      </div>
    </div>
  );
}
