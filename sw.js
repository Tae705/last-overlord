// 서비스 워커: 한 번 열어 본 파일은 기기에 보관 → 인터넷이 끊겨도 실행, 홈 화면 앱으로 설치 가능
// 코드(html·js·css)는 늘 새 버전을 먼저 받아 오고, 실패하면 보관본을 쓴다. 그림은 보관본을 먼저 쓴다.
const CACHE = 'tlo-202612090049';
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener('fetch', (e) => {
  const req = e.request; if (req.method !== 'GET') return;
  const url = new URL(req.url);
  const same = url.origin === self.location.origin, font = /fonts\.(googleapis|gstatic)\.com$/.test(url.hostname);
  if (!same && !font) return;
  const put = (res) => { if (res && (res.ok || res.type === 'opaque')) { const c = res.clone(); caches.open(CACHE).then((ca) => ca.put(req, c)); } return res; };
  if (font || /\.(png|jpg|webp|woff2?)$/.test(url.pathname)) {
    e.respondWith(caches.match(req).then((hit) => hit || fetch(req).then(put)));
  } else {
    e.respondWith(fetch(req).then(put).catch(() => caches.match(req).then((hit) => hit || caches.match(new URL('index.html', req.url)))));
  }
});
