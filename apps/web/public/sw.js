/* eslint-disable no-restricted-globals */
/**
 * V2.0 正式版 · Service Worker
 *
 * 策略（刻意保守，不能把线上系统做坏）：
 *   - 应用壳（HTML）：网络优先，失败回落缓存。保证发版后用户能拿到新版本，
 *     而不是被旧缓存卡住。
 *   - 静态资源（js/css/字体/图标）：缓存优先 + 后台更新。带 hash 的构建产物
 *     内容不变，缓存优先是安全的。
 *   - API 请求：一律不缓存。预约、审核这类写操作绝不能被缓存重放；
 *     读操作也宁可多走一次网络，也不要给用户看过期数据。
 *   - 导航请求离线时：回落到缓存的应用壳，让 PWA 至少能显示界面并提示无网络。
 */

const VERSION = 'v2.0.0-20261110';
const SHELL_CACHE = `kc-shell-${VERSION}`;
const ASSET_CACHE = `kc-asset-${VERSION}`;
const OFFLINE_URL = '/offline.html';

const SHELL_ASSETS = [
  '/',
  '/offline.html',
  '/manifest.webmanifest',
  '/brand/pwa-192.png',
  '/brand/pwa-512.png',
  '/brand/favicon.png',
];

/** 只对同源、GET、非 API 的请求做缓存处理。 */
function isCacheable(request) {
  if (request.method !== 'GET') return false;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return false;
  if (url.pathname.startsWith('/api/')) return false;
  if (url.pathname.startsWith('/res/api/')) return false;
  return true;
}

function isStaticAsset(url) {
  return /\.(?:js|mjs|css|woff2?|ttf|png|jpe?g|svg|webp|ico|gif)$/i.test(url.pathname);
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(SHELL_CACHE)
      .then((cache) => cache.addAll(SHELL_ASSETS).catch(() => undefined))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((k) => k !== SHELL_CACHE && k !== ASSET_CACHE)
            .map((k) => caches.delete(k)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('message', (event) => {
  // 页面发来「跳过等待」时立即接管，避免用户被旧版本卡住。
  if (event.data === 'SKIP_WAITING') self.skipWaiting();
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (!isCacheable(request)) return;

  const url = new URL(request.url);

  // 导航请求：网络优先 → 缓存的应用壳 → 离线提示页
  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request)
        .then((response) => {
          const copy = response.clone();
          caches.open(SHELL_CACHE).then((cache) => cache.put('/', copy)).catch(() => undefined);
          return response;
        })
        .catch(async () => {
          const cache = await caches.open(SHELL_CACHE);
          const cached = (await cache.match('/')) || (await cache.match('/index.html'));
          return cached || (await cache.match(OFFLINE_URL)) || Response.error();
        }),
    );
    return;
  }

  // 静态资源：缓存优先 + 后台更新
  if (isStaticAsset(url)) {
    event.respondWith(
      caches.match(request).then((cached) => {
        const network = fetch(request)
          .then((response) => {
            if (response && response.status === 200) {
              const copy = response.clone();
              caches.open(ASSET_CACHE).then((cache) => cache.put(request, copy)).catch(() => undefined);
            }
            return response;
          })
          .catch(() => cached);
        return cached || network;
      }),
    );
  }
});
