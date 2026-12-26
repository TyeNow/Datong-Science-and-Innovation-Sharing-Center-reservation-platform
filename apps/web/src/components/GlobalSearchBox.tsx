import { Empty, Input, Spin, Tag } from 'antd';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { v2extApi, type V2Row } from '../services/v2ext';
import { searchKindLabel } from '../lib/search-kinds';
import { resultPath, searchFeatures } from '../lib/search-index';
import { getUser } from '../stores/session';

/**
 * 顶栏全局搜索（V2.9.6）：
 *  - 命中两类：① 后端 /v2-ext/search 的业务数据（课题/随手记/共建/成果/参赛/人员）；
 *              ② 本地功能索引（页面与深层入口，含"候补/推荐/导出"等别名）。
 *  - 每条结果都可点击跳转到对应路由；支持 ↑ ↓ 选中 + 回车 + Esc。
 *  - 服务端已按角色做数据范围隔离，前端功能索引用当前用户角色过滤。
 *  - 防抖 300ms + 请求序号，避免快速输入导致旧结果覆盖新结果。
 */
type Row = V2Row & { _href?: string | null };

export function GlobalSearchBox() {
  const nav = useNavigate();
  const role = getUser()?.role ?? 'student';
  const [kw, setKw] = useState('');
  const [dataItems, setDataItems] = useState<V2Row[]>([]);
  const [loading, setLoading] = useState(false);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const seq = useRef(0);

  // 功能命中是纯本地计算，无需防抖，输入即出。
  const featureItems = useMemo(() => searchFeatures(kw, role), [kw, role]);

  // 合并：功能在前（用户更要找入口），数据在后；逐条计算跳转目标，跳不了的过滤掉。
  const rows = useMemo<Row[]>(() => {
    const merged: Row[] = [...featureItems, ...dataItems];
    return merged
      .map((r) => ({ ...r, _href: resultPath(r, role) }))
      .filter((r) => !!r._href);
  }, [featureItems, dataItems, role]);

  useEffect(() => {
    setActive(0);
  }, [kw]);

  useEffect(() => {
    const value = kw.trim();
    if (!value) {
      setDataItems([]);
      setOpen(false);
      setLoading(false);
      return;
    }
    const my = ++seq.current;
    setLoading(true);
    const timer = window.setTimeout(async () => {
      try {
        const r = await v2extApi.search(value);
        if (my !== seq.current) return; // 已有更新的请求，丢弃本次结果
        setDataItems(r.items ?? []);
        setOpen(true);
      } catch {
        if (my === seq.current) {
          setDataItems([]);
        }
        // 后端检索失败不应影响本地功能命中：仍保持下拉可见。
        if (my === seq.current) setOpen(true);
      } finally {
        if (my === seq.current) setLoading(false);
      }
    }, 300);
    return () => window.clearTimeout(timer);
  }, [kw]);

  function go(row: Row) {
    if (!row._href) return;
    setOpen(false);
    setKw('');
    setDataItems([]);
    nav(row._href);
  }

  function onKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setOpen(true);
      setActive((i) => (rows.length ? Math.min(i + 1, rows.length - 1) : 0));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActive((i) => Math.max(i - 1, 0));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (open && rows[active]) go(rows[active]);
    } else if (e.key === 'Escape') {
      setOpen(false);
    }
  }

  return (
    <div className="kc-global-search">
      <Input
        allowClear
        value={kw}
        placeholder="搜索功能 / 课题 / 记录"
        aria-label="全局搜索"
        onChange={(e) => setKw(e.target.value)}
        onFocus={() => { if (kw.trim()) setOpen(true); }}
        onBlur={() => window.setTimeout(() => setOpen(false), 150)}
        onKeyDown={onKeyDown}
        suffix={loading ? <Spin size="small" /> : undefined}
      />
      {open && kw.trim() ? (
        <div className="surface kc-global-search-panel" role="listbox">
          {rows.length === 0 ? (
            <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="没有匹配的功能或内容" />
          ) : (
            rows.map((r, i) => (
              <div
                className={`kc-global-search-row ${i === active ? 'is-active' : ''}`}
                key={`${String(r.kind)}-${String(r.id)}-${i}`}
                role="option"
                aria-selected={i === active}
                tabIndex={-1}
                onMouseEnter={() => setActive(i)}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => go(r)}
              >
                <Tag color={r.kind === 'feature' ? 'gold' : 'blue'}>
                  {r.kind === 'feature' ? '功能' : searchKindLabel(r.kind)}
                </Tag>
                <span className="kc-global-search-title">{String(r.title ?? '未命名')}</span>
                {r.excerpt ? <span className="meta">{String(r.excerpt).slice(0, 30)}</span> : null}
              </div>
            ))
          )}
          <div className="kc-global-search-hint">↑ ↓ 选择 · 回车跳转 · Esc 关闭</div>
        </div>
      ) : null}
    </div>
  );
}
