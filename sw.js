/* ============================================================
 * GRAVEYARD-09 Service Worker (PWA, 2026-12-22 추가)
 * ------------------------------------------------------------
 *  · 캐시 이름: gy09-v2.2.0
 *      → index.html 최상단의 APP_VER('v2.2.0')와 맞춘다.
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

const CACHE_NAME = 'gy09-v2.2.0';

/* install 단계에서 미리 받아 둘 최소 셸(오프라인 첫 실행용).
 * 일반 이미지는 용량이 크므로 여기 넣지 않고, 게임을 한 번 실행하며 Network-First로 하나씩 캐시된다. */
const PRECACHE_URLS = [
  '/',
  '/index.html',
  '/manifest.webmanifest'
];

/* v2.6.x 엔딩 4종 신규 미디어 — 엔딩 GIF 21종 · 엔딩 BGM 4종 · 출격음 1종 · 오염된 항해자 아바타 1종.
 *  · 엔딩 컷신은 한 번 시작하면 장면을 연달아 넘기므로, install 때 미리 받아 두어 첫 진입 대기·끊김을 줄인다.
 *  · addAll 은 하나라도 실패하면 전체가 거부되므로 파일별 add + 개별 catch 로 받는다(하나가 빠져도 나머지·설치가 막히지 않는다). */
const PRECACHE_MEDIA = [
  /* 노멀 엔딩 5장면 */
  '/img/ending/end0.gif', '/img/ending/end1.gif', '/img/ending/end2.gif', '/img/ending/end3.gif', '/img/ending/end4.gif',
  /* 트루 엔딩 6장면 */
  '/img/ending/end_true_0.gif', '/img/ending/end_true_1.gif', '/img/ending/end_true_2.gif',
  '/img/ending/end_true_3.gif', '/img/ending/end_true_4.gif', '/img/ending/end_true_5.gif',
  /* 배드 엔딩 5장면 */
  '/img/ending/end_bad_0.gif', '/img/ending/end_bad_1.gif', '/img/ending/end_bad_2.gif', '/img/ending/end_bad_3.gif', '/img/ending/end_bad_4.gif',
  /* 아이돌 엔딩 5장면 */
  '/img/ending/end_idol_0.gif', '/img/ending/end_idol_1.gif', '/img/ending/end_idol_2.gif', '/img/ending/end_idol_3.gif', '/img/ending/end_idol_4.gif',
  /* 엔딩 전용 BGM 4곡 */
  '/audio/bgm_ending.mp3', '/audio/bgm_true_ending.mp3', '/audio/bgm_bad_ending.mp3', '/audio/bgm_idol_ending.mp3',
  /* 함선 출격 SFX · 배드 엔딩 전용 아바타 */
  '/audio/sfx_launch.mp3', '/img/av/av_flesh.png'
];

/* ── install: 핵심 셸 + 엔딩 미디어 프리캐시 → 즉시 활성화 대기 해제 ── */
self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      // addAll은 하나라도 실패하면 전체가 거부되므로, 일부 파일이 없어도 설치는 이어지게 catch 한다
      .then((cache) => cache.addAll(PRECACHE_URLS).catch(() => {})
        .then(() => Promise.all(PRECACHE_MEDIA.map((u) => cache.add(u).catch(() => {})))))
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
