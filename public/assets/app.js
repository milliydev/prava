'use strict';
/* ================= Yordamchilar ================= */
const USE_PATH = !window.__ARTIFACT__ && /^https?:$/.test(location.protocol);
const H = USE_PATH ? '' : '#';
const curKey = () => USE_PATH ? location.pathname : location.hash;
function go(p) { if (USE_PATH) { history.pushState(null, '', p); router(); } else location.hash = '#' + p; }

const $app = document.getElementById('app');
// Serverga sinxronlanadigan progress kalitlari (Telegram orqali kirganda)
const SYNC_KEYS = ['mistakes', 'tickets', 'exam', 'answered', 'streak', 'marathon', 'quizBest'];
const store = {
  get(k, d) { try { const v = localStorage.getItem('yolchi_' + k); return v ? JSON.parse(v) : d; } catch (e) { return d; } },
  set(k, v, ts) {
    try { localStorage.setItem('yolchi_' + k, JSON.stringify(v)); } catch (e) {}
    if (SYNC_KEYS.includes(k)) { const m = this.get('_ts', {}); m[k] = ts || Date.now(); try { localStorage.setItem('yolchi__ts', JSON.stringify(m)); } catch (e) {} if (!ts) sync.schedule(); }
  },
  del(k) { try { localStorage.removeItem('yolchi_' + k); } catch (e) {} }
};
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const shuffle = a => { a = [...a]; for (let i = a.length - 1; i > 0; i--) { const j = Math.random() * (i + 1) | 0; [a[i], a[j]] = [a[j], a[i]]; } return a; };
const fmt = s => `${String(Math.max(0, s) / 60 | 0).padStart(2, '0')}:${String(Math.max(0, s) % 60).padStart(2, '0')}`;
const DEVICE = (() => {
  let d = store.get('device', null);
  if (!d) { d = ((window.crypto && crypto.randomUUID) ? crypto.randomUUID() : Date.now() + '' + Math.random()).replace(/[^a-zA-Z0-9]/g, '').slice(0, 32); store.set('device', d); }
  return d;
})();
/* Yuklanish: tepadagi chiziq va sahifa skeleti */
const $bar = Object.assign(document.createElement('div'), { className: 'topbar' });
document.body.appendChild($bar);
let busy = 0, barT = null, barAt = 0;
const BAR_MIN = 350; // juda tez javobda ham chiziq ko'zga ko'rinsin
function loadStart() {
  if (busy++) return;
  clearTimeout(barT); barAt = Date.now();
  $bar.className = 'topbar'; void $bar.offsetWidth; $bar.className = 'topbar on';
}
function loadEnd() {
  if (--busy > 0) return;
  busy = 0;
  barT = setTimeout(() => {
    if (busy) return;
    $bar.className = 'topbar on done';
    barT = setTimeout(() => { if (!busy) $bar.className = 'topbar'; }, 500);
  }, Math.max(0, BAR_MIN - (Date.now() - barAt)));
}
const skeleton = () => `<div class="skel" role="status" aria-label="Yuklanmoqda"><div class="sk sk-h"></div><div class="sk sk-p"></div><div class="sk sk-p short"></div><div class="sk-grid">${'<div class="sk sk-card"></div>'.repeat(6)}</div></div>`;
/* ================= Foydalanuvchi (Telegram Mini App) ================= */
const TG = window.Telegram && window.Telegram.WebApp && window.Telegram.WebApp.initData ? window.Telegram.WebApp : null;
const session = { token: store.get('utoken', ''), user: store.get('user', null) };
const sync = {
  t: null,
  schedule() { if (!session.token) return; clearTimeout(this.t); this.t = setTimeout(() => this.push(), 2000); },
  // faqat serverdagidan yangiroq kalitlar yuboriladi; server ham "yangisi yutadi" qoidasi bilan birlashtiradi
  async push(keepalive) {
    clearTimeout(this.t); if (!session.token) return;
    const ts = store.get('_ts', {}), sent = store.get('_sent', {}), data = {};
    SYNC_KEYS.forEach(k => { if (ts[k] && ts[k] > (sent[k] || 0)) data[k] = { v: store.get(k, null), t: ts[k] }; });
    if (!Object.keys(data).length) return;
    try {
      const r = await fetch('/api/state', { method: 'PUT', keepalive: !!keepalive, headers: { 'Content-Type': 'application/json', 'X-User-Token': session.token }, body: JSON.stringify({ data }) });
      if (r.status === 401) return logoutUser();
      if (r.ok) { Object.keys(data).forEach(k => sent[k] = data[k].t); store.set('_sent', sent); }
    } catch (e) { /* internet yo'q — keyingi o'zgarishda yana yuboriladi */ }
  },
  async pull() {
    const r = await fetch('/api/state', { headers: { 'X-User-Token': session.token } });
    if (r.status === 401) return logoutUser();
    if (!r.ok) return;
    const d = await r.json(), ts = store.get('_ts', {}), sent = store.get('_sent', {});
    for (const [k, e] of Object.entries(d.data || {})) {
      if (!SYNC_KEYS.includes(k)) continue;
      if (!ts[k] || e.t > ts[k]) store.set(k, e.v, e.t);
      sent[k] = Math.max(sent[k] || 0, e.t);
    }
    store.set('_sent', sent);
    if (d.user) { session.user = d.user; store.set('user', d.user); }
    this.push();
  }
};
function logoutUser() { session.token = ''; session.user = null; store.del('utoken'); store.del('user'); }
async function loginTelegram() {
  if (!TG) return;
  try { TG.ready(); TG.expand(); TG.setHeaderColor && TG.setHeaderColor(document.documentElement.dataset.theme === 'light' ? '#F5F6FF' : '#0B0E2E'); } catch (e) {}
  const r = await fetch('/api/auth/telegram', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ initData: TG.initData }) });
  if (!r.ok) return;
  const d = await r.json();
  // Bitta qurilmada boshqa Telegram akkaunt ochilsa — oldingi odamning progressi aralashmasin
  if (session.user && session.user.id !== d.user.id) { SYNC_KEYS.concat(['_ts', '_sent']).forEach(k => store.del(k)); }
  session.token = d.token; session.user = d.user;
  store.set('utoken', d.token); store.set('user', d.user);
}
async function bootUser() {
  try {
    await loginTelegram();
    if (session.token) await sync.pull();
  } catch (e) { /* tarmoq xatosi: sayt mahalliy progress bilan ishlayveradi */ }
}
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') sync.push(true); });
window.addEventListener('pagehide', () => sync.push(true));
// Yakunlangan test natijasi tarixga yoziladi
/* Statistika: qaysi sahifalar ochildi, qaysi test boshlandi/yakunlandi (admin paneldagi "Statistika" uchun) */
const TRK = { q: [], t: null, first: true };
function track(kind, detail) {
  try {
    TRK.q.push({ kind, ts: Date.now(), path: ((USE_PATH ? location.pathname : location.hash.replace(/^#/, '')) || '/').slice(0, 120), detail });
    if (TRK.q.length >= 20) flushTrack();
    else if (!TRK.t) TRK.t = setTimeout(flushTrack, TRK.first ? 1500 : 5000);
  } catch (e) {}
}
function flushTrack() {
  clearTimeout(TRK.t); TRK.t = null;
  if (!TRK.q.length) return;
  TRK.first = false;
  const events = TRK.q.splice(0, 50);
  const body = JSON.stringify({ device: DEVICE, events, src: TG ? 'tg' : 'web', touch: navigator.maxTouchPoints || 0,
    w: Math.min(screen.width, screen.height), screen: `${screen.width}x${screen.height}` });
  try { fetch('/api/track', { method: 'POST', keepalive: true, headers: { 'Content-Type': 'application/json', ...(session.token ? { 'X-User-Token': session.token } : {}) }, body }).catch(() => {}); } catch (e) {}
}
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') flushTrack(); });
window.addEventListener('pagehide', flushTrack);
function saveAttempt(a) {
  track('finish', a);
  if (!session.token) return;
  fetch('/api/attempts', { method: 'POST', keepalive: true, headers: { 'Content-Type': 'application/json', 'X-User-Token': session.token }, body: JSON.stringify(a) }).catch(() => {});
}

async function api(path, opts = {}) {
  opts.headers = { ...(opts.headers || {}), 'X-Device-Id': DEVICE, ...(session.token ? { 'X-User-Token': session.token } : {}) };
  loadStart();
  try {
    const r = await fetch('/api' + path, opts);
    const data = await r.json().catch(() => ({}));
    if (r.status === 402) throw Object.assign(new Error(data.error || 'Premium kerak'), { paywall: true });
    if (!r.ok) throw new Error(data.error || 'Server javob bermadi');
    return data;
  } finally { loadEnd(); }
}
let ME = null, meP = null;
// bir vaqtda bir nechta chaqiruv bitta so'rovni kutadi
const me = async () => ME || (meP = meP || api('/me').catch(() => ({ premium: false })).then(u => { meP = null; return (ME = u); }));
const somFmt = n => n.toLocaleString('ru-RU').replace(/,/g, ' ') + " so'm";
let META = window.__META || null;
const meta = async () => META || (META = await api('/meta'));
let cleanup = null; // joriy sahifaning taymerlarini to'xtatish uchun
let navId = 0; // eng oxirgi o'tishni aniqlash uchun

function setNav(route) {
  document.querySelectorAll('#tabbar a').forEach(a => a.classList.toggle('on', a.getAttribute('href').replace(/^#/, '') === '/' + route));
  document.querySelectorAll('#nav a').forEach(a => a.classList.toggle('on', a.getAttribute('href').replace(/^#/, '') === '/' + route));
}
document.getElementById('themeBtn').onclick = () => {
  const r = document.documentElement;
  const dark = r.dataset.theme ? r.dataset.theme === 'dark' : matchMedia('(prefers-color-scheme: dark)').matches;
  r.dataset.theme = dark ? 'light' : 'dark';
  store.set('theme', r.dataset.theme);
};
function errorView(e) {
  if (e.paywall) { $app.innerHTML = `<div class="page-head"><h1>Premium bo'lim</h1><p>${esc(e.message)}. Bepul tarifda dastlabki biletlar, kuniga bir necha imtihon, mavzular, qo'llanma va belgilar ochiq.</p></div><a class="btn" href="${H}/tarif">Tariflarni ko'rish</a> <a class="btn secondary" href="${H}/">Bosh sahifa</a>`; return; }
  $app.innerHTML = `<div class="page-head"><h1>Ma'lumot yuklanmadi</h1><p>${esc(e.message)}. Internet aloqasini tekshirib, sahifani yangilang.</p></div><button class="btn" onclick="location.reload()">Sahifani yangilash</button>`;
}

/* ================= Progress ================= */
const progress = {
  mistakes: () => store.get('mistakes', []),
  addMistake(id) { const m = this.mistakes(); if (!m.includes(id)) { m.push(id); store.set('mistakes', m); } },
  removeMistake(id) { store.set('mistakes', this.mistakes().filter(x => x !== id)); },
  tickets: () => store.get('tickets', {}),
  saveTicket(n, right, total) { const t = this.tickets(); t[n] = { right, total, at: Date.now() }; store.set('tickets', t); },
  exam: () => store.get('exam', { tests: 0, passed: 0, best: null }),
  saveExam(right, passed) { const s = this.exam(); s.tests++; if (passed) s.passed++; s.best = Math.max(s.best ?? 0, right); store.set('exam', s); },
  answered: () => store.get('answered', 0),
  incAnswered() {
    store.set('answered', this.answered() + 1);
    const day = d => d.toISOString().slice(0, 10), today = day(new Date()), y = day(new Date(Date.now() - 864e5));
    const s = store.get('streak', { last: '', n: 0 });
    if (s.last !== today) store.set('streak', { last: today, n: s.last === y ? s.n + 1 : 1 });
  },
  streak() { const s = store.get('streak', { last: '', n: 0 }), d = Date.now(); return [new Date(d), new Date(d - 864e5)].some(x => x.toISOString().slice(0, 10) === s.last) ? s.n : 0; }
};

/* ================= Router ================= */
const TITLES = { '': 'Prava test 2026 — YHQ biletlari onlayn', biletlar: 'Prava biletlari 2026', bilet: 'Prava bileti', imtihon: 'Prava imtihoni onlayn', mavzular: 'YHQ mavzulari bo\'yicha test', mavzu: 'YHQ testi', marafon: 'Barcha testlar — barcha savollar', viktorina: 'YHQ viktorina', qollanma: 'YHQ qo\'llanma', bob: 'YHQ qo\'llanma', belgilar: 'Yo\'l belgilari', xatolar: 'Xatolar ustida ishlash', tarif: 'Tariflar', instruktorlar: 'Avtoinstruktor tanlash' };
const routes = {
  '': home, 'biletlar': tickets, 'bilet': ticket, 'imtihon': examIntro, 'imtihon-boshlash': exam,
  'mavzular': topics, 'mavzu': topic, 'viktorina': quizIntro, 'viktorina-boshlash': quiz,
  'marafon': marathonIntro, 'marafon-yechish': marathon, 'tarif': tarif, 'instruktorlar': instructors, 'qollanma': guide, 'bob': chapter, 'belgilar': signs, 'xatolar': mistakes
};
async function router() {
  if (cleanup) { cleanup(); cleanup = null; }
  const [route, arg] = (USE_PATH ? location.pathname : location.hash.replace(/^#/, '')).replace(/^\/+/, '').split('/');
  setNav(route);
  track('view');
  window.scrollTo(0, 0);
  const fn = routes[route] || notFound;
  document.title = (TITLES[route] || 'Prava test onlayn') + ' — Oson Hayda';
  const id = ++navId;
  loadStart();
  // ma'lumot tez kelsa skelet ko'rinmaydi, sekin kelsa bo'sh joy o'rniga chiqadi
  const skelT = setTimeout(() => { if (id === navId) $app.innerHTML = skeleton(); }, 150);
  try { await fn(arg && decodeURIComponent(arg)); } catch (e) { if (id === navId) errorView(e); }
  finally { clearTimeout(skelT); loadEnd(); }
  if (id !== navId) return;
  $app.classList.remove('enter'); void $app.offsetWidth; $app.classList.add('enter');
}
window.addEventListener('hashchange', router);
window.addEventListener('popstate', () => { if (USE_PATH) router(); });
document.addEventListener('click', e => {
  if (!USE_PATH || e.defaultPrevented || e.button || e.metaKey || e.ctrlKey || e.shiftKey) return;
  const a = e.target.closest('a[href^="/"]');
  if (!a || a.target || a.hasAttribute('download') || a.getAttribute('href').startsWith('/api/') || a.getAttribute('href').startsWith('/admin')) return;
  e.preventDefault(); history.pushState(null, '', a.getAttribute('href')); router();
});
if (!USE_PATH) document.querySelectorAll('header a[href^="/"], #tabbar a[href^="/"]').forEach(a => a.setAttribute('href', '#' + a.getAttribute('href')));
if (!USE_PATH && location.pathname.length > 1 && !location.hash && /^https?:$/.test(location.protocol)) location.hash = location.pathname;
function notFound() { $app.innerHTML = `<div class="page-head"><h1>Sahifa topilmadi</h1><p>Bunday sahifa yo'q. Bosh sahifadan kerakli bo'limni tanlang.</p></div><a class="btn" href="${H}/">Bosh sahifa</a>`; }

/* ================= Bosh sahifa ================= */
const ic = d => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
const ICONS = {
  ticket: ic('<path d="M4 6h16v4a2 2 0 0 0 0 4v4H4v-4a2 2 0 0 0 0-4z"/><path d="M10 9v6"/>'),
  clock: ic('<circle cx="12" cy="13" r="8"/><path d="M12 9v4l2.5 2M9 2h6"/>'),
  play: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5.5v13a1 1 0 0 0 1.5.86l10.5-6.5a1 1 0 0 0 0-1.72L9.5 4.64A1 1 0 0 0 8 5.5z" fill="currentColor"/></svg>',
  bolt: ic('<path d="M13 2 4 14h7l-1 8 9-12h-7z"/>'),
  book: ic('<path d="M4 5h6a2 2 0 0 1 2 2v12a2 2 0 0 0-2-2H4zM20 5h-6a2 2 0 0 0-2 2v12a2 2 0 0 1 2-2h6z"/>'),
  cap: ic('<path d="M12 3 2 8l10 5 10-5z"/><path d="M6 10.5V16c3 2.5 9 2.5 12 0v-5.5"/>'),
  warn: ic('<path d="M12 3 22 20H2z"/><path d="M12 10v4M12 17h.01"/>'),
  heart: ic('<path d="M19.5 12.6 12 20l-7.5-7.4A4.8 4.8 0 0 1 12 6.4a4.8 4.8 0 0 1 7.5 6.2z"/><path d="m12 8.5-1.5 3h3L12 15"/>'),
  user: ic('<circle cx="12" cy="8" r="4"/><path d="M4 21c1.2-4 4.3-6 8-6s6.8 2 8 6"/>'),
  star: ic('<path d="m12 3 2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1-4.4-4.3 6.1-.9z"/>'),
  road: ic('<path d="M7 3 3 21M17 3l4 18"/><path d="M12 4v3M12 11v3M12 18v2"/>'),
  list: ic('<path d="M9 6h11M9 12h11M9 18h11"/><path d="M4 6h.01M4 12h.01M4 18h.01"/>'),
  chat: ic('<path d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12z"/><path d="M8.5 11.5h.01M12 11.5h.01M15.5 11.5h.01"/>'),
  gift: ic('<rect x="3" y="8" width="18" height="13" rx="2"/><path d="M12 8v13M3 12h18M12 8S10.5 3 8 3.5 7 8 12 8zm0 0s1.5-5 4-4.5S17 8 12 8z"/>'),
  fire: '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M12 2c1 4 5 5.5 5 11a5 5 0 0 1-10 0c0-2.4 1.2-3.9 2.3-5 .3 1.6 1 2.6 2 3 0-3.2-.8-5.8.7-9z" fill="currentColor"/></svg>'
};
const pct = (a, b) => b ? Math.round(a / b * 100) : 0;
async function home() {
  const m = await meta(), u = await me();
  const pro = u.premium ? '' : '<span class="pro">PRO</span>';
  const ex = progress.exam(), tk = progress.tickets(), mist = progress.mistakes().length;
  const passed = Object.values(tk).filter(t => t.total - t.right <= m.exam.maxErrors).length;
  const tried = Object.keys(tk).length;
  const mm = store.get('marathon', null), mDone = mm ? Object.keys(mm.ans).length : 0;
  const answered = progress.answered(), streak = progress.streak();
  // tayyorgarlik: o'tilgan biletlar ulushi (60%) + marafon qamrovi (40%)
  const ready = Math.min(100, Math.round(pct(passed, m.tickets) * .6 + pct(mDone, m.total) * .4));
  const note = !answered ? "Birinchi biletni yeching — natijangiz shu yerda ko'rinadi."
    : ready >= 85 ? "Ajoyib! Imtihonga tayyorsiz — bir-ikki marta imtihon rejimida mashq qiling."
    : mist ? `${mist} ta xato savolni takrorlasangiz, natija tezroq oshadi.` : "Yaxshi ketyapsiz — biletlarni davom ettiring.";
  const tile = (href, color, icon, title, sub, extra = '') => `<a class="tile ${color}" href="${H}${href}"><span class="ic ${color}">${icon}</span><span class="tx"><b>${title}</b><small>${sub}</small></span>${extra}</a>`;
  $app.innerHTML = `
  <section class="dash fade">
    <div class="ready">
      <div class="ready-top">
        <div><small>${session.user ? `Salom, ${esc(session.user.first_name)}! · ` : ''}Tayyorgarlik darajasi</small><b class="ready-pct">${ready}<sup>%</sup></b></div>
        <div class="ready-side">
          ${streak ? `<span class="streak">${ICONS.fire}${streak} kun ketma-ket</span>` : ''}
          <div class="counts"><span class="ok" title="O'tilgan biletlar">✓ ${passed}</span><span class="bad" title="Takrorlash kerak bo'lgan savollar">✕ ${mist}</span><span class="mu" title="Javob berilgan savollar">${answered} javob</span></div>
        </div>
      </div>
      <div class="meter" role="progressbar" aria-label="Tayyorgarlik" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${ready}"><i style="width:${ready}%"></i></div>
      <p class="ready-note">${note}${!session.user && m.bot ? ` <a href="https://t.me/${esc(m.bot)}" target="_blank" rel="noopener">Natijalarni saqlash uchun Telegram orqali kiring →</a>` : ''}</p>
    </div>
    <a class="promo" href="${H}/tarif">${ICONS.gift}<span><b>${u.open ? 'Hammasi bepul' : u.premium ? 'Premium faol' : 'Premium'}</b><br><small>${u.open ? 'vaqtincha barcha bo\'limlar ochiq' : u.premium ? new Date(u.premium_until).toLocaleDateString('ru-RU') + ' gacha' : "10 000 so'mdan"}</small></span></a>
  </section>
  <section class="bigcards">
    <a class="bigcard" href="${H}/imtihon"><span class="bc-tx"><b>Imtihon</b><small>${m.exam.size} savol · ${m.exam.minutes} daqiqa · ${m.exam.maxErrors} xato</small></span><span class="bc-ic">${ICONS.play}</span></a>
    <a class="bigcard b-mint" href="${H}/biletlar"><span class="bc-tx"><b>Biletlar</b><small>${passed} / ${m.tickets} o'tildi</small><span class="bc-bar"><i style="width:${pct(passed, m.tickets)}%"></i></span></span><span class="bc-ic">${ICONS.ticket}</span></a>
    <a class="bigcard b-deep" href="${H}/marafon"><span class="bc-tx"><b>Barcha testlar</b><small>${mDone ? `${mDone} / ${m.total} savol` : `Barcha ${m.total} savol ketma-ket`}</small>${mDone ? `<span class="bc-bar"><i style="width:${pct(mDone, m.total)}%"></i></span>` : ''}</span><span class="bc-ic">${ICONS.road}</span></a>
  </section>
  <h2 class="home-h2">Bo'limlar <small>${m.total} ta savol bazada</small></h2>
  <div class="tiles">
    ${tile('/mavzular', 'c-indigo', ICONS.list, "Mavzular", "Qiyin bo'limlarni alohida mashq qiling")}
    ${tile('/xatolar', 'c-red', ICONS.heart, 'Xatolar' + pro, mist ? `${mist} ta savol takrorlashni kutmoqda` : "Hozircha xato yo'q", mist ? `<em class="badge">${mist}</em>` : '')}
    ${tile('/viktorina', 'c-amber', ICONS.bolt, 'Viktorina' + pro, "15 soniyada javob bering, ball yig'ing", store.get('quizBest', 0) ? `<em class="badge">${store.get('quizBest', 0)}</em>` : '')}
    ${tile('/qollanma', 'c-mint', ICONS.cap, "Qo'llanma", "Qoidalar sodda tilda, boblar bo'yicha")}
    ${tile('/belgilar', 'c-amber', (window.SIGNS && SIGNS.main_road ? SIGNS.main_road.svg.replace('role="img"', 'aria-hidden="true" class="sign-ic"') : ICONS.warn), "Yo'l belgilari", "Shakli va rangidan tanib oling")}
    ${tile('/instruktorlar', 'c-deep', ICONS.user, 'Instruktorlar', "Narx, mashina va bo'sh vaqtlar")}
    ${tile('/imtihon', 'c-mint', ICONS.clock, 'Imtihon natijalari', ex.tests ? `${ex.passed} / ${ex.tests} muvaffaqiyatli` : 'Hali topshirilmagan', ex.tests ? `<i class="bar"><i style="width:${pct(ex.passed, ex.tests)}%"></i></i>` : '')}
  </div>
`;
}

/* ================= Biletlar ================= */
async function tickets() {
  const m = await meta(), tk = progress.tickets(), u = await me();
  $app.innerHTML = `<div class="page-head"><h1>Biletlar</h1><p>Har bir biletda ${m.ticketSize} ta savol. ${m.exam.maxErrors} tagacha xato qilsangiz, bilet yashil rangga kiradi.</p></div>
  ${m.tickets ? `<div class="tickets">${Array.from({ length: m.tickets }, (_, i) => {
    const n = i + 1, r = tk[n]; const cls = r ? (r.total - r.right <= m.exam.maxErrors ? 'pass' : 'fail') : '';
    const locked = !u.premium && m.freeTickets && n > m.freeTickets;
    if (locked) return `<a class="ticket locked" href="${H}/tarif" aria-label="${n}-bilet, premium"><b>${n}</b><small>🔒 premium</small></a>`;
    return `<a class="ticket ${cls}" href="${H}/bilet/${n}"><b>${n}</b><small>${r ? r.right + '/' + r.total : 'yechilmagan'}</small></a>`;
  }).join('')}</div>` : `<div class="empty">Biletlar hali qo'shilmagan.</div>`}`;
}
async function ticket(n) {
  const d = await api('/tickets/' + encodeURIComponent(n));
  runTest({ title: `${d.number}-bilet`, questions: d.questions, mode: 'ticket', ticket: d.number });
}

/* ================= Imtihon ================= */
async function examIntro() {
  const m = await meta(), ex = progress.exam();
  $app.innerHTML = `<div class="page-head"><h1>Imtihon rejimi</h1><p>Haqiqiy imtihondagi kabi: barcha mavzulardan ${m.exam.size} ta tasodifiy savol, ${m.exam.minutes} daqiqa vaqt. ${m.exam.maxErrors} tadan ko'p xato qilsangiz, imtihon to'xtaydi.</p></div>
  <a class="btn" href="${H}/imtihon-boshlash">Imtihonni boshlash</a>
  <div class="stats"><div><b>${ex.tests}</b><span>topshirilgan</span></div><div><b>${ex.passed}</b><span>muvaffaqiyatli</span></div><div><b>${ex.tests ? Math.round(ex.passed / ex.tests * 100) + '%' : '—'}</b><span>o'tish ko'rsatkichi</span></div></div>`;
}
async function exam() {
  const m = await meta(); const d = await api('/exam');
  runTest({ title: 'Imtihon', questions: d.questions, mode: 'exam', seconds: m.exam.minutes * 60, maxErrors: m.exam.maxErrors });
}

/* ================= Mavzular ================= */
async function topics() {
  const list = await api('/topics');
  $app.innerHTML = `<div class="page-head"><h1>Mavzular</h1><p>Har bir mavzu bo'yicha barcha savollarni ketma-ket yeching.</p></div>
  <div class="topics">${list.map(t => `<a class="topic" href="${H}/mavzu/${t.id}"><span><b>${esc(t.title)}</b><small>${esc(t.description)}</small></span><em>${t.count} savol</em></a>`).join('')}</div>`;
}
async function topic(id) {
  const [list, qs] = await Promise.all([api('/topics'), api('/topics/' + encodeURIComponent(id))]);
  const t = list.find(x => x.id === id);
  if (!qs.length) { $app.innerHTML = `<div class="page-head"><h1>${esc(t ? t.title : 'Mavzu')}</h1></div><div class="empty">Bu mavzuda hali savollar yo'q.</div>`; return; }
  runTest({ title: t ? t.title : 'Mavzu', questions: qs, mode: 'topic', topicId: id });
}

/* ================= Xatolar ================= */
async function mistakes() {
  const ids = progress.mistakes();
  if (!ids.length) {
    $app.innerHTML = `<div class="page-head"><h1>Xatolar ustida ishlash</h1></div><div class="empty">Xato qilingan savollar yo'q. Bilet yoki imtihon yeching — xato javob bergan savollaringiz shu yerga tushadi.<div style="margin-top:16px"><a class="btn" href="${H}/biletlar">Biletlarni ochish</a></div></div>`;
    return;
  }
  const d = await api('/questions/by-ids', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ids }) });
  runTest({ title: 'Xatolar ustida ishlash', questions: shuffle(d.questions), mode: 'mistakes' });
}

/* ================= Test dvigateli ================= */
const CAR = `<svg class="car" id="car" viewBox="0 0 46 26" aria-hidden="true"><rect x="2" y="3" width="42" height="20" rx="6" fill="#F3C31B"/><rect x="28" y="6" width="9" height="14" rx="2" fill="#2E3338" opacity=".75"/><rect x="8" y="6" width="7" height="14" rx="2" fill="#2E3338" opacity=".5"/></svg>`;
const FLAG = `<svg class="flag" viewBox="0 0 22 22" aria-hidden="true"><rect width="22" height="22" fill="#fff"/><path d="M0 0h5.5v5.5H0zM11 0h5.5v5.5H11zM5.5 5.5H11V11H5.5zM16.5 5.5H22V11h-5.5zM0 11h5.5v5.5H0zM11 11h5.5v5.5H11zM5.5 16.5H11V22H5.5zM16.5 16.5H22V22h-5.5z" fill="#222"/></svg>`;

// Ovozli tushuntirish: sahifa qayta chizilganda ham ijro to'xtamasin, shuning uchun DOM dan tashqarida
const voice = new Audio(); voice.preload = 'none';
const voiceLabel = () => voice.paused ? '🔊 Ovozli tushuntirish' : '⏸ Ovozni to\'xtatish';
const mmss = t => (t = Math.max(0, Math.floor(t || 0)), `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`);
// ovoz vaqti: "0:12 / 0:45" va progress chizig'i (sahifa qayta chizilmaydi)
function voiceUI() {
  const bar = document.getElementById('vBar'); if (!bar) return;
  const mine = voice.getAttribute('src') === bar.dataset.src;
  const active = mine && !voice.ended && (!voice.paused || voice.currentTime > 0 || bar.classList.contains('wait'));
  bar.hidden = !active;
  if (!active) return;
  const dur = isFinite(voice.duration) && voice.duration > 0 ? voice.duration : 0;
  const waiting = bar.classList.contains('wait') && voice.readyState < 3;
  bar.querySelector('.vt').textContent = waiting && !voice.currentTime ? 'Yuklanmoqda…' : `${mmss(voice.currentTime)} / ${dur ? mmss(dur) : '…'}`;
  bar.querySelector('i').style.transform = `scaleX(${dur ? Math.min(1, voice.currentTime / dur) : 0})`;
}
['timeupdate', 'loadedmetadata', 'durationchange', 'seeked'].forEach(ev => voice.addEventListener(ev, voiceUI));
voice.addEventListener('waiting', () => { const bar = document.getElementById('vBar'); if (bar) { bar.classList.add('wait'); voiceUI(); } });
['playing', 'pause', 'ended', 'error'].forEach(ev => voice.addEventListener(ev, () => { const bar = document.getElementById('vBar'); if (bar) bar.classList.remove('wait'); voiceUI(); }));
['play', 'pause', 'ended'].forEach(ev => voice.addEventListener(ev, () => { const b = document.getElementById('voiceBtn'); if (!b) return; if (b.classList.contains('ib')) { const on = !voice.paused && !voice.ended; b.innerHTML = on ? TI.pause : TI.play; b.classList.toggle('on', on); b.setAttribute('aria-label', on ? 'Ovozli tushuntirishni to\'xtatish' : 'Ovozli tushuntirish'); } else b.textContent = voiceLabel(); }));
const TI = {
  back: '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 5l-7 7 7 7"/></svg>',
  next: '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 5l7 7-7 7"/></svg>',
  flag: '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 21V4"/><path d="M5 4h11l-2 4 2 4H5"/></svg>',
  chart: '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M4 20h16"/><path d="M7 16v-4M12 16V7M17 16v-6"/></svg>',
  play: '<svg viewBox="0 0 24 24" width="22" height="22" fill="currentColor" aria-hidden="true"><path d="M7 4.8v14.4a1 1 0 0 0 1.5.86l11.2-7.2a1 1 0 0 0 0-1.72L8.5 3.94A1 1 0 0 0 7 4.8z"/></svg>',
  pause: '<svg viewBox="0 0 24 24" width="22" height="22" fill="currentColor" aria-hidden="true"><rect x="6" y="4" width="4.2" height="16" rx="1.2"/><rect x="13.8" y="4" width="4.2" height="16" rx="1.2"/></svg>',
  cap: '<svg viewBox="0 0 24 24" width="23" height="23" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 9l10-5 10 5-10 5z"/><path d="M6 11v5c0 1.5 2.7 3 6 3s6-1.5 6-3v-5"/><path d="M22 9v5"/></svg>',
  again: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 12a9 9 0 1 0 3-6.7"/><path d="M3 4v5h5"/></svg>'
};
function voiceToggle(src) {
  if (voice.getAttribute('src') !== src) { voice.preload = 'auto'; voice.src = src; }
  const bar = document.getElementById('vBar');
  if (voice.paused) { track('voice'); if (bar && voice.readyState < 3) bar.classList.add('wait'); voice.play().catch(() => { if (bar) bar.classList.remove('wait'); voiceUI(); }); } else voice.pause();
  voiceUI();
}
// Yuklanayotgan rasm o'rnida "Rasm yuklanmoqda…" ko'rinadi; keyingi savol rasmi oldindan yuklab qo'yiladi
function watchImage(box) {
  const img = box && box.querySelector('img'); if (!img) return;
  img.loading = 'eager';
  if (img.complete && img.naturalWidth) return;
  box.classList.add('loading');
  img.addEventListener('load', () => box.classList.remove('loading'), { once: true });
  img.addEventListener('error', () => { box.classList.remove('loading'); box.classList.add('failed'); }, { once: true });
}
const preloaded = new Set();
function preloadImage(q) {
  const src = q && q.image; if (!src || !/^(\/uploads\/|https:\/\/)/.test(src) || preloaded.has(src)) return;
  preloaded.add(src); const im = new Image(); im.src = src;
}
function runTest(cfg) {
  const S = { ...cfg, i: 0, ans: {}, showExp: {}, left: cfg.seconds || 0, done: false, hash: curKey(), started: Date.now() };
  track('start', { mode: cfg.mode, ref: cfg.mode === 'ticket' ? String(cfg.ticket) : cfg.mode === 'topic' ? (cfg.topicId || '') : '', title: cfg.title, total: cfg.questions.length });
  if (cfg.saved) {
    S.questions.forEach((q, n) => { if (cfg.saved[q.id] !== undefined) S.ans[n] = cfg.saved[q.id]; });
    const firstOpen = S.questions.findIndex((q, n) => S.ans[n] === undefined);
    S.i = firstOpen >= 0 ? firstOpen : 0;
  }
  const BLOCK = 50, paged = S.questions.length > 60;
  let timer = null;
  if (S.mode === 'exam') {
    timer = setInterval(() => {
      S.left--;
      const el = document.getElementById('timer');
      if (el) { el.textContent = fmt(S.left); el.classList.toggle('low', S.left < 120); }
      if (S.left <= 0) finish();
    }, 1000);
  }
  const onKey = e => {
    if (e.target.matches("input,textarea") || document.querySelector("dialog.zoom[open], #rsBg")) return;
    const fk = /^F([1-6])$/.exec(e.key);
    const n = fk ? +fk[1] : parseInt(e.key, 10);
    if (n >= 1 && n <= 6) { e.preventDefault(); pick(n - 1); }
    else if (e.key === 'ArrowRight' || e.key === 'Enter') move(1);
    else if (e.key === 'ArrowLeft') move(-1);
  };
  // Barmoq bilan chapga surilsa — keyingi savol, o'ngga — oldingi savol
  let sw = null;
  const onTouchStart = e => {
    if (e.touches.length !== 1 || !e.target.closest('.testwrap') || e.target.closest('.numstrip, .ai-panel, dialog, .rs-bg')) { sw = null; return; }
    const t = e.touches[0]; sw = { x: t.clientX, y: t.clientY, t: Date.now(), lock: 0, dx: 0, card: $app.querySelector('.qcard') };
  };
  const edge = d => (d < 0 && S.i >= S.questions.length - 1) || (d > 0 && S.i <= 0);
  const onTouchMove = e => {
    if (!sw || !sw.card) return;
    const t = e.touches[0], dx = t.clientX - sw.x, dy = t.clientY - sw.y;
    if (!sw.lock) {
      if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return;
      sw.lock = Math.abs(dx) > Math.abs(dy) * 1.2 ? 1 : -1;
    }
    if (sw.lock < 0) return;
    sw.dx = dx;
    const v = edge(dx) ? dx * .25 : dx;
    sw.card.style.transition = 'none';
    sw.card.style.transform = `translate3d(${v}px,0,0)`;
    sw.card.style.opacity = String(1 - Math.min(Math.abs(v) / 900, .35));
  };
  const springBack = card => { card.style.transition = 'transform .22s cubic-bezier(.2,.7,.3,1), opacity .22s'; card.style.transform = ''; card.style.opacity = ''; };
  const onTouchEnd = e => {
    if (!sw) return;
    const s = sw; sw = null;
    if (s.lock !== 1 || !s.card) return;
    const dx = s.dx, dt = Date.now() - s.t, fast = Math.abs(dx) / Math.max(dt, 1) > .3;
    if (document.querySelector('dialog.zoom[open]') || edge(dx) || (Math.abs(dx) < 70 && !(fast && Math.abs(dx) > 30))) { springBack(s.card); return; }
    const d = dx < 0 ? 1 : -1, w = s.card.offsetWidth || window.innerWidth;
    s.card.style.transition = 'transform .16s cubic-bezier(.4,0,1,1), opacity .16s';
    s.card.style.transform = `translate3d(${-d * w * .6}px,0,0)`;
    s.card.style.opacity = '0';
    let done = false; const go = () => { if (done) return; done = true; move(d); };
    s.card.addEventListener('transitionend', go, { once: true }); setTimeout(go, 190);
  };
  const onTouchCancel = () => { if (sw && sw.card) springBack(sw.card); sw = null; };
  document.addEventListener('touchstart', onTouchStart, { passive: true });
  document.addEventListener('touchmove', onTouchMove, { passive: true });
  document.addEventListener('touchend', onTouchEnd, { passive: true });
  document.addEventListener('touchcancel', onTouchCancel, { passive: true });
  document.addEventListener('keydown', onKey);
  cleanup = () => { clearInterval(timer); document.removeEventListener('keydown', onKey); document.removeEventListener('touchstart', onTouchStart); document.removeEventListener('touchend', onTouchEnd); document.removeEventListener('touchmove', onTouchMove); document.removeEventListener('touchcancel', onTouchCancel); voice.pause(); };

  const wrong = () => Object.entries(S.ans).filter(([i, a]) => a !== S.questions[i].correct).length;
  const right = () => Object.entries(S.ans).filter(([i, a]) => a === S.questions[i].correct).length;

  function render() {
    const q = S.questions[S.i], chosen = S.ans[S.i], answered = chosen !== undefined;
    if (voice.getAttribute('src') && voice.getAttribute('src') !== q.audio) voice.pause();
    const done = Object.keys(S.ans).length, total = S.questions.length;
    const oldStrip = $app.querySelector('.testwrap .numstrip'), stripX = oldStrip ? oldStrip.scrollLeft : 0;
    const visible = S.questions.map((x, n) => ({ x, n }));
    $app.innerHTML = `<div class="testwrap">
    <div class="exam-top">
      <span class="et-left"><button class="ghost ib" id="exitBtn" aria-label="Testdan chiqish" title="Chiqish">${TI.back}</button><span class="count">${esc(S.title)}</span></span>
      <span class="et-mid">${S.mode === 'exam' ? `<span class="timer" id="timer">${fmt(S.left)}</span>` : `<span class="qpos">${S.i + 1} / ${total}</span>`}</span>
      <span class="et-right">${S.mode === 'exam' ? `<span class="qpos">${S.i + 1} / ${total}</span>` : ''}${S.done ? `<button class="ghost ib res" id="resBtn" aria-label="Natijalar" title="Natijalar">${TI.chart}</button>` : `<button class="ghost ib${done === total ? ' ready' : ''}" id="endBtn" aria-label="Yakunlash" title="Yakunlash">${TI.flag}</button>`}</span>
    </div>
    <div class="progress" role="progressbar" aria-valuemin="0" aria-valuemax="${total}" aria-valuenow="${done}"><i style="width:${done / total * 100}%"></i></div>
    <div class="numstrip grid2">${visible.map(({ x, n }) => { const a = S.ans[n]; const c = a === undefined ? '' : (a === x.correct ? 'g' : 'r'); return `<button class="${c} ${n === S.i ? 'cur' : ''}" data-n="${n}" aria-label="${n + 1}-savol">${n + 1}</button>`; }).join('')}</div>
    <article class="qcard ${q.image ? 'has-img' : ''}${S.dir ? (S.dir > 0 ? ' slide-next' : ' slide-prev') : ''}">
      <h2 class="qtitle">${esc(q.question)}</h2>
      ${q.image ? `<div class="qimg" role="button" tabindex="0" title="Kattalashtirish uchun bosing" aria-label="Rasmni kattalashtirish">${renderImage(q.image)}</div>` : ''}
      <div class="qbody">
        <div class="answers">${q.options.map((o, k) => {
          let cls = ''; if (answered) { if (k === q.correct) cls = 'ok'; else if (k === chosen) cls = 'bad'; }
          return `<button class="ans ${cls}" data-k="${k}" ${answered ? 'disabled' : ''}><span class="k">F${k + 1}</span><span>${esc(o)}</span></button>`;
        }).join('')}</div>
        ${answered ? `<div class="verdict-line ${chosen === q.correct ? 'ok' : 'bad'}">${chosen === q.correct ? "✓ To'g'ri javob" : "✕ Noto'g'ri javob"}</div>` : ''}
        ${AI_ON && (S.mode !== 'exam' || answered) ? `<button class="sharh-btn ai" id="aiBtn">🤖 AI tushuntirsin</button>` : ''}
        ${q.explanation && (S.mode !== 'exam' || answered) && S.showExp[S.i] ? `<div class="explain fade">${esc(q.explanation)}</div>` : ''}
      </div>
    </article>
    <div class="nav">
      <span class="nav-l"><button class="ib" id="prevBtn" ${S.i === 0 ? 'disabled' : ''} aria-label="Oldingi savol" title="Oldingi savol">${TI.back}</button><button class="ib" id="nextBtn" ${S.i === total - 1 ? 'disabled' : ''} aria-label="Keyingi savol" title="Keyingi savol">${TI.next}</button></span>
      ${paged ? `<span class="nav-stat"><span class="muted">✓ ${right()} · ✕ ${wrong()} · ${done} / ${total}</span><button class="ghost" id="nextOpen">Javobsiz savolga</button></span>` : ''}
      <span class="nav-r">${q.audio && (S.mode !== 'exam' || answered) ? (() => { const on = voice.getAttribute('src') === q.audio && !voice.paused && !voice.ended; return `<span class="vbar" id="vBar" data-src="${esc(q.audio)}" hidden><span class="vt"></span><span class="vtrack" id="vTrack" role="slider" aria-label="Ovoz o'rni" tabindex="0"><i></i></span></span><button class="ib${on ? ' on' : ''}" id="voiceBtn" aria-label="${on ? "Ovozli tushuntirishni to'xtatish" : 'Ovozli tushuntirish'}" title="Ovozli tushuntirish">${on ? TI.pause : TI.play}</button>`; })() : ''}${q.explanation && (S.mode !== 'exam' || answered) ? `<button class="ib${S.showExp[S.i] ? ' on' : ''}" id="expBtn" aria-pressed="${!!S.showExp[S.i]}" aria-label="Sharh" title="Sharhni ko'rish">${TI.cap}</button>` : ''}</span>
    </div>
    <p class="keyhint">Klaviatura: F1–F4 yoki 1–4 — javob tanlash, ← → — savollar orasida o'tish.</p></div>`;
    watchImage($app.querySelector('.qimg'));
    preloadImage(S.questions[S.i + 1]);
    const strip = $app.querySelector('.numstrip'), curB = strip && strip.querySelector('button.cur');
    if (strip) strip.onwheel = e => { if (Math.abs(e.deltaY) > Math.abs(e.deltaX) && strip.scrollWidth > strip.clientWidth) { e.preventDefault(); strip.scrollLeft += e.deltaY; } };
    if (strip && curB) {
      strip.scrollLeft = stripX;
      const to = curB.offsetLeft - strip.offsetLeft - (strip.clientWidth - curB.offsetWidth) / 2;
      if (Math.abs(strip.scrollLeft - to) > 2) strip.scrollTo({ left: Math.max(0, to), behavior: oldStrip && Math.abs(strip.scrollLeft - to) < 1500 ? 'smooth' : 'auto' });
    }
    $app.querySelectorAll('.ans').forEach(b => b.onclick = () => pick(+b.dataset.k));
    $app.querySelectorAll('.numstrip button[data-n]').forEach(b => b.onclick = () => { const n = +b.dataset.n; if (n === S.i) return; S.dir = n > S.i ? 1 : -1; S.i = n; render(); S.dir = 0; });
    document.getElementById('prevBtn').onclick = () => move(-1);
    const nb = document.getElementById('nextBtn'); if (nb) nb.onclick = () => move(1);
    const vb = document.getElementById('voiceBtn'); if (vb) vb.onclick = () => voiceToggle(q.audio);
    const vt = document.getElementById('vTrack');
    if (vt) { vt.onclick = e => { const d = voice.duration, r = vt.getBoundingClientRect(); if (isFinite(d) && d > 0) voice.currentTime = Math.min(d, Math.max(0, (e.clientX - r.left) / r.width * d)); }; voiceUI(); }
    const ab = document.getElementById('aiBtn'); if (ab) ab.onclick = () => aiExplain(q, chosen);
    const xb = document.getElementById('expBtn'); if (xb) xb.onclick = () => { S.showExp[S.i] = !S.showExp[S.i]; if (S.showExp[S.i]) track('explain'); render(); };
    if (paged) {
      document.getElementById('nextOpen').onclick = () => {
        const n = S.questions.findIndex((q, k) => k > S.i && S.ans[k] === undefined);
        const m = n >= 0 ? n : S.questions.findIndex((q, k) => S.ans[k] === undefined);
        if (m >= 0 && m !== S.i) { S.dir = m > S.i ? 1 : -1; S.i = m; render(); S.dir = 0; }
      };
    }
    const eb = document.getElementById('endBtn'); if (eb) eb.onclick = () => { if (done === total || confirm(S.mode === 'exam' ? 'Imtihonni hozir yakunlaysizmi? Javob berilmagan savollar xato hisoblanadi.' : 'Testni yakunlaysizmi? Javob berilmagan savollar javobsiz hisoblanadi.')) finish(); };
    const rb = document.getElementById('resBtn'); if (rb) rb.onclick = () => { S.sheet = true; mountSheet(); };
    if (S.done && S.sheet) mountSheet();
    document.getElementById('exitBtn').onclick = () => { if (S.mode === 'marathon' || S.done || !done || confirm('Chiqsangiz, natija saqlanmaydi. Chiqasizmi?')) go('/'); };
  }
  function pick(k) {
    const q = S.questions[S.i];
    if (S.done || S.ans[S.i] !== undefined || k >= q.options.length) return;
    S.ans[S.i] = k; progress.incAnswered();
    if (S.mode === 'marathon') { const mm = store.get('marathon', null); if (mm) { mm.ans[q.id] = k; mm.res[q.id] = k === q.correct ? 1 : 0; store.set('marathon', mm); } }
    if (k !== q.correct) progress.addMistake(q.id); else if (S.mode === 'mistakes') progress.removeMistake(q.id);
    render();
    if (S.mode === 'exam' && wrong() > S.maxErrors) { S.done = true; setTimeout(finish, 1300); return; }
    // to'g'ri javobdan keyin avtomatik keyingi savolga o'tish
    if (S.mode !== 'marathon' && Object.keys(S.ans).length === S.questions.length) {
      const hash = S.hash; setTimeout(() => { if (!S.done && curKey() === hash) finish(); }, 1100); return;
    }
    if (k === q.correct && S.i < S.questions.length - 1) {
      const at = S.i, hash = S.hash;
      setTimeout(() => { if (!S.done && S.i === at && curKey() === hash) move(1); }, 900);
    }
  }
  function move(d) {
    const n = S.i + d; if (n < 0 || n >= S.questions.length) return;
    S.i = n; S.dir = d; render(); S.dir = 0; window.scrollTo(0, 0);
  }
  function finish() {
    if (curKey() !== S.hash || S.done && S.result) return;
    clearInterval(timer);
    S.done = true;
    const total = S.questions.length, r = right(), wr = wrong(), un = total - Object.keys(S.ans).length, answeredAll = un === 0;
    const passed = S.mode === 'exam' ? (answeredAll && wr <= S.maxErrors) : (total - r) <= 2;
    if (S.mode === 'exam') progress.saveExam(r, passed);
    else if (S.mode === 'ticket') progress.saveTicket(S.ticket, r, total);
    saveAttempt({ mode: S.mode, ref: S.mode === 'ticket' ? String(S.ticket) : S.mode === 'topic' ? (S.topicId || '') : '', total, correct: r,
      passed, seconds: Math.round((Date.now() - S.started) / 1000) });
    const pct = Math.round(r / total * 100);
    const sub = S.mode === 'exam' && !passed && S.left <= 0 ? 'Vaqt tugadi' : passed ? "O'tdingiz" : "O'ta olmadingiz";
    const doneHref = S.mode === 'ticket' ? '/biletlar' : S.mode === 'exam' ? '/imtihon' : S.mode === 'marathon' ? '/marafon' : S.mode === 'topic' ? '/mavzular' : '/';
    const extra = [
      S.mode === 'ticket' && META && S.ticket < META.tickets ? `<a href="${H}/bilet/${S.ticket + 1}">Keyingi bilet</a>` : '',
      progress.mistakes().length ? `<a href="${H}/xatolar">Xatolar ustida ishlash</a>` : ''
    ].filter(Boolean).join('');
    S.result = `<div class="rs-bg" id="rsBg"><section class="rsheet ${passed ? 'pass' : 'fail'}" role="dialog" aria-modal="true" aria-labelledby="rsTitle">
      <button class="rs-handle" id="rsClose" aria-label="Natijalarni yopish"></button>
      <h2 id="rsTitle">Natijalar</h2>
      <div class="rs-ring" style="--p:${pct}"><div><b>${pct}%</b><small>${sub}</small></div></div>
      <div class="rs-stats">
        <div class="st ok"><i aria-hidden="true">✓</i><b>${r}</b><span>To'g'ri</span></div>
        <div class="st bad"><i aria-hidden="true">✕</i><b>${wr}</b><span>Noto'g'ri</span></div>
        <div class="st none"><i aria-hidden="true">—</i><b>${un}</b><span>Javobsiz</span></div>
      </div>
      ${total <= 60 ? `<h3>Savollar</h3><div class="rs-grid">${S.questions.map((x, n) => { const a = S.ans[n]; return `<button class="${a === undefined ? '' : a === x.correct ? 'g' : 'r'}" data-n="${n}" aria-label="${n + 1}-savol">${n + 1}</button>`; }).join('')}</div>` : ''}
      <div class="rs-act"><button class="btn secondary" id="rsAgain">${TI.again}<span>Qayta</span></button><a class="btn" href="${H}${doneHref}">Yakunlash</a></div>
      ${extra ? `<div class="rs-more">${extra}</div>` : ''}
    </section></div>`;
    S.sheet = true;
    render();
  }
  function mountSheet() {
    const old = document.getElementById('rsBg'); if (old) old.remove();
    const tw = $app.querySelector('.testwrap'); if (!tw || !S.result) return;
    tw.insertAdjacentHTML('beforeend', S.result);
    const bg = document.getElementById('rsBg');
    const close = () => { S.sheet = false; bg.classList.add('out'); setTimeout(() => bg.remove(), 200); };
    bg.onclick = e => { if (e.target === bg) close(); };
    document.getElementById('rsClose').onclick = close;
    bg.querySelectorAll('.rs-grid button').forEach(b => b.onclick = () => { S.sheet = false; const n = +b.dataset.n; S.dir = n > S.i ? 1 : n < S.i ? -1 : 0; S.i = n; render(); S.dir = 0; });
    document.getElementById('rsAgain').onclick = () => S.mode === 'marathon' ? go('/marafon') : router();
    if (!bg.dataset.kb) { bg.dataset.kb = 1; bg.addEventListener('keydown', e => { if (e.key === 'Escape') close(); }); }
    const f = bg.querySelector('.rs-act .btn:last-child'); if (f) f.focus({ preventScroll: true });
  }
  render();
}
window.addEventListener('resize', () => { const car = document.getElementById('car'); if (car) { const road = car.parentElement; const now = +road.getAttribute('aria-valuenow'), max = +road.getAttribute('aria-valuemax'); car.style.left = (6 + (now / max) * (road.clientWidth - 80)) + 'px'; } });

/* ================= Marafon ================= */
function newMarathon(mix) {
  store.set('marathon', { mix: !!mix, ids: [], ans: {}, res: {}, started: Date.now() });
  go('/marafon-yechish');
}
async function marathonIntro() {
  const m = await meta(), mm = store.get('marathon', null);
  const answered = mm ? Object.keys(mm.ans).length : 0;
  const right = mm ? Object.values(mm.res).filter(Boolean).length : 0;
  $app.innerHTML = `<div class="page-head"><h1>Barcha testlar</h1><p>Bazadagi barcha ${m.total} ta savolni bitta sessiyada, ketma-ket yeching. Har bir javob avtomatik saqlanadi: sahifani yopib, keyinroq xuddi shu joydan davom ettirishingiz mumkin. Yangi savollar qo'shilsa, ular ro'yxat oxiriga qo'shiladi.</p></div>
  ${mm ? `<div class="stats" style="margin-top:0;margin-bottom:24px">
      <div><b>${answered}/${m.total}</b><span>javob berilgan</span></div>
      <div><b>${right}</b><span>to'g'ri</span></div>
      <div><b>${answered - right}</b><span>xato</span></div>
      <div><b>${answered ? Math.round(right / answered * 100) + '%' : '—'}</b><span>aniqlik</span></div></div>
    <div class="cta" style="display:flex;gap:10px;flex-wrap:wrap"><a class="btn" href="${H}/marafon-yechish">${answered ? 'Davom ettirish' : 'Boshlash'}</a>
      <button class="btn secondary" id="restartSeq">Boshidan boshlash</button><button class="btn secondary" id="restartMix">Aralash tartibda boshlash</button></div>`
  : `<div class="cta" style="display:flex;gap:10px;flex-wrap:wrap"><button class="btn" id="restartSeq">Tartib bo'yicha boshlash</button><button class="btn secondary" id="restartMix">Aralash tartibda boshlash</button></div>`}`;
  const ok = () => !answered || confirm("Joriy natijalar o'chiriladi. Davom etasizmi?");
  document.getElementById('restartSeq').onclick = () => ok() && newMarathon(false);
  document.getElementById('restartMix').onclick = () => ok() && newMarathon(true);
}
// barcha savollar bir marta yuklanadi (10 daqiqa xotirada turadi)
let ALLQ = null, ALLQ_T = 0, ALLQ_P = null;
const allQs = async () => {
  if (ALLQ && Date.now() - ALLQ_T < 600000) return ALLQ;
  return ALLQ_P || (ALLQ_P = api('/all').then(d => { ALLQ = d; ALLQ_T = Date.now(); return d; }).finally(() => { ALLQ_P = null; }));
};
async function marathon() {
  let mm = store.get('marathon', null);
  if (!mm) { mm = { mix: false, ids: [], ans: {}, res: {}, started: Date.now() }; }
  const d = await allQs();
  const byId = new Map(d.questions.map(q => [q.id, q]));
  let ids = mm.ids.filter(id => byId.has(id));
  const known = new Set(ids);
  const fresh = d.questions.map(q => q.id).filter(id => !known.has(id));
  ids = ids.concat(mm.mix ? shuffle(fresh) : fresh);
  mm.ids = ids;
  for (const k of Object.keys(mm.ans)) if (!byId.has(+k)) { delete mm.ans[k]; delete mm.res[k]; }
  store.set('marathon', mm);
  if (!ids.length) { $app.innerHTML = `<div class="page-head"><h1>Barcha testlar</h1></div><div class="empty">Bazada hali savollar yo'q.</div>`; return; }
  runTest({ title: 'Barcha testlar', questions: ids.map(id => byId.get(id)), mode: 'marathon', saved: mm.ans });
}

/* ================= Viktorina ================= */
const QUIZ_N = 10, QUIZ_SEC = 15;
function quizIntro() {
  const best = store.get('quizBest', 0);
  $app.innerHTML = `<div class="page-head"><h1>Viktorina</h1><p>${QUIZ_N} ta savol, har biriga ${QUIZ_SEC} soniya. To'g'ri javob uchun 10 ball va qolgan har bir soniya uchun yana 1 ball beriladi.</p></div>
  <a class="btn" href="${H}/viktorina-boshlash">Boshlash</a>
  <div class="stats"><div><b>${best}</b><span>eng yuqori ball</span></div><div><b>${QUIZ_N * (10 + QUIZ_SEC)}</b><span>mumkin bo'lgan maksimum</span></div></div>`;
}
async function quiz() {
  const d = await api('/quiz?count=' + QUIZ_N);
  const Q = d.questions; let i = 0, score = 0, rightN = 0, t0 = 0, raf = 0, locked = false, nextT = null;
  cleanup = () => { cancelAnimationFrame(raf); clearTimeout(nextT); };
  function show() {
    const q = Q[i]; locked = false;
    $app.innerHTML = `<div class="testwrap"><div class="quiz-top"><span>${i + 1} / ${Q.length}</span><span class="quiz-score">${score}</span></div>
      <div class="fuse" id="fuse"><i></i></div>
      <article class="qcard ${q.image ? 'has-img' : ''}">${q.image ? `<div class="qimg" role="button" tabindex="0" title="Kattalashtirish uchun bosing" aria-label="Rasmni kattalashtirish">${renderImage(q.image)}</div>` : ''}<div class="qbody"><h2>${esc(q.question)}</h2>
      <div class="answers">${q.options.map((o, k) => `<button class="ans" data-k="${k}"><span class="k">F${k + 1}</span><span>${esc(o)}</span></button>`).join('')}</div>
      <div id="qfb"></div></div></article></div>`;
    $app.querySelectorAll('.ans').forEach(b => b.onclick = () => answer(+b.dataset.k));
    t0 = performance.now(); tick();
  }
  function tick() {
    const left = QUIZ_SEC - (performance.now() - t0) / 1000;
    const f = document.getElementById('fuse'); if (!f) return;
    f.firstElementChild.style.width = Math.max(0, left / QUIZ_SEC * 100) + '%';
    f.classList.toggle('low', left < 5);
    if (left <= 0) return answer(-1);
    raf = requestAnimationFrame(tick);
  }
  function answer(k) {
    if (locked) return; locked = true; cancelAnimationFrame(raf);
    const q = Q[i], left = Math.max(0, Math.ceil(QUIZ_SEC - (performance.now() - t0) / 1000));
    progress.incAnswered();
    if (k === q.correct) { score += 10 + left; rightN++; } else progress.addMistake(q.id);
    $app.querySelectorAll('.ans').forEach(b => { const kk = +b.dataset.k; b.disabled = true; if (kk === q.correct) b.classList.add('ok'); else if (kk === k) b.classList.add('bad'); });
    document.getElementById('qfb').innerHTML = `<div class="explain"><b>${k === q.correct ? `+${10 + left} ball` : k === -1 ? 'Vaqt tugadi' : "Noto'g'ri"}</b>${esc(q.explanation || '')}</div>`;
    document.querySelector('.quiz-score').textContent = score;
    nextT = setTimeout(() => { i++; i < Q.length ? show() : end(); }, k === q.correct ? 1300 : 2600);
  }
  function end() {
    const best = store.get('quizBest', 0), record = score > best;
    saveAttempt({ mode: 'quiz', ref: String(score), total: Q.length, correct: rightN, passed: rightN >= Q.length - 2, seconds: 0 });
    if (record) store.set('quizBest', score);
    $app.innerHTML = `<section class="result fade"><div class="panel result-card"><div class="big display">${score}</div>
      <div class="verdict display">${record ? 'Yangi rekord' : `${rightN} ta to'g'ri javob`}</div>
      <p class="muted">Eng yuqori ball: ${Math.max(best, score)}</p>
      <div class="actions"><a class="btn" href="${H}/viktorina-boshlash">Yana o'ynash</a><a class="btn secondary" href="${H}/">Bosh sahifa</a></div></div></section>`;
  }
  show();
}

/* ================= Instruktorlar ================= */
const phoneFmt = p => '+998 ' + String(p).replace(/(\d{2})(\d{3})(\d{2})(\d{2})/, '$1 $2 $3 $4');
const initials = n => n.split(/\s+/).map(w => w[0] || '').join('').slice(0, 2).toUpperCase();
async function instructors() {
  const all = await api('/instructors');
  let g = '';
  const draw = () => {
    const list = all.filter(i => !g || i.gender === g);
    $app.innerHTML = `<div class="page-head"><h1>Instruktorlar</h1><p>Haydashni o'rgatuvchi instruktorni tanlang va to'g'ridan-to'g'ri bog'laning: telefon yoki Telegram orqali.</p></div>
    <div class="chips">
      ${[['', 'Barchasi'], ['erkak', 'Erkak instruktor'], ['ayol', 'Ayol instruktor']].map(([k, n]) => `<button class="chip ${g === k ? 'on' : ''}" data-g="${k}">${n}</button>`).join('')}
    </div>
    ${list.length ? `<div class="instr-grid">${list.map(i => `<article class="instr panel">
      <div class="instr-photo">${i.photo ? `<img src="${esc(i.photo)}" alt="${esc(i.name)}" loading="lazy">` : `<span>${esc(initials(i.name))}</span>`}</div>
      <span class="instr-tag ${i.gender}">${i.gender === 'ayol' ? 'Ayol instruktor' : 'Erkak instruktor'}</span>
      <h3>${esc(i.name)}</h3>
      ${i.city ? `<p class="muted instr-city">${esc(i.city)}</p>` : ''}
      <dl class="instr-info">
        <div><dt>Tajribasi</dt><dd>${i.experience} yil</dd></div>
        <div><dt>Mashinasi</dt><dd>${esc(i.car || '—')}</dd></div>
        <div><dt>Bo'sh vaqtlari</dt><dd>${esc(i.schedule || 'kelishiladi')}</dd></div>
        <div><dt>Narxi</dt><dd><b>${somFmt(i.price)}</b> / 1 dars</dd></div>
      </dl>
      <div class="instr-actions">
        <a class="btn" href="tel:+998${esc(i.phone)}">${phoneFmt(i.phone)}</a>
        ${i.telegram ? `<a class="btn secondary" href="https://t.me/${esc(i.telegram)}" target="_blank" rel="noopener">Telegram</a>` : ''}
      </div>
    </article>`).join('')}</div>` : `<div class="empty">Bu filtr bo'yicha instruktor topilmadi. Boshqa filtrni tanlang.</div>`}`;
    $app.querySelectorAll('[data-g]').forEach(b => b.onclick = () => { g = b.dataset.g; draw(); });
  };
  draw();
}

/* ================= Tariflar ================= */
const PAY = { payme: 'Payme', click: 'Click', uzum: 'Uzum Bank' };
async function tarif() {
  ME = null;
  const [p, u] = await Promise.all([api('/plans'), me()]);
  let sel = 'month';
  const draw = () => {
    $app.innerHTML = `<div class="page-head"><h1>Tariflar</h1><p>Bepul tarif doimo ishlaydi. Premium barcha biletlar, barcha testlar, viktorina va xatolar ustida ishlashni ochadi.</p></div>
    ${u.open ? `<div class="panel premium-on">✓ Vaqtincha barcha bo'limlar bepul ochiq</div>` : u.premium ? `<div class="panel premium-on">✓ Premium faol: ${new Date(u.premium_until).toLocaleDateString('ru-RU')} gacha</div>` : ''}
    <div class="plans">
      <div class="panel plan free"><h3>Bepul</h3><div class="price">0 so'm</div>
        <ul><li>1–${p.free.tickets}-biletlar</li><li>Kuniga ${p.free.examsPerDay} ta imtihon</li><li>Mavzular bo'yicha mashq</li><li>Qo'llanma va belgilar</li></ul>
        <span class="muted">${u.premium ? '' : 'Joriy tarif'}</span></div>
      ${Object.entries(p.plans).map(([k, v]) => `<button class="panel plan ${sel === k ? 'sel' : ''}" data-plan="${k}">${k === 'month' ? '<span class="best">Ommabop</span>' : ''}<h3>${v.title}</h3><div class="price">${somFmt(v.price)}</div>
        <ul><li>Barcha ${META ? META.tickets : ''} biletlar</li><li>Cheksiz imtihon</li><li>Barcha testlar va viktorina</li><li>Xatolar ustida ishlash</li></ul></button>`).join('')}
    </div>
    <h2 class="h2">To'lov usulini tanlang</h2>
    <div class="paybtns">${Object.entries(PAY).map(([k, n]) => `<button class="paybtn" data-pay="${k}" ${p.providers[k] ? '' : 'disabled'}><img src="/assets/pay/${k}.svg" alt="${n}" onerror="this.replaceWith(Object.assign(document.createElement('span'),{className:'payname',textContent:'${n}'}))">${p.providers[k] ? '' : '<small>tez orada</small>'}</button>`).join('')}</div>
    <p class="muted" style="font-size:13px;margin-top:16px">To'lovdan so'ng premium shu qurilmada avtomatik yoqiladi. Qurilma ID: <code>${DEVICE}</code> — muammo bo'lsa, shu raqamni qo'llab-quvvatlash xizmatiga yuboring.</p>`;
    $app.querySelectorAll('[data-plan]').forEach(b => b.onclick = () => { sel = b.dataset.plan; draw(); });
    $app.querySelectorAll('[data-pay]').forEach(b => b.onclick = async () => {
      if (p.demo) { alert("Bu namunaviy sahifa. To'lov o'z serveringizdagi saytda ishlaydi."); return; }
      b.disabled = true;
      try { const o = await api('/orders', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ plan: sel, provider: b.dataset.pay, device: DEVICE }) }); location.href = o.url; }
      catch (e) { alert(e.message); b.disabled = false; }
    });
  };
  draw();
}

/* ================= Qo'llanma ================= */
async function guide() {
  const list = await api('/guide');
  $app.innerHTML = `<div class="page-head"><h1>Qo'llanma</h1><p>Qoidalarni boblar bo'yicha o'qing. Har bir bob oxirida shu mavzu bo'yicha mashq qilishingiz mumkin.</p></div>
  <div class="chapters">${list.map((c, i) => `<a class="chapter" href="${H}/bob/${c.id}"><span class="n">${i + 1}</span><span><b>${esc(c.title)}</b><small>${esc(c.summary)}</small></span></a>`).join('')}</div>`;
}
async function chapter(id) {
  const [list, c] = await Promise.all([api('/guide'), api('/guide/' + encodeURIComponent(id))]);
  const idx = list.findIndex(x => x.id === id), next = list[idx + 1];
  $app.innerHTML = `<div class="page-head"><p class="muted" style="margin:0 0 8px"><a href="${H}/qollanma">Qo'llanma</a> / ${idx + 1}-bob</p><h1>${esc(c.title)}</h1></div>
  <article class="guide">${c.sections.map(s => `<h2>${esc(s.h)}</h2>${(s.p || []).map(p => `<p>${esc(p)}</p>`).join('')}${s.list ? `<ul>${s.list.map(l => `<li>${esc(l)}</li>`).join('')}</ul>` : ''}`).join('')}
    <div class="guide-foot">${c.topic ? `<a class="btn" href="${H}/mavzu/${c.topic}">Shu mavzu bo'yicha mashq</a>` : ''}${next ? `<a class="btn secondary" href="${H}/bob/${next.id}">Keyingi bob: ${esc(next.title)}</a>` : ''}</div>
  </article>`;
}

/* ================= Belgilar katalogi ================= */
function signs(filter) {
  const groups = [...new Set(Object.values(SIGNS).map(s => s.g))];
  const draw = g => {
    $app.querySelector('.signs').innerHTML = Object.entries(SIGNS).filter(([, s]) => !g || s.g === g)
      .map(([, s]) => `<div class="sign-card">${s.svg}<b>${esc(s.n)}</b><small>${esc(s.g)}</small></div>`).join('');
    $app.querySelectorAll('.chip').forEach(c => c.classList.toggle('on', (c.dataset.g || '') === (g || '')));
  };
  $app.innerHTML = `<div class="page-head"><h1>Yo'l belgilari</h1><p>Belgilarni shakli va rangidan tanib olishni o'rganing. Batafsil tushuntirish qo'llanmaning \"Yo'l belgilari\" bobida.</p></div>
  <div class="chips"><button class="chip" data-g="">Barchasi</button>${groups.map(g => `<button class="chip" data-g="${esc(g)}">${esc(g)}</button>`).join('')}</div>
  <div class="signs"></div>`;
  $app.querySelectorAll('.chip').forEach(c => c.onclick = () => draw(c.dataset.g));
  draw(filter || '');
}


/* ================= AI yordamchi ================= */
// Hozircha o'chirilgan: AI tugmasi, oynasi va savoldagi "AI tushuntirsin" ko'rinmaydi. Yoqish uchun true qiling.
const AI_ON = false;
const AIC = { open: false, busy: false, msgs: [] };
let sampleNS;
async function aiAsk(messages) {
  if (!USE_PATH) { // Claude ichidagi namunaviy sahifa
    if (sampleNS === undefined) sampleNS = window.claude ? await window.claude.use('sample') : null;
    if (!sampleNS) throw new Error("AI bu ko'rinishda mavjud emas");
    const sys = "Sen Oson Hayda saytining yordamchisisan: O'zbekiston Yo'l harakati qoidalari, belgilar, chorrahalar va haydovchilik imtihoni bo'yicha foydalanuvchi tilida (odatda o'zbek, lotin) qisqa va tushunarli javob ber (2–6 gap). Raqamga ishonching komil bo'lmasa, rasmiy YHQ matnini tekshirishni tavsiya qil. Mavzudan tashqari savollarga javob berma.";
    const conv = messages.map((m, i) => ({ role: m.role, content: i === 0 ? sys + "\n\n" + m.content : m.content }));
    const r = await sampleNS(conv, { modelTier: 'quick', cache: false });
    return r.text;
  }
  const r = await api('/ai', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ messages }) });
  return r.text;
}
const mdLite = t => esc(t).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').split(/\n{2,}/).map(p => /^[-•*] /m.test(p) ? '<ul>' + p.split('\n').filter(Boolean).map(l => `<li>${l.replace(/^[-•*]\s*/, '')}</li>`).join('') + '</ul>' : `<p>${p.replace(/\n/g, '<br>')}</p>`).join('');
function aiMount() {
  if (document.getElementById('aiFab')) return;
  document.body.insertAdjacentHTML('beforeend', `
  <button id="aiFab" class="ai-fab" aria-label="AI yordamchi"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12z"/><path d="M8.5 11.5h.01M12 11.5h.01M15.5 11.5h.01"/></svg><span>AI yordamchi</span></button>
  <section id="aiPanel" class="ai-panel hidden" role="dialog" aria-label="AI yordamchi">
    <header><b>AI yordamchi</b><small>YHQ bo'yicha savol bering</small><button id="aiClose" aria-label="Yopish">✕</button></header>
    <div id="aiLog" class="ai-log"></div>
    <form id="aiForm" class="ai-form"><textarea id="aiInput" rows="1" placeholder="Masalan: tramvay qachon ustun bo'ladi?" maxlength="1500"></textarea><button class="btn" id="aiSend">Yuborish</button></form>
    <p class="ai-note">Javoblarni sun'iy intellekt yozadi va xato bo'lishi mumkin. Muhim qoidalarni rasmiy YHQ bilan tekshiring.</p>
  </section>`);
  document.getElementById('aiFab').onclick = () => aiToggle(true);
  document.getElementById('aiClose').onclick = () => aiToggle(false);
  document.getElementById('aiForm').onsubmit = e => { e.preventDefault(); const v = document.getElementById('aiInput').value.trim(); if (v) aiSend(v); };
  document.getElementById('aiInput').addEventListener('keydown', e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); document.getElementById('aiForm').requestSubmit(); } });
  aiRender();
}
function aiToggle(v) { AIC.open = v; document.getElementById('aiPanel').classList.toggle('hidden', !v); document.getElementById('aiFab').classList.toggle('hidden', v); if (v) setTimeout(() => document.getElementById('aiInput').focus(), 50); }
function aiRender() {
  const log = document.getElementById('aiLog'); if (!log) return;
  const tips = ["O'ng tomon qoidasi nima?", "Tramvay qachon ustun bo'ladi?", "Qayerda quvib o'tish taqiqlanadi?"];
  log.innerHTML = (AIC.msgs.length ? AIC.msgs.map(m => `<div class="ai-msg ${m.role}">${m.role === 'user' ? esc(m.show || m.content).replace(/\n/g, '<br>') : mdLite(m.content)}</div>`).join('')
    : `<div class="ai-msg assistant"><p>Salom! Men yo'l harakati qoidalari bo'yicha yordamchiman. Savolingizni yozing yoki quyidagilardan birini tanlang.</p></div><div class="ai-tips">${tips.map(t => `<button data-tip="${esc(t)}">${esc(t)}</button>`).join('')}</div>`)
    + (AIC.busy ? '<div class="ai-msg assistant typing"><span></span><span></span><span></span></div>' : '');
  log.querySelectorAll('[data-tip]').forEach(b => b.onclick = () => aiSend(b.dataset.tip));
  log.scrollTop = log.scrollHeight;
  const send = document.getElementById('aiSend'); if (send) send.disabled = AIC.busy;
}
async function aiSend(text, show) {
  if (AIC.busy) return;
  AIC.msgs.push({ role: 'user', content: text, show }); AIC.busy = true;
  const inp = document.getElementById('aiInput'); if (inp) inp.value = '';
  aiRender();
  try { const ans = await aiAsk(AIC.msgs.slice(-12).map(({ role, content }) => ({ role, content }))); AIC.msgs.push({ role: 'assistant', content: ans || '...' }); }
  catch (e) { AIC.msgs.push({ role: 'assistant', content: e.paywall ? e.message + ". Premium tarifda kuniga 100 ta savol berish mumkin." : (e.message || 'Xatolik yuz berdi') }); }
  AIC.busy = false; aiRender();
}
function aiExplain(q, chosen) {
  aiMount(); aiToggle(true);
  const text = `Ushbu test savolini tushuntirib bering.\nSavol: ${q.question}\nVariantlar:\n${q.options.map((o, k) => `F${k + 1}. ${o}`).join('\n')}\nTo'g'ri javob: F${q.correct + 1}. ${q.options[q.correct]}${chosen !== undefined && chosen !== q.correct ? `\nMen F${chosen + 1} ni tanladim — nima uchun bu noto'g'ri?` : ''}${q.image && q.image.startsWith('scene:') ? '\n(Savolda chorraha rasmi bor; vaziyat matnda tasvirlangan.)' : ''}`;
  aiSend(text, `«${q.question.slice(0, 90)}${q.question.length > 90 ? '…' : ''}» savolini tushuntirib bering`);
}
if (AI_ON) aiMount();

// Telegram ichida: avval kirish va progressni olish (4 soniyadan ko'p kutilmaydi), keyin sahifa chiziladi
Promise.race([bootUser(), new Promise(r => setTimeout(r, 4000))])
  .then(() => { ME = null; me(); return router(); })
  .finally(() => document.documentElement.classList.remove('booting'));

/* ---- Savol rasmini bosganda butun ekranga kattalashtirish ---- */
(function () {
  const dlg = document.createElement('dialog');
  dlg.className = 'zoom';
  dlg.setAttribute('aria-label', 'Rasm kattalashtirilgan');
  dlg.innerHTML = '<div class="zoom-box"></div><button type="button" class="zoom-x" aria-label="Yopish">✕</button>';
  document.body.appendChild(dlg);
  const box = dlg.querySelector('.zoom-box');
  const close = () => { dlg.close(); box.innerHTML = ''; };
  dlg.addEventListener('click', close);           // rasm, fon yoki ✕ bosilsa yopiladi
  dlg.addEventListener('cancel', e => { e.preventDefault(); close(); });
  document.addEventListener('click', e => {
    const q = e.target.closest('.testwrap .qimg');
    if (!q || q.classList.contains('loading') || q.classList.contains('failed')) return;
    const src = q.querySelector('svg, img'); if (!src) return;
    box.innerHTML = ''; box.appendChild(src.cloneNode(true));
    dlg.showModal();
  });
  document.addEventListener('keydown', e => {
    const q = e.target.closest && e.target.closest('.testwrap .qimg');
    if (q && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); q.click(); }
  });
})();
