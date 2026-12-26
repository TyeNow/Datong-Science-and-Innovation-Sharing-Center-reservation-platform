import { ApiError, apiFetch } from '../lib/http';

/**
 * V2.4 · 弱网现场模式：现场照片本地暂存（灵感 #127-3）
 *
 * 之前只把签到码 / 文字记录塞 localStorage，照片必须联网才能传。现场网络一断，
 * 照片就丢了——而这恰恰是最需要留证据的时候。这里改成用 IndexedDB 存 Blob：
 * localStorage 装不下 10MB 图片，IndexedDB 可以，且刷新页面不丢。
 *
 * 一个关键的真实约束：后端签到时是**覆盖** checkin_images，且签到后会话状态变了
 * 就不能再补。所以补传顺序必须是「先传照片拿 key → 再把 keys 一起提交签到」，
 * 不能反过来。为了避免「照片传成功了、签到失败，下次重试又传一遍」，
 * 上传成功后会把服务端 key 回写进本地记录（markUploaded），
 * 重试时直接复用 key，直到签到成功才真正删除本地 Blob。
 *
 * 不进队列的孤儿照片不会被上传：只有存在对应签到条目时才补传，
 * 避免产生「文件已在服务端、却没有任何会话引用」的垃圾。
 */

export interface StoredPhoto {
  id: string;
  session_id: string;
  file_name: string;
  mime: string;
  size: number;
  created_at: string;
  /** 已上传成功的服务端 key；有值时不再重复上传。 */
  key?: string;
  blob: Blob;
}

export const PHOTO_LIMITS = {
  maxFileBytes: 10 * 1024 * 1024,
  maxItems: 30,
  maxTotalBytes: 60 * 1024 * 1024,
};

const DB_NAME = 'datong.v24.offline.photos';
const STORE = 'photos';
const VERSION = 1;

/** 配额判定抽成纯函数：前端单测跑在 node 里没有 IndexedDB，这里可以独立验证。 */
export function photoQuotaDecision(
  file: { type: string; size: number },
  existing: { size: number }[],
): { accept: boolean; reason?: string; dropCount: number } {
  if (!file.type || !file.type.startsWith('image/')) {
    return { accept: false, reason: '不是图片文件', dropCount: 0 };
  }
  if (file.size > PHOTO_LIMITS.maxFileBytes) {
    return { accept: false, reason: '单张超过 10MB，已跳过', dropCount: 0 };
  }
  if (file.size <= 0) {
    return { accept: false, reason: '空文件，已跳过', dropCount: 0 };
  }
  let total = existing.reduce((s, x) => s + x.size, 0);
  let drop = 0;
  const ordered = [...existing];
  while (
    drop < ordered.length &&
    (ordered.length - drop + 1 > PHOTO_LIMITS.maxItems ||
      total + file.size > PHOTO_LIMITS.maxTotalBytes)
  ) {
    total -= ordered[drop].size;
    drop += 1;
  }
  if (
    ordered.length - drop + 1 > PHOTO_LIMITS.maxItems ||
    total + file.size > PHOTO_LIMITS.maxTotalBytes
  ) {
    return { accept: false, reason: '本地暂存已满', dropCount: 0 };
  }
  return { accept: true, dropCount: drop };
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('当前浏览器不支持本地暂存'));
      return;
    }
    const req = indexedDB.open(DB_NAME, VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE)) {
        db.createObjectStore(STORE, { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('本地暂存打开失败'));
  });
}

function tx<T>(mode: IDBTransactionMode, work: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return openDb().then(
    (db) =>
      new Promise<T>((resolve, reject) => {
        const t = db.transaction(STORE, mode);
        const req = work(t.objectStore(STORE));
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error ?? new Error('本地暂存读写失败'));
        t.oncomplete = () => db.close();
      }),
  );
}

function changed() {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('offline-photo-change'));
  }
}

export async function listPhotos(sessionId?: string): Promise<StoredPhoto[]> {
  const all = await tx<StoredPhoto[]>('readonly', (s) => s.getAll() as IDBRequest<StoredPhoto[]>);
  const items = Array.isArray(all) ? all : [];
  const filtered = sessionId ? items.filter((p) => p.session_id === sessionId) : items;
  return filtered.sort((a, b) => a.created_at.localeCompare(b.created_at));
}

export async function photoStats(sessionId?: string): Promise<{ count: number; bytes: number }> {
  const items = await listPhotos(sessionId);
  return { count: items.length, bytes: items.reduce((s, p) => s + p.size, 0) };
}

/** 加入本地暂存：超限时丢最旧的，现场不能因为队列满而卡住。 */
export async function putPhoto(
  file: File,
  sessionId: string,
): Promise<{ ok: boolean; reason?: string; dropped?: number }> {
  let existing: StoredPhoto[] = [];
  try {
    existing = await listPhotos();
  } catch (e) {
    return { ok: false, reason: e instanceof Error ? e.message : '本地暂存不可用' };
  }
  const decision = photoQuotaDecision(file, existing);
  if (!decision.accept) return { ok: false, reason: decision.reason };
  if (decision.dropCount > 0) {
    await deletePhotos(existing.slice(0, decision.dropCount).map((p) => p.id));
  }
  const item: StoredPhoto = {
    id: crypto.randomUUID(),
    session_id: sessionId,
    file_name: file.name || '现场照片.jpg',
    mime: file.type,
    size: file.size,
    created_at: new Date().toISOString(),
    blob: file,
  };
  try {
    await tx('readwrite', (s) => s.put(item) as IDBRequest<IDBValidKey>);
    changed();
    return { ok: true, dropped: decision.dropCount };
  } catch (e) {
    return { ok: false, reason: e instanceof Error ? e.message : '本地暂存写入失败' };
  }
}

export async function markUploaded(id: string, key: string): Promise<void> {
  const all = await tx<StoredPhoto[]>('readonly', (s) => s.getAll() as IDBRequest<StoredPhoto[]>);
  const found = (all || []).find((p) => p.id === id);
  if (!found) return;
  await tx('readwrite', (s) => s.put({ ...found, key }) as IDBRequest<IDBValidKey>);
}

export async function deletePhotos(ids: string[]): Promise<void> {
  if (!ids.length) return;
  await tx('readonly', (s) => s.getAll() as IDBRequest<StoredPhoto[]>); // 确保库已建好
  await openDb().then(
    (db) =>
      new Promise<void>((resolve, reject) => {
        const t = db.transaction(STORE, 'readwrite');
        const store = t.objectStore(STORE);
        for (const id of ids) store.delete(id);
        t.oncomplete = () => {
          db.close();
          resolve();
        };
        t.onerror = () => reject(t.error ?? new Error('清理本地照片失败'));
      }),
  );
  changed();
}

export async function clearPhotos(): Promise<void> {
  await tx('readwrite', (s) => s.clear() as IDBRequest<undefined>);
  changed();
}

/** 上传单张照片，返回服务端 key。FormData 不强设 Content-Type，交给 apiFetch。 */
async function uploadOne(sessionId: string, p: StoredPhoto): Promise<string> {
  const fd = new FormData();
  fd.append('file', new File([p.blob], p.file_name, { type: p.mime }));
  const r = await apiFetch<{ key: string }>(
    `/v2-ext/suite/sessions/${sessionId}/checkin-images`,
    { method: 'POST', body: fd },
  );
  return r.key;
}

export interface CollectedPhotos {
  keys: string[];
  ids: string[];
  failed: string[];
}

/**
 * 为某次签到凑齐照片 key：已有 key 的直接复用，没传过的才上传。
 * 网络错误必须抛回上层（保留签到条目等下次重试），业务错误只丢这一张、继续签到。
 */
export async function collectPhotoKeys(sessionId: string): Promise<CollectedPhotos> {
  const photos = await listPhotos(sessionId);
  const out: CollectedPhotos = { keys: [], ids: [], failed: [] };
  for (const p of photos) {
    if (p.key) {
      out.keys.push(p.key);
      out.ids.push(p.id);
      continue;
    }
    try {
      const key = await uploadOne(sessionId, p);
      await markUploaded(p.id, key);
      out.keys.push(key);
      out.ids.push(p.id);
    } catch (e) {
      if (e instanceof ApiError && e.httpStatus === 0) throw e;
      out.failed.push(`${p.file_name}：${e instanceof Error ? e.message : '上传失败'}`);
      await deletePhotos([p.id]);
    }
  }
  return out;
}
