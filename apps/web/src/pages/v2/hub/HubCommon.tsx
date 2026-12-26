import { Alert, Button, Card, Empty, Spin, message } from 'antd';
import { useCallback, useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { ApiError } from '../../../lib/http';

export function useLoader<T>(fn: () => Promise<T>, deps: unknown[]) {
  const [data, setData] = useState<T | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [tick, setTick] = useState(0);
  const reload = useCallback(() => setTick((t) => t + 1), []);
  useEffect(() => {
    let alive = true;
    setLoading(true);
    void fn()
      .then((d) => {
        if (alive) {
          setData(d);
          setError('');
        }
      })
      .catch((e: unknown) => {
        if (alive) setError(e instanceof ApiError ? e.message : e instanceof Error ? e.message : '加载失败');
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, tick]);
  return { data, loading, error, reload };
}

export function StatCard(props: { label: string; value: number | string; hint?: string; tone?: string }) {
  return (
    <div className={`v2hub-stat v2hub-stat--${props.tone ?? 'blue'}`}>
      <div className="v2hub-stat-label">{props.label}</div>
      <div className="v2hub-stat-value">{props.value}</div>
      {props.hint ? <div className="v2hub-stat-hint">{props.hint}</div> : null}
    </div>
  );
}

export function Panel(props: { title: string; extra?: ReactNode; children: ReactNode; className?: string; style?: React.CSSProperties }) {
  return (
    <Card className={`v2hub-panel ${props.className ?? ''}`} title={props.title} extra={props.extra} size="small" style={props.style}>
      {props.children}
    </Card>
  );
}

export function LoadBox(props: {
  loading: boolean;
  error: string;
  empty?: boolean;
  emptyText?: string;
  onRetry?: () => void;
  children: ReactNode;
  minHeight?: number;
}) {
  if (props.loading) {
    return (
      <div style={{ minHeight: props.minHeight ?? 120, display: 'grid', placeItems: 'center' }}>
        <Spin tip="加载中" />
      </div>
    );
  }
  if (props.error) {
    return (
      <Alert
        type="error"
        showIcon
        message={props.error}
        action={props.onRetry ? <Button size="small" onClick={props.onRetry}>重试</Button> : undefined}
      />
    );
  }
  if (props.empty) {
    return <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={props.emptyText ?? '暂无数据'} />;
  }
  return <>{props.children}</>;
}

export function fmtDay(v: unknown): string {
  if (!v) return '—';
  const s = String(v);
  const d = new Date(s);
  if (Number.isNaN(d.getTime())) return s.slice(0, 16);
  return d.toLocaleString('zh-CN', { hour12: false }).slice(0, 16);
}

export function asText(v: unknown, fallback = ''): string {
  return v == null ? fallback : String(v);
}

export function asList<T = Record<string, unknown>>(v: unknown): T[] {
  return Array.isArray(v) ? (v as T[]) : [];
}

export function notifyOk(msg: string) {
  message.success(msg);
}
export function notifyErr(msg: string) {
  message.error(msg);
}
