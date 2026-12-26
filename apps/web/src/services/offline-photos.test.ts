import { readFileSync } from 'fs';
import { describe, expect, it } from 'vitest';
import { PHOTO_LIMITS, photoQuotaDecision } from './offline-photos';

const read = (name: string) => readFileSync(new URL(name, import.meta.url), 'utf8');
const photos = read('./offline-photos.ts');
const queue = read('./offline-queue.ts');
const bar = read('../components/OfflineQueue.tsx');
const session = read('../pages/v2/hub/SessionPanel.tsx');

describe('弱网照片暂存 · 配额（纯函数，node 环境也能跑）', () => {
  const img = (size: number) => ({ type: 'image/jpeg', size });

  it('拒绝非图片、空文件与超过 10MB 的单张', () => {
    expect(photoQuotaDecision({ type: 'application/pdf', size: 100 }, []).accept).toBe(false);
    expect(photoQuotaDecision(img(0), []).accept).toBe(false);
    expect(photoQuotaDecision(img(PHOTO_LIMITS.maxFileBytes + 1), []).accept).toBe(false);
  });

  it('正常图片直接收下', () => {
    expect(photoQuotaDecision(img(1024), [])).toEqual({ accept: true, dropCount: 0 });
  });

  it('总容量超限时丢最旧的，而不是拒绝新拍的', () => {
    const existing = Array.from({ length: 6 }, () => ({ size: 12 * 1024 * 1024 }));
    // 6 张 12MB 已超过 60MB 上限，需要先丢到能塞下新图
    const d = photoQuotaDecision(img(1024), existing);
    expect(d.accept).toBe(true);
    expect(d.dropCount).toBeGreaterThan(0);
  });

  it('超过条数上限时按最旧优先淘汰', () => {
    const existing = Array.from({ length: PHOTO_LIMITS.maxItems }, () => ({ size: 1024 }));
    expect(photoQuotaDecision(img(1024), existing).dropCount).toBe(1);
  });
});

describe('弱网照片暂存 · 链路守卫', () => {
  it('照片存 IndexedDB，不塞 localStorage', () => {
    expect(photos).toContain("indexedDB.open");
    expect(photos).toContain('blob: Blob');
    expect(photos).toContain('PHOTO_LIMITS');
  });

  it('上传成功后回写 key，重试不重复上传同一张', () => {
    expect(photos).toContain('markUploaded');
    expect(photos).toMatch(/if \(p\.key\)[\s\S]{0,160}out\.keys\.push\(p\.key\)/);
  });

  it('补传签到前先收集照片 key，再合并进 checkin_images', () => {
    const collectAt = queue.indexOf('collectPhotoKeys(item.session_id)');
    const submitAt = queue.indexOf('apiFetch(item.path');
    expect(collectAt).toBeGreaterThan(-1);
    // 顺序是硬约束：后端签到覆盖 checkin_images，先签到再传照片永远进不了档
    expect(collectAt).toBeLessThan(submitAt);
    expect(queue).toContain('checkin_images: [...new Set([');
  });

  it('只有签到成功才删本地照片', () => {
    expect(queue).toContain('if (photoIds.length) await deletePhotos(photoIds)');
    expect(queue).toContain('session_id?: string');
  });

  it('断网时签到与照片一起留在队列，不发出半条签到', () => {
    expect(queue).toContain('现场照片尚未上传，网络恢复后连同签到一起补传');
  });

  it('离线选图走本机暂存，签到条目带上 session_id', () => {
    expect(session).toContain('await putPhoto(file, sessionId)');
    expect(session).toContain('session_id: sessionId');
    expect(session).toContain('const collected = await collectPhotoKeys(sessionId)');
  });

  it('UI 不再说「照片仍需联网上传」，并显示暂存张数', () => {
    expect(bar).not.toContain('现场照片体积较大，仍需联网上传');
    expect(bar).toContain('张照片');
    expect(session).not.toContain('需联网上传');
    expect(session).toContain('本机暂存 {stagedPhotos} 张现场照片');
  });
});
