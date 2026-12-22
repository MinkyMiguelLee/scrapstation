/* ============================================================
 * SCRAP STATION — GRAVEYARD-09 Service Worker (PWA, 2026-12-22 추가)
 * ------------------------------------------------------------
 *  · 캐시 이름: gy09-v2.0.0
 *      → index.html 최상단의 APP_VER('v2.0.0')와 맞춘다.
 *        게임 버전을 올릴 때 이 문자열도 함께 올리면 activate 단계에서 구버전 캐시가 깨끗이 지워진다.
 *  · 전략: 같은 출처의 GET 요청은 **Network-First**.
 *      1) 항상 네트워크에 먼저 요청해 최신 파일을 받는다. (게임 업데이트가 새로고침 즉시 반영)
 *      2) 성공(ok)하면 응답을 복사해 캐시에 최신본으로 덮어쓴다.
 *      3) 네트워크가 실패(오프라인·타임아웃)하면 캐시에서 꺼내 응답한다.
 *         페이지 이동 요청이고 캐시에도 없으면 index.html 셸로 폴백한다.
 *  · /api/ 와 /.netlify/ 요청은 게임 데이터(저장·랭킹·인증·함수)이므로 **절대 캐시하지 않고**
 *    event.respondWith()를 호출하지 않은 채 곧바로 네트워크로 통과시킨다.
 *  · install  : 새 Service Worker를 기다리지 않고 바로 활성화(self.skipWaiting)
 *  · activate : 현재 캐시(CACHE_NAME)를 제외한 옛 버전 캐시를 모두 삭제하고,
 *               열려 있는 탭을 새 Service Worker가 즉시 제어(self.clients.claim)
 * ============================================================ */

const CACHE_NAME = 'gy09-v2.0.1';

/* install 단계에서 미리 받아 둘 최소 셸(오프라인 첫 실행용).
 * 이미지는 용량이 크므로 여기 넣지 않고, 게임을 한 번 실행하며 Network-First로 하나씩 캐시된다. */
const PRECACHE_URLS = [
  '/',
  '/index.html',
  '/manifest.webmanifest'
];

/* ── install: 핵심 셸 프리캐시 → 즉시 활성화 대기 해제 ───────────── */
self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      // addAll은 하나라도 실패하면 전체가 거부되므로, 일부 파일이 없어도 설치는 이어지게 catch 한다
      .then((cache) => cache.addAll(PRECACHE_URLS).catch(() => {}))
      .then(() => self.skipWaiting())
  );
});

/* ── activate: 구버전 캐시 정리 → 열린 탭 즉시 장악 ───────────── */
self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(
        keys
          .filter((key) => key !== CACHE_NAME)   // gy09- 로 시작하는 예전 버전 캐시 포함 전부 정리
          .map((key) => caches.delete(key))
      ))
      .then(() => self.clients.claim())
  );
});

/* ── fetch: Network-First + API/Netlify 제외 ───────────────────── */
self.addEventListener('fetch', (event) => {
  const req = event.request;
  const url = new URL(req.url);

  // 1) GET이 아니거나(저장 POST 등) 다른 출처(Google Fonts, jsDelivr CDN 등)는
  //    Service Worker가 관여하지 않고 브라우저 기본 처리에 맡긴다.
  if (req.method !== 'GET' || url.origin !== self.location.origin) return;

  // 2) 게임 데이터·서버 함수 요청은 절대 캐시하지 않고 바로 네트워크로 통과.
  //    (/api, /api/..., /.netlify/... 모두 해당)
  if (
    url.pathname === '/api' ||
    url.pathname.startsWith('/api/') ||
    url.pathname.startsWith('/.netlify/')
  ) {
    return;
  }

  // 3) 그 외 동일 출처 GET: Network-First
  event.respondWith(
    fetch(req)
      .then((res) => {
        // 정상 응답(200~299)만 복사해 캐시 갱신 — 404·500 등 오류 응답은 캐시에 남기지 않는다
        if (res && res.ok) {
          const copy = res.clone();
          caches.open(CACHE_NAME)
            .then((cache) => cache.put(req, copy))
            .catch(() => {});
        }
        return res;
      })
      .catch(() =>
        // 오프라인 폴백: 요청한 파일을 캐시에서 찾고, 없으면 페이지 이동은 index.html 셸로
        caches.match(req).then((hit) => hit || (req.mode === 'navigate' ? caches.match('/index.html') : undefined))
      )
  );
});
