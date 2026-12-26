import { Button, Empty, Input, Space, Tag } from 'antd';
import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { v2extApi, type V2Row } from '../../../services/v2ext';
import { searchKindLabel } from '../../../lib/search-kinds';
import { resultPath, searchFeatures } from '../../../lib/search-index';
import { getUser } from '../../../stores/session';
import { LoadBox, Panel, StatCard, asList, asText, fmtDay, notifyErr, notifyOk, useLoader } from './HubCommon';

export function OverviewPanel(props: { onNavigate: (tab: string) => void }) {
  const { data, loading, error, reload } = useLoader(() => v2extApi.overview(), []);
  const nav = useNavigate();
  const role = getUser()?.role ?? 'student';
  const [kw, setKw] = useState('');
  const [query, setQuery] = useState(''); // 已提交检索的词，功能命中据此即时计算
  const [results, setResults] = useState<V2Row[] | null>(null);
  const [searching, setSearching] = useState(false);

  // 功能命中（本地、即时），与后端数据一起展示；逐条计算跳转目标，跳不了的过滤掉。
  const featureHits = useMemo(
    () => (query.trim() ? searchFeatures(query, role, 6) : []),
    [query, role],
  );
  const rows = useMemo(() => {
    const merged = [...featureHits, ...(results ?? [])];
    return merged
      .map((r) => ({ r, href: resultPath(r, role) }))
      .filter((x) => !!x.href);
  }, [featureHits, results, role]);

  async function doSearch() {
    if (!kw.trim()) {
      setResults(null);
      setQuery('');
      return;
    }
    setQuery(kw.trim());
    setSearching(true);
    try {
      const r = await v2extApi.search(kw.trim());
      setResults(r.items);
    } catch (e) {
      setResults([]); // 后端失败仍保留本地功能命中
      notifyErr(e instanceof Error ? e.message : '搜索失败');
    } finally {
      setSearching(false);
    }
  }

  function go(href: string) {
    nav(href);
  }

  const cards = data?.cards ?? {};
  const statDefs: { label: string; key: string; hint: string; tone: string }[] = [
    { label: '课题总数', key: 'projects', hint: '含归档与结题', tone: 'blue' },
    { label: '进行中课题', key: 'active_projects', hint: 'active 状态', tone: 'green' },
    { label: '实验档案', key: 'records', hint: '版本化记录', tone: 'blue' },
    { label: '随手记', key: 'quick', hint: '碎片灵感', tone: 'gold' },
    { label: '共建内容', key: 'posts', hint: '班级共享', tone: 'purple' },
    { label: '待审共建', key: 'pending_posts', hint: '需要审核', tone: 'gold' },
    { label: '量表样本', key: 'scales', hint: '本学年', tone: 'cyan' },
    { label: '有效分享', key: 'shares', hint: '未过期链接', tone: 'green' },
    { label: '协作评论', key: 'comments', hint: '评论与回复', tone: 'purple' },
  ];

  return (
    <div className="v2hub-stack">
      <LoadBox loading={loading} error={error} onRetry={reload} minHeight={160}>
        <div className="v2hub-stats">
          {statDefs.map((s) => (
            <StatCard key={s.key} label={s.label} value={cards[s.key] ?? 0} hint={s.hint} tone={s.tone} />
          ))}
        </div>
      </LoadBox>

      <div className="v2hub-two-col">
        <Panel title="模块速达" extra={<span className="meta">点击进入增强工作台对应模块</span>}>
          <div className="v2hub-modules">
            {(data?.modules ?? []).map((m) => (
              <button key={m.key} className="v2hub-module" onClick={() => props.onNavigate(m.key)}>
                <strong>{m.label}</strong>
                <span>{m.hint}</span>
              </button>
            ))}
          </div>
        </Panel>

        <Panel title="全局搜索" extra={<span className="meta">功能 / 课题 / 随手记 / 共建 · 点击直达</span>}>
          <Space.Compact style={{ width: '100%' }}>
            <Input
              placeholder="输入功能名或关键词，回车检索"
              value={kw}
              allowClear
              onChange={(e) => setKw(e.target.value)}
              onPressEnter={() => void doSearch()}
            />
            <Button type="primary" loading={searching} onClick={() => void doSearch()}>
              搜索
            </Button>
          </Space.Compact>
          <div className="v2hub-list" style={{ marginTop: 10, maxHeight: 230, overflow: 'auto' }}>
            {results === null && !query.trim() ? (
              <div className="meta" style={{ padding: '12px 0' }}>输入功能名或关键词后回车，可检索全部功能入口与业务内容，点击结果直接跳转。</div>
            ) : rows.length === 0 ? (
              <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="没有匹配的功能或内容" />
            ) : (
              rows.map(({ r, href }, i) => (
                <div
                  className="v2hub-list-row"
                  key={`${String(r.kind)}-${String(r.id)}-${i}`}
                  role="button"
                  tabIndex={0}
                  style={{ cursor: 'pointer' }}
                  onClick={() => go(href!)}
                  onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); go(href!); } }}
                >
                  <Tag color={r.kind === 'feature' ? 'gold' : 'blue'}>
                    {r.kind === 'feature' ? '功能' : searchKindLabel(r.kind)}
                  </Tag>
                  <span>{asText(r.title, '未命名')}</span>
                  <span className="meta">{asText(r.excerpt).slice(0, 40)}</span>
                </div>
              ))
            )}
          </div>
        </Panel>
      </div>

      <div className="v2hub-two-col">
        <Panel title="最近动态">
          {asList(data?.feed).length === 0 ? (
            <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="暂无动态" />
          ) : (
            <div className="v2hub-list">
              {asList(data?.feed).slice(0, 8).map((f, i) => (
                <div className="v2hub-list-row" key={i}>
                  <span className="v2hub-dot" />
                  <span>{asText(f.title)}</span>
                  <span className="meta">{asText(f.actor_name)} · {fmtDay(f.created_at)}</span>
                </div>
              ))}
            </div>
          )}
        </Panel>
        <Panel
          title="我的通知"
          extra={
            <Button
              size="small"
              type="link"
              onClick={() => void v2extApi.markRead().then(() => {
                notifyOk('已全部标为已读');
                reload();
              }).catch(() => notifyErr('操作失败'))}
            >
              全部已读
            </Button>
          }
        >
          {asList(data?.notices).length === 0 ? (
            <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="暂无通知" />
          ) : (
            <div className="v2hub-list">
              {asList(data?.notices).map((n, i) => (
                <div className="v2hub-list-row" key={i}>
                  <Tag color={n.is_read ? 'default' : 'orange'}>{n.is_read ? '已读' : '未读'}</Tag>
                  <span>{asText(n.title)}</span>
                  <span className="meta">{fmtDay(n.created_at)}</span>
                </div>
              ))}
            </div>
          )}
        </Panel>
      </div>
    </div>
  );
}
