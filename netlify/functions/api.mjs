// /api  — register / login / load / save  (Netlify Functions v2 + Netlify Blobs)
import crypto from 'node:crypto';

const NICK = /^[가-힣A-Za-z0-9_]{2,12}$/;
const LID = /^[A-Za-z0-9_]{4,20}$/;
// Google 로그인: Google Cloud에서 발급한 웹 클라이언트 ID를 Netlify 환경변수 GOOGLE_CLIENT_ID 에 넣으면 활성화됩니다.
const GOOGLE_CLIENT_ID = process.env.GOOGLE_CLIENT_ID || '';
/* ============================================================
 * v2.1.0 Phase 7 — 관리자 판별 · 접속자 트래킹 · 유저 피드백
 *  · ADMIN_EMAILS: Google 로그인이 검증한 이메일(email_verified=true)이 이 목록에 있을 때만 관리자(isAdmin=true).
 *    환경변수 ADMIN_EMAIL(쉼표 구분)으로 추가 지정할 수 있다. ID/PW 계정은 이메일이 없으므로 항상 비관리자.
 *  · 접속자: KST 오늘 날짜 키 `vis:{YYYY-MM-DD}` 에 게스트(익명 vid 중복 제거)와
 *    회원(닉네임·최고층·심층·최근시각·접속횟수)을 기록한다.
 *  · 피드백: Netlify Blobs `fb:list` 키에 최신순 배열(최대 200건)로 저장한다.
 * ============================================================ */
const ADMIN_EMAILS = ['zzon2004@gmail.com', 'lee.mk@gsretail.com']
  .concat(String(process.env.ADMIN_EMAIL || '').split(',').map((s) => s.trim().toLowerCase()).filter(Boolean));
const isAdminUser = (u) => !!(u && u.email && ADMIN_EMAILS.includes(String(u.email).toLowerCase()));
const nkey = (n) => 'n:' + n.toLowerCase();
async function nickTaken(store, nick, myId) {
  const o = await store.get(nkey(nick), { type: 'json' });
  if (o && o.id !== myId) return true;
  const l = await store.get(key(nick), { type: 'json' });
  return !!(l && l.id !== myId && (l.id || l.nick).toLowerCase() !== (myId || '').toLowerCase());
}
const SEED = /^[\w가-힣\- ]{1,24}$/;
/* v2.1.0 Phase 7: 전술 백팩(bag) 추가 — kit 은 구버전 호환용으로 남겨 둔다(클라이언트는 bag 사용) */
const UP_CAP = { hp: 30, atk: 30, def: 30, cr: 20, dg: 15, en: 5, rg: 10, sc: 20, kit: 5, bag: 5 };
const MAX_FLOOR = 99;
const HARD_FLOOR = 1e6;
const MOD_IDS = ['famine', 'glass', 'brute', 'scarce'];
const VAR_IDS = ['v_burn', 'v_bag', 'v_horde'];
/* v2.1.0 Phase 16 — 암시장 코스메틱 26종 · 폐기물 20종 화이트리스트 (v2.6.0: 폐기물 30종)
 * v2.1.0 Phase 20 — 신규 SSR 5종(av_anime·av_miguel·shp_itasha·고양이 스킨·shp_flesh) 추가 = 코스메틱 31종
 * v2.4.0 — 화면 테마 5종·고양이 크루저 스킨 제거 = 25종(운영자 전용 av_miguel 포함) */
const COS_IDS = ['av_scav','av_ghost','av_blade','av_kronos','av_drone','av_boss','av_cat','av_skull','av_anime','av_miguel','av_flesh','tit_scrap','tit_deep','tit_kronos','tit_neon','tit_steel','tit_omega','tit_ghost','tit_king','shp_stealth','shp_crimson','shp_gold','shp_neon','shp_rust','shp_itasha','shp_flesh'];
const COS_PREFIX = { av: 'av_', tit: 'tit_', shp: 'shp_' };
/* 함선 갤러리용 장착 코스메틱(av·tit·shp) 추출 — 보유(cos)한 같은 카테고리만 인정(저장 시 정규화 규칙과 동일) */
const cosEqPick = (m, k) => {
  const ce = (m && m.cosEq) || {};
  const v = ce[k];
  const own = Array.isArray(m && m.cos) ? m.cos : [];
  return (typeof v === 'string' && v.startsWith(COS_PREFIX[k]) && COS_IDS.includes(v) && own.includes(v)) ? v : '';
};
/* v2.6.x: 엔딩 수집 화이트리스트(노멀·트루·배드·아이돌) — 최대 4종, 순서·중복 제거 */
const ENDING_IDS = ['normal','true','bad','idol'];
const JUNK_IDS = ['j_bolt','j_can','j_pcb','j_glove','j_lens','j_floppy','j_wrench','j_beacon','j_tin','j_scan','j_cable','j_mask','j_key','j_coil','j_tape','j_tag','j_fuse','j_manual','j_mug','j_photo','j_idcard','j_dosimeter','j_o2cart','j_slag','j_rotor','j_receipt','j_scrip','j_stamp','j_hardhat','j_injector'];
/* v2.1.0 Phase 20 — 업적 7종(폐기물 I·II·III·폐기물 중의 폐기물·암시장 단골·희귀 콜렉터·전설의 수집가) 파편 보상표.
 *  · 나머지 업적은 기존 상한 150 파편으로 계산한다. 새 업적 보상이 상한 검증에 걸리지 않도록
 *    새로 수령한 achPaid 항목의 실제 보상 합계를 allowed 에 더한다. */
const ACH_SC = { junk1: 150, junk10: 300, junk50: 600, junk100: 1200, cos5: 80, cos_sr3: 150, cos_ssr1: 250 };
const ACH_SC_DEF = 150;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const kstToday = (off = 0) => new Date(Date.now() + 9 * 3600e3 + off * 864e5).toISOString().slice(0, 10);
const TOKEN_TTL = 1000 * 60 * 60 * 24 * 30;

const json = (o, s = 200) =>
  new Response(JSON.stringify(o), { status: s, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });
const key = (n) => 'u:' + n.toLowerCase();
const ITER_NEW = 210000;
const hashPin = (pin, salt, it = 60000) => crypto.pbkdf2Sync(pin, salt, it, 32, 'sha256').toString('hex');
const safeEq = (a, b) => { const x = Buffer.from(String(a)), y = Buffer.from(String(b)); return x.length === y.length && crypto.timingSafeEqual(x, y); };
// 비밀번호 정책: 8~64자, 영문 대/소문자 + 숫자 + 특수문자 모두 포함
const pwOk = (p) => p.length >= 8 && p.length <= 64 && /[a-z]/.test(p) && /[A-Z]/.test(p) && /[0-9]/.test(p) && /[^A-Za-z0-9]/.test(p);
const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');
const int = (v, lo, hi, d = 0) => {
  v = Math.floor(Number(v));
  return Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d;
};
const str = (v, n) => String(v == null ? '' : v).slice(0, n);

function sanitizeItem(it) {
  if (!it || typeof it !== 'object') return null;
  const o = { n: str(it.n, 28), s: ['w', 'a', 'h', 'm', 'c'].includes(it.s) ? it.s : 'c', r: int(it.r, 0, 4) };
  const ICAP = { at: 80, df: 80, hp: 400, cr: 70, ls: 60, dg: 50, rg: 20, en: 10, v: 1000 };
  for (const k in ICAP) if (it[k]) o[k] = int(it[k], 0, ICAP[k]);
  if (it.z) o.z = int(it.z, 0, 12);
  if (it.u) o.u = int(it.u, 0, 8);
  if (it.k) o.k = ['kit', 'cell', 'nade', 'beacon', 'ration', 'water', 'mre', 'stim', 'emp', 'shield', 'antidote', 'soda', 'bar', 'mod', 'jerky', 'tonic', 'medgel', 'patch', 'bloodpk', 'spray', 'syringe', 'smoke', 'chip', 'panacea', 'trap', 'skchip', 'camp'].includes(it.k) ? it.k : 'kit';
  return o;
}

const CLS_IDS = ['scav', 'vang', 'hack', 'medic', 'blade', 'iron', 'pyro', 'smug'];

const SK_IDS = ['over', 'bash', 'hijack', 'pulse', 'slash', 'chain', 'bomb', 'phase', 'fort', 'inferno', 'gamble', 'arc', 'melt', 'acid', 'riposte', 'burst', 'charge', 'blink', 'scan', 'emp', 'bolt', 'shatter', 'salve'];
const PART = /^[echwn][mtapbsgi][1-3]$/;
const SLOT_IDS = ['e', 'c', 'h', 'w', 'n'];
function sanitizeSk(k) {
  k = k && typeof k === 'object' ? k : {};
  return { id: SK_IDS.includes(k.id) ? k.id : 'over', pw: int(k.pw, 0, 6), cd: int(k.cd, 0, 3) };
}
function sanitizeSf(f) {
  f = f && typeof f === 'object' ? f : {};
  const o = {};
  for (const k of ['hp', 'at', 'df', 'cr', 'dg', 'en', 'rg', 'kit', 'food', 'scan', 'skc']) if (f[k]) o[k] = int(f[k], -99, 99);
  for (const k of ['shard', 'skp']) if (f[k]) o[k] = Math.round(Math.min(1, Math.max(0, Number(f[k]) || 0)) * 100) / 100;
  return o;
}
function sanitizeShip(s, p) {
  s = s && typeof s === 'object' ? s : {};
  p = p && typeof p === 'object' ? p : {};
  const po = (Array.isArray(p.owned) ? p.owned : []).filter((x) => PART.test(String(x)));
  const fresh = [];
  for (const x of Array.isArray(s.owned) ? s.owned : []) {
    if (!PART.test(String(x)) || po.includes(x) || fresh.includes(x)) continue;
    if (fresh.length >= 3) break;
    fresh.push(String(x));
  }
  const owned = [...po, ...fresh].slice(0, 120);
  const eq = {}, enh = {};
  for (const k of SLOT_IDS) { const id = s.eq && s.eq[k]; if (owned.includes(id) && id[0] === k) eq[k] = id; }
  for (const id of owned) enh[id] = int(s.enh && s.enh[id], 0, 3);
  const pa = int(p.alloy, 0, 1e6);
  return { owned, eq, enh, alloy: int(s.alloy, 0, pa + 60), launched: int(s.launched, 0, int(p.launched, 0, 99) + 1) };
}
const DM_IDS = ['kill', 'flr', 'chest', 'mg', 'buy'];
const REL_IDS = ['plate','coil','dronem','heatr','floorfix','ammo','scope','hunter','valve','glove','chain','loot','siphon','phase','heart','mkey','phoenix','contract','ring','cursed','fang','bulwark','vein','gyro','lens','cellx','reactor','talon','shell','pulse'];
function sanitizeRun(r) {
  if (!r || typeof r !== 'object') return null;
  if (!SEED.test(String(r.seed))) return null;
  const idList = (a) => (Array.isArray(a) ? a.slice(0, 40).map((x) => int(x, 0, 60)) : []);
  const eq = {};
  for (const k of ['w', 'a', 'h', 'm']) eq[k] = sanitizeItem(r.eq && r.eq[k]);
  return {
    seed: String(r.seed),
    floor: int(r.floor, 1, HARD_FLOOR, 1),
    rk: int(r.rk, 0, 5),
    mods: (Array.isArray(r.mods) ? r.mods : []).filter((x) => MOD_IDS.includes(x)).slice(0, 4),
    vars: (Array.isArray(r.vars) ? r.vars : []).filter((x) => VAR_IDS.includes(x)).filter((x, i, a) => a.indexOf(x) === i).slice(0, 3),
    sprint: DATE.test(String(r.sprint)) ? String(r.sprint) : '',
    deep: !!r.deep,
    won: !!r.won,
    k15: int(r.k15, 0, 99999),
    st0: int(r.st0, 1, 15, 1),
    daily: DATE.test(String(r.daily)) ? String(r.daily) : '',
    wk: DATE.test(String(r.wk)) ? String(r.wk) : '',
    rc: int(r.rc, 0, 1e8),
    hp: int(r.hp, 1, 9999, 1),
    en: int(r.en, 0, 99),
    pos: int(r.pos, 0, 60),
    prev: int(r.prev, 0, 60),
    vis: idList(r.vis),
    done: idList(r.done),
    scan: !!r.scan,
    kills: int(r.kills, 0, 99999),
    turns: int(r.turns, 0, 1e7),
    cls: CLS_IDS.includes(r.cls) ? r.cls : 'scav',
    sk: sanitizeSk(r.sk),
    sk2: r.sk2 ? sanitizeSk(r.sk2) : null,
    sf: sanitizeSf(r.sf),
    rel: (Array.isArray(r.rel) ? r.rel : []).filter((x) => REL_IDS.includes(x)).filter((x, i, a) => a.indexOf(x) === i).slice(0, 3),
    rt: ['safe', 'risk', 'unk'].includes(r.rt) ? r.rt : '',
    rkc: int(r.rkc, 0, 99),
    sc: int(r.sc, 0, 99999),
    al: int(r.al, 0, 100),
    mb: idList(r.mb).slice(0, 8),
    shs: (Array.isArray(r.shs) ? r.shs : []).map((x) => str(x, 12)).filter((x) => /^\d+:(?:\d+|camp|rr)$/.test(x)).slice(0, 200),
    hu: int(r.hu, 0, 100, 100),
    th: int(r.th, 0, 100, 100),
    mv: int(r.mv, 0, 1e7),
    inv: (Array.isArray(r.inv) ? r.inv.slice(0, 20) : []).map(sanitizeItem).filter(Boolean),
    eq,
    log: (Array.isArray(r.log) ? r.log.slice(-10) : []).map((x) => str(x, 120)),
  };
}

const rng = (x, hi) => { const v = Math.floor(Number(x)); return Number.isFinite(v) && v >= 0 && v <= hi ? v : -1; };

function unionList(a, b, max, f) {
  const out = [];
  for (const x of [...(Array.isArray(a) ? a : []), ...(Array.isArray(b) ? b : [])]) {
    const v = f(x);
    if (v === -1 || v === '' || out.includes(v)) continue;
    out.push(v);
    if (out.length >= max) break;
  }
  return out;
}

function sanitize(d, prev) {
  d = d && typeof d === 'object' ? d : {};
  const pm = (prev && prev.meta) || {};
  const m = d.meta || {};
  const up = {};
  for (const k of Object.keys(UP_CAP)) up[k] = int(m.up && m.up[k], 0, UP_CAP[k]);
  const pshards = int(pm.shards, 0, 1e9);
  const pc = Array.isArray(pm.cls) ? pm.cls.filter((c) => CLS_IDS.includes(c)) : [];
  const nc = (Array.isArray(m.cls) ? m.cls : []).filter((c) => CLS_IDS.includes(c) && !pc.includes(c) && c !== 'scav').slice(0, 4);
  const freshAcct = !(prev && ((pm.runs | 0) > 0 || (prev.hist && prev.hist.length) || prev.run || (pm.best | 0) > 0 || (pm.deep | 0) > 0 || Object.values(pm.up || {}).some((v) => (v | 0) > 0)));
  // best / deep: 저장 1회당 +2 상한 (신규 계정·게스트 승계 첫 저장은 예외)
  const pBest = int(pm.best, 0, HARD_FLOOR), pDeep = int(pm.deep, 0, HARD_FLOOR);
  const nBest = freshAcct ? Math.max(pBest, int(m.best, 0, HARD_FLOOR)) : Math.min(Math.max(pBest, int(m.best, 0, HARD_FLOOR)), pBest + 2);
  const nDeep = freshAcct ? Math.max(pDeep, int(m.deep, 0, HARD_FLOOR)) : Math.min(Math.max(pDeep, int(m.deep, 0, HARD_FLOOR)), pDeep + 2);
  const deepDelta = Math.max(0, nDeep - pDeep);
  // hist: 1회 저장당 새 항목 1개까지. 서버 보관 항목을 기준으로 병합.
  const pHist = Array.isArray(prev && prev.hist) ? prev.hist : [];
  const sig = (h) => h.s + '|' + h.f + '|' + h.r + '|' + h.k + '|' + h.g;
  const prevSigs = new Set(pHist.map(sig));
  const mhist = (Array.isArray(d.hist) ? d.hist.slice(0, 10) : [])
    .filter((h) => h && SEED.test(String(h.s)))
    .map((h) => ({ s: String(h.s), f: int(h.f, 1, HARD_FLOOR, 1), r: ['dead', 'win', 'quit'].includes(h.r) ? h.r : 'dead', k: int(h.k, 0, 99999), c: CLS_IDS.includes(h.c) ? h.c : '', g: int(h.g, 0, 99999), rk: int(h.rk, 0, 5) }));
  const newEntries = mhist.filter((h) => !prevSigs.has(sig(h))).slice(0, 1);
  const hist = [...newEntries, ...pHist].slice(0, 10);
  /* v2.1.0 Phase 7 — 업적·도감 보상 수령 기록(achPaid·cdxPaid) 병합 및 파편 여유분
   *  · 이전 저장(pm)에 있던 수령 기록은 항상 보존하고, 새로 추가된 항목만 보상으로 인정한다.
   *  · 업적 보상은 기존 업적 1건당 최대 150 파편(ACH[].sc), Phase 20 신규 업적 7종은 ACH_SC 표의 보상(최대 1,200)을 합산한다. 도감 보상은 1건당 최대 30 파편(cdxReward 규칙)이다.
   *  · 이 여유분을 allowed 에 더하지 않으면 보상으로 받은 파편이 저장 시점에 서버에서 깎인다. */
  const pAch = Array.isArray(pm.achPaid) ? pm.achPaid : [];
  const achPaid = unionList(pAch, m.achPaid, 200, (x) => (typeof x === 'string' && /^[A-Za-z0-9_]{1,24}$/.test(x)) ? x : -1);
  const pCdx = Array.isArray(pm.cdxPaid) ? pm.cdxPaid : [];
  const cdxPaid = unionList(pCdx, m.cdxPaid, 400, (x) => (typeof x === 'string' && /^[mire]:.+$/.test(x)) ? str(x, 40) : -1);
  const newAchKeys = achPaid.filter((x) => !pAch.includes(x));
  /* v2.1.0 Phase 20: 업적 보상 합계 — 새 업적 7종(junk1~junk100·cos5·cos_sr3·cos_ssr1)의 실제 보상까지 자연스럽게 허용 */
  const newAchReward = newAchKeys.reduce((t, id) => t + (Object.prototype.hasOwnProperty.call(ACH_SC, id) ? ACH_SC[id] : ACH_SC_DEF), 0);
  const newCdxKeys = cdxPaid.filter((x) => !pCdx.includes(x));
  /* v2.1.0 Phase 16: 도감 보상 2배 상향에 맞춰 새 항목 보상 합계를 정확히 반영 (i·e 10 / m<100 15 / m>=100 30 / r 25) */
  const cdxRewardOf = (key) => { const p2 = String(key).split(':'); const k = p2[0], v = p2[1]; if (k === 'i' || k === 'e') return 10; if (k === 'm') return (+v < 100 ? 15 : 30); if (k === 'r') return 25; return 0; };
  const newCdxReward = newCdxKeys.reduce((t, k) => t + cdxRewardOf(k), 0);
  /* v2.1.0 Phase 16: 코스메틱(cos·cosEq) · 잡동사니 도감(junk·junkDone) — 보유/도감은 합집합, 장착은 보유분 중 같은 카테고리만, 완주는 최대값 */
  const cos = unionList(pm.cos, m.cos, 100, (x) => (typeof x === 'string' && COS_IDS.includes(x)) ? x : -1);
  const cosEq = {};
  for (const k of ['av', 'tit', 'shp']) {
    const pre = COS_PREFIX[k];
    const pick = [m.cosEq && m.cosEq[k], pm.cosEq && pm.cosEq[k]].find((v) => typeof v === 'string' && v.startsWith(pre) && COS_IDS.includes(v) && cos.includes(v));
    cosEq[k] = pick || '';
  }
  const junk = unionList(pm.junk, m.junk, JUNK_IDS.length, (x) => (typeof x === 'string' && JUNK_IDS.includes(x)) ? x : -1);
  const junkDone = Math.max(int(pm.junkDone, 0, 1), int(m.junkDone, 0, 1));
  /* v2.6.x: 엔딩 수집(endings) — 4종 화이트리스트 합집합(순서 유지·중복 제거) */
  const endings = unionList(pm.endings, m.endings, ENDING_IDS.length, (x) => (typeof x === 'string' && ENDING_IDS.includes(x)) ? x : -1);
  /* v2.1.0 Phase 20: 잡동사니 중복 누적 카운트(junkCnt) — 화이트리스트 키만, 이전 저장과 항목별 최대값, 도감에 있으면 최소 1 */
  const junkCnt = {};
  for (const id of JUNK_IDS) {
    const v = Math.max(int(pm.junkCnt && pm.junkCnt[id], 0, 1e9), int(m.junkCnt && m.junkCnt[id], 0, 1e9));
    if (v > 0) junkCnt[id] = v;
  }
  for (const id of junk) if (!junkCnt[id]) junkCnt[id] = 1;
  const junkBonus = (junkDone && junk.length >= JUNK_IDS.length && !(pm.junkDone | 0)) ? 400 : 0;   /* 30종 완주 1회성 파편 +400 여유분 */
  // 파편: 새 hist 보상 + 일일 미션 상한 200 + 심층 신기록×30 + 함선 발진×300 + 업적/도감 보상 여유분 + 잡동사니 완주 보너스 (+ 신규 계정 게스트 승계)
  const pLaunch = int(prev && prev.ship && prev.ship.launched, 0, 99);
  const nLaunch = Math.max(pLaunch, Math.min(pLaunch + 1, int(d.ship && d.ship.launched, 0, 1e6)));
  const sumG = newEntries.reduce((a, h) => a + (h.g | 0), 0);
  const allowed = freshAcct ? 1e9 : (sumG + 200 + deepDelta * 30 + Math.max(0, nLaunch - pLaunch) * 300 + newAchReward + newCdxReward + junkBonus);
  const meta = {
    cls: Array.from(new Set(['scav', ...pc, ...nc])),
    shards: Math.max(0, Math.min(int(m.shards, 0, 1e9), pshards + allowed)),
    up,
    /* v2.1.0 Phase 7: 신규 메타 화이트리스트 — 업적/도감 보상 수령 기록(합집합), 도크 튜토리얼 완료(0/1 최대값) */
    achPaid,
    cdxPaid,
    dockTut: Math.max(int(pm.dockTut, 0, 1), int(m.dockTut, 0, 1)),
    /* v2.1.0 Phase 16: 암시장 코스메틱(보유·장착) · 잡동사니 도감 */
    cos,
    cosEq,
    junk,
    junkDone,
    junkCnt,
    endings,
    best: nBest,
    runs: Math.max(int(pm.runs, 0, 1e6), int(m.runs, 0, 1e6)),
    tutDone: (pm.tutDone || m.tutDone) ? 1 : 0,   // v2.0.3: 튜토리얼 완료 표시(신규 로그인 프롤로그 1회 진입 판정)
    kills: Math.max(int(pm.kills, 0, 1e9), int(m.kills, 0, 1e9)),
    wins: Math.max(int(pm.wins, 0, 1e6), int(m.wins, 0, 1e6)),
    deep: nDeep,
    risk: freshAcct ? Math.min(5, Math.max(int(pm.risk, 0, 5), int(m.risk, 0, 5))) : Math.min(5, Math.max(int(pm.risk, 0, 5), Math.min(int(m.risk, 0, 5), int(pm.risk, 0, 5) + 1))),
    dn: freshAcct ? Math.max(int(pm.dn, 0, 1e6), int(m.dn, 0, 1e6)) : Math.max(int(pm.dn, 0, 1e6), Math.min(int(m.dn, 0, 1e6), int(pm.dn, 0, 1e6) + 3)),
    mast: Object.fromEntries(CLS_IDS.map((c) => { const a = int(pm.mast && pm.mast[c], 0, 9999), b = int(m.mast && m.mast[c], 0, 9999); return [c, freshAcct ? Math.max(a, b) : Math.min(Math.max(a, b), a + 150)]; }).filter((x) => x[1] > 0)),
    dm: (() => {
      const q = m.dm && typeof m.dm === 'object' ? m.dm : null;
      if (!q || !DATE.test(String(q.d))) return null;
      const ks = (Array.isArray(q.ks) ? q.ks : []).filter((k) => DM_IDS.includes(k)).filter((k, i, a) => a.indexOf(k) === i).slice(0, 3);
      const p = {};
      for (const k of ks) p[k] = int(q.p && q.p[k], 0, 999);
      return { d: String(q.d), ks, p, c: (Array.isArray(q.c) ? q.c : []).filter((k) => ks.includes(k)).filter((k, i, a) => a.indexOf(k) === i) };
    })(),
    /* v2.1.0 Phase 7: 구역 기록 15편 + 심층 단편 12편 = 27편까지 보존, 연속 단말 시리즈 7종(kai·sera·dock·sec·mother·deep·chute) 60편까지 보존 */
    logs: unionList(pm.logs, m.logs, 27, (x) => rng(x, 27) > 0 ? Number(x) : -1),
    term: unionList(pm.term, m.term, 60, (x) => (typeof x === 'string' && /^(kai|sera|dock|sec|mother|deep|chute)\d$/.test(x)) ? x : -1),
    sprint: (() => { const q = m.sprint && typeof m.sprint === 'object' ? m.sprint : null; if (!q || !DATE.test(String(q.date)) || ![kstToday(), kstToday(-1)].includes(String(q.date))) return null; return { date: String(q.date), turns: int(q.turns, 0, 1e7), time: int(q.time, 0, 1e7) }; })(),
    codex: {
      m: unionList(pm.codex && pm.codex.m, m.codex && m.codex.m, 40, (x) => rng(x, 130)),
      i: unionList(pm.codex && pm.codex.i, m.codex && m.codex.i, 120, (x) => str(x, 24)),
      e: unionList(pm.codex && pm.codex.e, m.codex && m.codex.e, 40, (x) => rng(x, 99)),
      r: unionList(pm.codex && pm.codex.r, m.codex && m.codex.r, 40, (x) => (REL_IDS.includes(x) ? x : -1)),
    },
  };
  // deepBest: 심층 최고 기록(서버 보관 meta.deep 이하로 제한)
  let deepBest = null;
  const qb = m.deepBest;
  if (qb && typeof qb === 'object' && nDeep > 15) {
    const df = Math.min(int(qb.f, 16, HARD_FLOOR, 16), nDeep);
    if (df > 15) deepBest = { f: df, k: int(qb.k, 0, 99999), c: CLS_IDS.includes(qb.c) ? qb.c : 'scav', rk: int(qb.rk, 0, 5), s: SEED.test(String(qb.s || '')) ? String(qb.s) : '', t: int(qb.t, 0, 1e7), ts: int(qb.ts, 0, 4e12) };
  }
  if (!deepBest && nDeep > 15) deepBest = { f: nDeep, k: int(Math.max(int(pm.kills, 0, 1e9), int(m.kills, 0, 1e9)), 0, 99999), c: 'scav', rk: 0, s: '', t: 0, ts: 0 };
  meta.deepBest = deepBest;
  return {
    meta,
    run: sanitizeRun(d.run),
    ship: sanitizeShip(d.ship, prev && prev.ship),
    lastSeed: SEED.test(String(d.lastSeed)) ? String(d.lastSeed) : '',
    lastFloorSeed: str(d.lastFloorSeed, 40),
    bestSeed: SEED.test(String(d.bestSeed)) ? String(d.bestSeed) : '',
    hist,
  };
}

async function auth(store, id, token) {
  const u = await store.get(key(id), { type: 'json' });
  if (!u) return null;
  const h = sha(String(token || ''));
  const now = Date.now();
  const tk = await store.get('t:' + h, { type: 'json' });
  if (tk && tk.id === (u.id || u.nick) && tk.exp > now) return u;
  if ((u.toks || []).some((t) => t.h === h && t.exp > now)) return u;
  return null;
}

async function issue(store, u) {
  const token = crypto.randomBytes(24).toString('hex');
  const now = Date.now();
  const uid = u.id || u.nick;
  await store.setJSON('t:' + sha(token), { id: uid, exp: now + TOKEN_TTL });
  u.toks = [...(u.toks || []).filter((t) => t.exp > now), { h: sha(token), exp: now + TOKEN_TTL }].slice(-8);
  await store.setJSON(key(uid), u);
  return token;
}

/* ============================================================
 * v2.1.0 Phase 7 — 오늘의 접속자 기록 (KST 날짜 키 vis:{YYYY-MM-DD})
 *  구조: { date, guests: [익명 vid...], users: { [id]: { nick, best, deep, ts, count } } }
 *  · count=true 는 접속 1회(핑)로 접속횟수를 올리고, load/save/login 자동 기록은 정보만 갱신한다.
 *  · 기록 실패가 로그인·저장을 막지 않도록 모든 오류는 조용히 무시한다.
 * ============================================================ */
async function trackVisit(store, o) {
  try {
    const today = kstToday();
    const k = 'vis:' + today;
    const v = (await store.get(k, { type: 'json' })) || {};
    if (!Array.isArray(v.guests)) v.guests = [];
    if (!v.users || typeof v.users !== 'object') v.users = {};
    v.date = today;
    const now = Date.now();
    if (o.u) {
      const id = String(o.u.id || o.u.nick || '');
      if (!id) return;
      const m = (o.u.data && o.u.data.meta) || {};
      const p = v.users[id] || { nick: '', best: 0, deep: 0, ts: 0, count: 0 };
      v.users[id] = {
        nick: o.u.nick || p.nick || '',
        best: Math.max(int(p.best, 0, HARD_FLOOR), int(m.best, 0, HARD_FLOOR)),
        deep: Math.max(int(p.deep, 0, HARD_FLOOR), int(m.deep, 0, HARD_FLOOR)),
        ts: now,
        count: int(p.count, 0, 1e6) + (o.count ? 1 : 0),
      };
    } else if (o.vid) {
      const vid = str(o.vid, 64).replace(/[^A-Za-z0-9_-]/g, '');
      if (!vid) return;
      if (!v.guests.includes(vid)) v.guests.push(vid);
      if (v.guests.length > 5000) v.guests = v.guests.slice(-5000);
    } else return;
    await store.setJSON(k, v);
  } catch {}
}

export async function handle(req, store) {
  if (req.method !== 'POST') return json({ error: 'POST only' }, 405);
  let b;
  try { b = await req.json(); } catch { return json({ error: 'bad json' }, 400); }
  if (b.action === 'board') {
    const date = DATE.test(String(b.date)) ? String(b.date) : kstToday();
    const rec = (await store.get('d:' + date, { type: 'json' })) || { rows: [] };
    return json({ date, rows: rec.rows.slice(0, 20) });
  }
  const monKst = () => { const d = new Date(Date.now() + 9 * 3600e3); const dw = (d.getUTCDay() + 6) % 7; return new Date(d.getTime() - dw * 864e5).toISOString().slice(0, 10); };
  if (b.action === 'deepBoard') {
    const period = b.period === 'week' ? 'week' : 'all';
    const k = period === 'week' ? 'dp:W:' + monKst() : 'dp:all';
    const rec = (await store.get(k, { type: 'json' })) || { rows: [] };
    return json({ period, rows: rec.rows.slice(0, 20) });
  }
  if (b.action === 'wboard') {
    const date = DATE.test(String(b.date)) ? String(b.date) : monKst();
    const rec = (await store.get('w:' + date, { type: 'json' })) || { rows: [] };
    return json({ date, rows: rec.rows.slice(0, 20) });
  }
  if (b.action === 'sprintBoard') {
    const date = DATE.test(String(b.date)) ? String(b.date) : kstToday();
    const rec = (await store.get('sp:' + date, { type: 'json' })) || { rows: [] };
    return json({ date, rows: rec.rows.slice(0, 20) });
  }
  if (b.action === 'shipGallery') {
    const rec = (await store.get('g:ships', { type: 'json' })) || { rows: [] };
    const pw = (x) => SLOT_IDS.reduce((a, k) => a + (x.eq[k] ? Number(x.eq[k][2]) + (x.enh[x.eq[k]] | 0) : 0), 0);
    const rows = rec.rows.slice();
    const so = String(b.sort);
    if (so === 'p') rows.sort((a, c) => pw(c) - pw(a) || c.t - a.t);
    else if (so === 'b') rows.sort((a, c) => c.b - a.b || pw(c) - pw(a));
    else rows.sort((a, c) => c.t - a.t);
    /* v2.1.0 Phase 5: 심층 최고 도달 층 표시용 — 각 row 에 그 유저의 최신 meta.deep|0 을 d 필드로 포함한다.
     *  · 저장된 row.d(등록 시점 스냅샷)를 기본으로 두고, 유저 레코드를 조회할 수 있으면 최신 meta.deep 로 갱신.
     *  · 조회 실패(탈퇴·데이터 없음)해도 갤러리 응답 자체는 실패하지 않게 row.d 로 폴백한다. */
    const top = rows.slice(0, 30);
    const out = await Promise.all(top.map(async (r) => {
      let d = int(r.d, 0, HARD_FLOOR);
      /* row 에 저장된 장착 코스메틱(구버전 row 는 없을 수 있음) — 유저 조회 실패 시 폴백으로 사용 */
      let av = (typeof r.av === 'string' && r.av.startsWith(COS_PREFIX.av) && COS_IDS.includes(r.av)) ? r.av : '';
      let tit = (typeof r.tit === 'string' && r.tit.startsWith(COS_PREFIX.tit) && COS_IDS.includes(r.tit)) ? r.tit : '';
      let shp = (typeof r.shp === 'string' && r.shp.startsWith(COS_PREFIX.shp) && COS_IDS.includes(r.shp)) ? r.shp : '';
      try {
        const nk = await store.get(nkey(String(r.n || '')), { type: 'json' });
        const uid = (nk && nk.id) || r.n;
        const uu = await store.get(key(String(uid).toLowerCase()), { type: 'json' });
        const um = uu && uu.data && uu.data.meta;
        if (um) {
          const dd = um.deep;
          if (dd != null) d = int(dd, 0, HARD_FLOOR);
          /* 최신 장착 코스메틱(av·tit·shp) — 유저 레코드를 읽을 수 있으면 최신값으로 갱신 */
          av = cosEqPick(um, 'av');
          tit = cosEqPick(um, 'tit');
          shp = cosEqPick(um, 'shp');
        }
      } catch {}
      return { ...r, d, av, tit, shp };
    }));
    return json({ rows: out });
  }
  if (b.action === 'cfg') return json({ google: GOOGLE_CLIENT_ID });
  const view = (u, token) => ({ token, id: u.id || u.nick, nick: u.nick || '', data: u.data, isAdmin: isAdminUser(u) });

  /* ============================================================
   * v2.1.0 Phase 7 — 유저 피드백 (게스트·로그인 모두 제출 가능)
   *  · type: 'bug' | 'idea' | 'balance' | 'etc', text: 2~500자
   *  · Blobs `fb:list` 에 최신순으로 쌓고 최대 200건만 보관한다.
   * ============================================================ */
  if (b.action === 'feedback') {
    const type = ['bug', 'idea', 'balance', 'etc'].includes(b.type) ? b.type : '';
    const text = String(b.text == null ? '' : b.text).trim();
    if (!type) return json({ error: '제보 유형을 선택하세요.' }, 400);
    if (text.length < 2 || text.length > 500) return json({ error: '내용은 2~500자로 입력하세요.' }, 400);
    let uid = '';
    let nick = str(b.nick, 12).trim();
    if (b.id && b.token) {
      try { const fu = await auth(store, String(b.id), b.token); if (fu) { uid = fu.id || fu.nick || ''; nick = fu.nick || nick; } } catch {}
    }
    const now = Date.now();
    const item = {
      id: now.toString(36) + crypto.randomBytes(3).toString('hex'),
      ts: now, date: kstToday(), type, text,
      nick: nick || '게스트', uid, ver: str(b.ver, 16),
    };
    const list = (await store.get('fb:list', { type: 'json' })) || [];
    const next = [item, ...(Array.isArray(list) ? list : [])].slice(0, 200);
    await store.setJSON('fb:list', next);
    return json({ ok: true, id: item.id });
  }

  /* ============================================================
   * v2.1.0 Phase 7 — 접속자 핑 (부팅·로그인 시 클라이언트가 1회 호출)
   *  · id+token 이 유효하면 회원으로, 아니면 익명 vid 게스트로 오늘 접속에 기록한다.
   * ============================================================ */
  if (b.action === 'ping') {
    let fu = null;
    if (b.id && b.token) { try { fu = await auth(store, String(b.id), b.token); } catch {} }
    if (fu) await trackVisit(store, { u: fu, count: true });
    else if (b.vid) await trackVisit(store, { vid: String(b.vid), count: true });
    return json({ ok: true });
  }

  if (b.action === 'google') {
    if (!GOOGLE_CLIENT_ID) return json({ error: 'Google 로그인이 아직 설정되지 않았습니다.' }, 503);
    let info;
    try {
      const r = await fetch('https://oauth2.googleapis.com/tokeninfo?id_token=' + encodeURIComponent(String(b.credential || '')));
      info = await r.json();
      if (!r.ok) throw new Error('bad');
    } catch { return json({ error: 'Google 인증에 실패했습니다.' }, 401); }
    if (info.aud !== GOOGLE_CLIENT_ID || !info.sub || !/^(accounts\.google\.com|https:\/\/accounts\.google\.com)$/.test(info.iss || '') || Number(info.exp) * 1000 < Date.now()) return json({ error: 'Google 인증에 실패했습니다.' }, 401);
    const id = 'g_' + String(info.sub).replace(/[^0-9A-Za-z]/g, '').slice(0, 40);
    let u = await store.get(key(id), { type: 'json' });
    if (!u) u = { id, nick: '', nickSet: false, google: true, toks: [], data: sanitize({}, null), created: Date.now() };
    /* v2.1.0 Phase 7: Google 이 검증한 이메일(email_verified=true)만 저장 — 관리자 판별(isAdminUser)에 사용 */
    const gEmail = (info.email_verified === true || info.email_verified === 'true') ? String(info.email || '').trim().toLowerCase() : '';
    if (gEmail) u.email = gEmail;
    const token = await issue(store, u);
    await trackVisit(store, { u, count: false });
    return json({ ...view(u, token), isNew: !u.nick });
  }

  if (b.action === 'register') {
    const id = String(b.id || ''), nick = String(b.nick || '').trim(), pw = String(b.pw || '');
    if (!LID.test(id)) return json({ error: 'ID는 영문/숫자/_ 4~20자입니다.' }, 400);
    if (!pwOk(pw)) return json({ error: '비밀번호는 8자 이상, 영문 대문자·소문자·숫자·특수문자를 모두 포함해야 합니다.' }, 400);
    if (!NICK.test(nick)) return json({ error: '닉네임은 한글/영문/숫자/_ 2~12자입니다.' }, 400);
    if (await store.get(key(id), { type: 'json' })) return json({ error: '이미 사용 중인 ID입니다.' }, 409);
    if (await nickTaken(store, nick, id)) return json({ error: '이미 사용 중인 닉네임입니다.' }, 409);
    const salt = crypto.randomBytes(16).toString('hex');
    const u = { id, nick, salt, it: ITER_NEW, ph: hashPin(pw, salt, ITER_NEW), fails: 0, lock: 0, toks: [], data: sanitize({}, null), created: Date.now() };
    await store.setJSON(nkey(nick), { id });
    const token = await issue(store, u);
    await trackVisit(store, { u, count: false });
    return json(view(u, token));
  }

  if (b.action === 'login') {
    const id = String(b.id || '');
    const u = LID.test(id) || NICK.test(id) ? await store.get(key(id), { type: 'json' }) : null;
    if (!u || !u.ph) return json({ error: 'ID 또는 비밀번호가 올바르지 않습니다.' }, 401);
    if (u.lock > Date.now()) return json({ error: '시도 횟수 초과. 잠시 후 다시 시도하세요.' }, 429);
    const uit = u.it || 60000;
    if (!safeEq(hashPin(String(b.pw || '').slice(0, 64), u.salt, uit), u.ph)) {
      u.fails = (u.fails || 0) + 1;
      if (u.fails >= 5) { u.lock = Date.now() + 5 * 60 * 1000; u.fails = 0; }
      await store.setJSON(key(id), u);
      return json({ error: 'ID 또는 비밀번호가 올바르지 않습니다.' }, 401);
    }
    u.fails = 0; u.lock = 0;
    if (uit < ITER_NEW) { u.it = ITER_NEW; u.ph = hashPin(String(b.pw || '').slice(0, 64), u.salt, ITER_NEW); }
    if (!u.id) { u.id = u.nick; u.legacyNick = true; }
    const token = await issue(store, u);
    await trackVisit(store, { u, count: false });
    return json(view(u, token));
  }

  const u = await auth(store, String(b.id || ''), b.token);
  if (!u) return json({ error: '세션이 만료되었습니다. 다시 로그인하세요.' }, 401);
  const uid = u.id || u.nick;

  /* ============================================================
   * v2.1.0 Phase 7 — 관리자 전용 현황 대시보드 조회
   *  · 서버에 저장된 u.email 이 ADMIN_EMAILS 에 없으면 403 Forbidden.
   *  · 응답: 오늘 접속자 수(총·회원·게스트), 회원 접속 리스트(최근순), 최신 피드백 50건
   * ============================================================ */
  if (b.action === 'adminView') {
    if (!isAdminUser(u)) return json({ error: 'Forbidden' }, 403);
    const today = kstToday();
    const vis = (await store.get('vis:' + today, { type: 'json' })) || { date: today, guests: [], users: {} };
    const guests = Array.isArray(vis.guests) ? vis.guests : [];
    const users = Object.entries(vis.users && typeof vis.users === 'object' ? vis.users : {})
      .map(([id, v]) => ({
        id, nick: (v && v.nick) || '',
        best: int(v && v.best, 0, HARD_FLOOR), deep: int(v && v.deep, 0, HARD_FLOOR),
        ts: int(v && v.ts, 0, 4e12), count: int(v && v.count, 0, 1e6),
      }))
      .sort((a, c) => c.ts - a.ts);
    const fbs = (await store.get('fb:list', { type: 'json' })) || [];
    return json({
      today, guestCount: guests.length, userCount: users.length, totalCount: guests.length + users.length,
      users, feedbacks: (Array.isArray(fbs) ? fbs : []).slice(0, 50),
    });
  }

  if (b.action === 'setNick') {
    const nick = String(b.nick || '').trim();
    if (!NICK.test(nick)) return json({ error: '닉네임은 한글/영문/숫자/_ 2~12자입니다.' }, 400);
    if (await nickTaken(store, nick, uid)) return json({ error: '이미 사용 중인 닉네임입니다.' }, 409);
    if (u.nick && u.nick.toLowerCase() !== nick.toLowerCase() && !u.legacyNick) await store.delete(nkey(u.nick));
    u.nick = nick; u.nickSet = true; u.legacyNick = false; u.id = uid;
    await store.setJSON(nkey(nick), { id: uid });
    await store.setJSON(key(uid), u);
    return json({ ok: true, nick });
  }
  if (['submit', 'wsubmit', 'shipShow', 'sprintSubmit', 'deepSubmit'].includes(b.action) && !u.nick) return json({ error: '닉네임을 먼저 설정하세요.' }, 400);

  if (b.action === 'load') { await trackVisit(store, { u, count: false }); return json({ data: u.data, nick: u.nick || '', isAdmin: isAdminUser(u) }); }
  if (b.action === 'submit') {
    const date = String(b.date);
    if (!DATE.test(date) || ![kstToday(), kstToday(-1)].includes(date)) return json({ error: 'bad date' }, 400);
    const h = ((u.data && u.data.hist) || []).find((x) => x.s === 'D' + date.replace(/-/g, ''));
    if (!h) return json({ error: '해당 날짜의 일일 던전 기록이 없습니다.' }, 400);
    const k = 'd:' + date;
    const rec = (await store.get(k, { type: 'json' })) || { rows: [] };
    const row = { n: u.nick, f: int(h.f, 1, MAX_FLOOR, 1), k: int(h.k, 0, 99999), w: h.r === 'win' ? 1 : 0 };
    const i = rec.rows.findIndex((x) => x.n.toLowerCase() === u.nick.toLowerCase());
    const better = (a, c) => a.f > c.f || (a.f === c.f && a.k > c.k);
    if (i < 0) rec.rows.push(row);
    else if (better(row, rec.rows[i])) rec.rows[i] = row;
    rec.rows.sort((a, c) => c.f - a.f || c.k - a.k);
    rec.rows = rec.rows.slice(0, 50);
    await store.setJSON(k, rec);
    return json({ ok: true, date, rows: rec.rows.slice(0, 20) });
  }
  if (b.action === 'wsubmit') {
    const date = String(b.date), mk = monKst();
    const prevMk = new Date(new Date(mk + 'T00:00:00Z').getTime() - 7 * 864e5).toISOString().slice(0, 10);
    if (!DATE.test(date) || ![mk, prevMk].includes(date)) return json({ error: 'bad week' }, 400);
    const h = ((u.data && u.data.hist) || []).find((x) => x.s === 'W' + date.replace(/-/g, ''));
    if (!h) return json({ error: '해당 주간 챌린지 기록이 없습니다.' }, 400);
    const k = 'w:' + date;
    const rec = (await store.get(k, { type: 'json' })) || { rows: [] };
    const row = { n: u.nick, f: int(h.f, 1, MAX_FLOOR, 1), k: int(h.k, 0, 99999), w: h.r === 'win' ? 1 : 0 };
    const i = rec.rows.findIndex((x) => x.n.toLowerCase() === u.nick.toLowerCase());
    const better = (a, c) => a.f > c.f || (a.f === c.f && a.k > c.k);
    if (i < 0) rec.rows.push(row);
    else if (better(row, rec.rows[i])) rec.rows[i] = row;
    rec.rows.sort((a, c) => c.f - a.f || c.k - a.k);
    rec.rows = rec.rows.slice(0, 50);
    await store.setJSON(k, rec);
    return json({ ok: true, date, rows: rec.rows.slice(0, 20) });
  }
  if (b.action === 'sprintSubmit') {
    const sp = u.data && u.data.meta && u.data.meta.sprint;
    if (!sp || ![kstToday(), kstToday(-1)].includes(sp.date)) return json({ error: '스프린트 기록이 없습니다.' }, 400);
    const k = 'sp:' + sp.date;
    const rec = (await store.get(k, { type: 'json' })) || { rows: [] };
    const row = { n: u.nick, turns: int(sp.turns, 0, 1e7), time: int(sp.time, 0, 1e7), t: Date.now() };
    const i = rec.rows.findIndex((x) => x.n.toLowerCase() === u.nick.toLowerCase());
    const better = (a, c) => a.turns < c.turns || (a.turns === c.turns && a.time < c.time);
    if (i < 0) rec.rows.push(row);
    else if (better(row, rec.rows[i])) rec.rows[i] = row;
    rec.rows.sort((a, c) => a.turns - c.turns || a.time - c.time);
    rec.rows = rec.rows.slice(0, 50);
    await store.setJSON(k, rec);
    return json({ ok: true, date: sp.date, rows: rec.rows.slice(0, 20) });
  }
  if (b.action === 'deepSubmit') {
    const db = u.data && u.data.meta && u.data.meta.deepBest;
    if (!db || !(int(db.f, 0, HARD_FLOOR) > 15)) return json({ error: '심층 기록이 없습니다.' }, 400);
    const row = { n: u.nick, f: int(db.f, 16, HARD_FLOOR, 16), k: int(db.k, 0, 99999), c: CLS_IDS.includes(db.c) ? db.c : 'scav', rk: int(db.rk, 0, 5), s: SEED.test(String(db.s || '')) ? String(db.s) : '', t: int(db.t, 0, 1e7), ts: Date.now() };
    const better = (a, c) => a.f > c.f || (a.f === c.f && (a.k > c.k || (a.k === c.k && a.t < c.t)));
    let out = [];
    for (const key of ['dp:all', 'dp:W:' + monKst()]) {
      const rec = (await store.get(key, { type: 'json' })) || { rows: [] };
      const i = rec.rows.findIndex((x) => x.n.toLowerCase() === u.nick.toLowerCase());
      if (i < 0) rec.rows.push(row);
      else if (better(row, rec.rows[i])) rec.rows[i] = row;
      rec.rows.sort((a, c) => c.f - a.f || c.k - a.k || a.t - c.t);
      rec.rows = rec.rows.slice(0, 100);
      await store.setJSON(key, rec);
      if (key === 'dp:all') out = rec.rows.slice(0, 20);
    }
    return json({ ok: true, rows: out });
  }
  if (b.action === 'shipShow') {
    const sh = (u.data && u.data.ship) || {};
    const eq = sh.eq || {};
    if (!Object.keys(eq).length) return json({ error: '장착한 부품이 없습니다.' }, 400);
    const enh = {};
    for (const k of Object.keys(eq)) enh[eq[k]] = int(sh.enh && sh.enh[eq[k]], 0, 3);
    const m = (u.data && u.data.meta) || {};
    /* v2.1.0 Phase 5: 갤러리 row 에 심층 최고 도달 층(d)도 함께 저장한다.
     * v2.6.x: 장착 코스메틱(프로필 아바타 av · 칭호 tit · 함선 스킨 shp)도 row 에 함께 저장한다. */
    const row = { n: u.nick, eq, enh, l: int(sh.launched, 0, 99), b: int(m.best, 0, HARD_FLOOR), w: int(m.wins, 0, 1e6), d: int(m.deep, 0, HARD_FLOOR), av: cosEqPick(m, 'av'), tit: cosEqPick(m, 'tit'), shp: cosEqPick(m, 'shp'), t: Date.now() };
    const rec = (await store.get('g:ships', { type: 'json' })) || { rows: [] };
    rec.rows = rec.rows.filter((x) => x.n.toLowerCase() !== u.nick.toLowerCase());
    rec.rows.push(row);
    rec.rows.sort((a, c) => c.t - a.t);
    rec.rows = rec.rows.slice(0, 200);
    await store.setJSON('g:ships', rec);
    return json({ ok: true });
  }
  if (b.action === 'save') {
    if (JSON.stringify(b.data || {}).length > 30000) return json({ error: 'too large' }, 413);
    u.data = sanitize(b.data, u.data);
    await store.setJSON(key(uid), u);
    await trackVisit(store, { u, count: false });
    return json({ ok: true, data: u.data });
  }
  return json({ error: 'unknown action' }, 400);
}

// 계정 데이터 이중 보관: 메인 저장소가 비어 있으면 백업에서 자동 복구
function withBackup(store, bak) {
  const acct = (k) => /^(u:|n:|t:)/.test(k);
  return {
    async get(k, o) {
      let v = await store.get(k, o);
      if (v == null && acct(k)) {
        try { v = await bak.get(k, o); if (v != null) await store.setJSON(k, v); } catch {}
      }
      return v;
    },
    async setJSON(k, v) {
      await store.setJSON(k, v);
      if (acct(k)) { try { await bak.setJSON(k, v); } catch {} }
    },
    async delete(k) { await store.delete(k); if (acct(k)) { try { await bak.delete(k); } catch {} } },
  };
}

export default async (req) => {
  const { getStore } = await import('@netlify/blobs');
  const main = getStore({ name: 'dungeon-users', consistency: 'strong' });
  const bak = getStore({ name: 'dungeon-users-bak', consistency: 'strong' });
  return handle(req, withBackup(main, bak));
};

export const config = { path: '/api' };
