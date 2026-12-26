/* 独立体验站：禁用离线缓存，避免影响 GitHub Pages 更新 */
self.addEventListener("install", function () { self.skipWaiting(); });
self.addEventListener("activate", function () { self.clients.claim(); });
