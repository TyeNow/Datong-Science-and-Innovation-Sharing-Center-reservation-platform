import { Button, Modal, message } from 'antd';
import { useState } from 'react';
import type { BatchResult } from '../types/api';

export type BatchAction = {
  key: string;
  label: string;
  danger?: boolean;
  /** 批量驳回等需要统一原因时带上 */
  reason?: string;
  confirm?: string;
};

/** 后台列表共用的批量操作条：先确认，再逐条执行，回报成功/跳过数。 */
export function BatchBar(props: {
  count: number;
  actions: BatchAction[];
  onRun: (action: string, reason?: string) => Promise<BatchResult>;
  onDone: () => void;
}) {
  const [busy, setBusy] = useState(false);
  return (
    <div className="row" style={{ flexWrap: 'wrap', gap: 8, margin: '4px 0 12px' }}>
      <span className="meta">已选 {props.count} 条</span>
      {props.actions.map((a) => (
        <Button
          key={a.key}
          size="small"
          danger={a.danger}
          disabled={props.count === 0 || busy}
          loading={busy}
          onClick={() =>
            Modal.confirm({
              title: `确认${a.label}选中的 ${props.count} 条？`,
              content: a.confirm || '该操作立即生效；删除后不可在界面撤销。',
              okText: '确认',
              cancelText: '取消',
              okButtonProps: { danger: a.danger },
              onOk: async () => {
                setBusy(true);
                try {
                  const r = await props.onRun(a.key, a.reason);
                  const n = r.succeeded ?? r.deleted ?? 0;
                  const skipped = r.skipped?.length ?? 0;
                  message.success(
                    `已处理 ${n} 条${skipped ? `，跳过 ${skipped} 条（${r.skipped?.[0]?.reason ?? '不符合条件'}）` : ''}`,
                  );
                  props.onDone();
                } catch (e) {
                  message.error(e instanceof Error ? e.message : '批量操作失败');
                } finally {
                  setBusy(false);
                }
              },
            })
          }
        >
          {a.label}
        </Button>
      ))}
    </div>
  );
}
