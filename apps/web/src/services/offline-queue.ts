import { useCallback, useEffect, useState } from 'react';
import { ApiError, apiFetch } from '../lib/http';
import { clearPhotos, collectPhotoKeys, deletePhotos, photoStats } from './offline-photos';

/**
 * V2.2 · 弱网现场模式（H4）
 *
 * 现场网络不稳时，签到与现场文字记录先写进 localStorage；
 * 恢复网络（online 事件 / 重新进入页面）后自动补传，页面常驻显示「待补传 N 条」。
 *
 * V2.4 起现场照片也一起暂存（IndexedDB，见 offline-photos.ts）：
 *  - 文字类记录仍走 localStorage；照片 Blob 走 IndexedDB，刷新页面不丢；
 *  - 补传签到前先把该会话的照片传上去拿 key，再把 keys 一起提交签到，
 *    因为后端签到是「覆盖」checkin_images，签到后再补照片是进不了档的；
 *  - 照片上传成功后回写 key，签到失败重试时不会重复上传同一张；
 *  - 业务错误（签到码错、状态已变）不会无限重试，补传一次失败即出队并回报原因。
 */
export type OfflineKind = 'checkin' | 'evidence';

export interface OfflineItem {
  id: string;
  kind: OfflineKind;
  label: string;
  path: string;
  body: Record<string, unknown>;
  created_at: string;
  /** 现场签到所属会话：补传时要先找到这个会话的暂存照片一起提交。 */
  session_id?: string;
}

export interface FlushResult {
  sent: number;
  failed: number;
  remaining: number;
  messages: string[];
}

const KEY = 'datong.v22.offline.v1';
const MAX_ITEMS = 200;

function readAll(): OfflineItem[] {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? (parsed as OfflineItem[]).filter((x) => x && x.id && x.path) : [];
  } catch {
    return [];
  }
}

function writeAll(items: OfflineItem[]) {
  try {
    localStorage.setItem(KEY, JSON.stringify(items.slice(0, MAX_ITEMS)));
  } catch {
    /* localStorage 写满时不阻断现场签到，本条暂存自然丢失并会在 UI 提示 */
  }
}

export function offlineList(): OfflineItem[] {
  return readAll();
}
export function offlineCount(): number {
  return readAll().length;
}

/** 加入队列：返回新条目；超出上限时丢弃最旧一条，保证现场不会因为队列满而卡住。 */
export function offlineAdd(input: Omit<OfflineItem, 'id' | 'created_at'>): OfflineItem {
  const item: OfflineItem = {
    ...input,
    id: crypto.randomUUID(),
    created_at: new Date().toISOString(),
  };
  const items = readAll();
  items.unshift(item);
  writeAll(items);
  window.dispatchEvent(new CustomEvent('offline-queue-change'));
  return item;
}

export function offlineRemove(id: string) {
  writeAll(readAll().filter((x) => x.id !== id));
  window.dispatchEvent(new CustomEvent('offline-queue-change'));
}

export function offlineClear() {
  writeAll([]);
  window.dispatchEvent(new CustomEvent('offline-queue-change'));
}

/** 多条同时触发补传时共用一个 Promise，避免重复提交同一条签到。 */
let flushing: Promise<FlushResult> | null = null;

export function flushOfflineQueue(): Promise<FlushResult> {
  if (flushing) return flushing;
  flushing = (async (): Promise<FlushResult> => {
    const result: FlushResult = { sent: 0, failed: 0, remaining: 0, messages: [] };
    const items = readAll();
    if (!navigator.onLine || items.length === 0) {
      result.remaining = items.length;
      return result;
    }
    for (const item of items) {
      let body = item.body;
      let photoIds: string[] = [];
      // 现场照片必须先传完拿到 key，才能把 keys 一起交给签到接口入档。
      // 后端签到是覆盖 checkin_images，签到之后补的照片不会进档。
      if (item.session_id && item.kind === 'checkin') {
        try {
          const collected = await collectPhotoKeys(item.session_id);
          photoIds = collected.ids;
          result.messages.push(...collected.failed);
          const existing = Array.isArray(body.checkin_images)
            ? (body.checkin_images as string[])
            : [];
          body = {
            ...body,
            checkin_images: [...new Set([...existing, ...collected.keys])],
          };
        } catch (e) {
          if (e instanceof ApiError && e.httpStatus === 0) {
            // 照片还没传上去就断网：签到必须留在队列里，下次连同照片一起补传
            result.remaining += 1;
            result.messages.push(`${item.label}：现场照片尚未上传，网络恢复后连同签到一起补传`);
            break;
          }
          result.messages.push(`${item.label}：照片补传失败，先提交签到（${e instanceof Error ? e.message : '未知原因'}）`);
        }
      }
      try {
        await apiFetch(item.path, { method: 'POST', body: JSON.stringify(body) });
        offlineRemove(item.id);
        // 只有签到真正成功才删本地照片：签到失败时重试会复用已回写的 key
        if (photoIds.length) await deletePhotos(photoIds);
        result.sent += 1;
      } catch (e) {
        if (e instanceof ApiError && e.httpStatus === 0) {
          // 网络仍不可用：留在队列里，等下一次 online 再试
          result.remaining += 1;
          result.messages.push(`${item.label}：网络未恢复，稍后自动重试`);
          break;
        }
        // 业务错误：不再重试，回报原因并出队
        offlineRemove(item.id);
        result.failed += 1;
        result.messages.push(`${item.label}：${e instanceof Error ? e.message : '补传失败'}`);
      }
    }
    result.remaining = readAll().length;
    window.dispatchEvent(new CustomEvent('offline-queue-change', { detail: result }));
    return result;
  })();
  return flushing.finally(() => {
    flushing = null;
  });
}

/** 组件内订阅队列变化，并在进入页面 / 恢复网络时自动补传。 */
export function useOfflineQueue() {
  const [items, setItems] = useState<OfflineItem[]>(() => offlineList());
  const [photos, setPhotos] = useState(0);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const sync = () => {
      setItems(offlineList());
      void photoStats().then((s) => setPhotos(s.count)).catch(() => setPhotos(0));
    };
    const onOnline = () => {
      void flushOfflineQueue().then(sync);
    };
    window.addEventListener('online', onOnline);
    window.addEventListener('offline-queue-change', sync);
    window.addEventListener('offline-photo-change', sync);
    window.addEventListener('storage', sync);
    if (navigator.onLine && offlineCount() > 0) {
      void flushOfflineQueue().then(sync);
    } else {
      sync();
    }
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline-queue-change', sync);
      window.removeEventListener('offline-photo-change', sync);
      window.removeEventListener('storage', sync);
    };
  }, []);

  const flush = useCallback(async () => {
    setBusy(true);
    try {
      const result = await flushOfflineQueue();
      setItems(offlineList());
      void photoStats().then((s) => setPhotos(s.count)).catch(() => setPhotos(0));
      return result;
    } finally {
      setBusy(false);
    }
  }, []);

  const clear = useCallback(() => {
    offlineClear();
    void clearPhotos();
    setItems([]);
    setPhotos(0);
  }, []);

  return { items, count: items.length, photos, busy, flush, clear };
}
