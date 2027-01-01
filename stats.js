'use strict';
// Saytga kirganlar statistikasi: har bir qurilmaning kunlik tashrifi, nima qilgani va qaysi qurilmadan kirgani.
// IP manzil saqlanmaydi. Kun Toshkent vaqti (UTC+5) bo'yicha hisoblanadi.
module.exports = function stats(app, { db, auth, userId }) {
  db.exec(`
  CREATE TABLE IF NOT EXISTS visit_days (
    day TEXT NOT NULL, device TEXT NOT NULL, user_id INTEGER,
    dtype TEXT DEFAULT '', os TEXT DEFAULT '', browser TEXT DEFAULT '', src TEXT DEFAULT 'web', screen TEXT DEFAULT '',
    first_at INTEGER NOT NULL, last_at INTEGER NOT NULL, views INTEGER DEFAULT 0, tests INTEGER DEFAULT 0,
    PRIMARY KEY (day, device)
  );
  CREATE INDEX IF NOT EXISTS idx_vd_day ON visit_days(day);
  CREATE TABLE IF NOT EXISTS visitors (device TEXT PRIMARY KEY, first_day TEXT NOT NULL, first_at INTEGER NOT NULL);
  CREATE INDEX IF NOT EXISTS idx_visitors_day ON visitors(first_day);
  CREATE TABLE IF NOT EXISTS events (
    id INTEGER PRIMARY KEY AUTOINCREMENT, ts INTEGER NOT NULL, day TEXT NOT NULL, device TEXT NOT NULL, user_id INTEGER,
    kind TEXT NOT NULL, path TEXT DEFAULT '', detail TEXT DEFAULT ''
  );
  CREATE INDEX IF NOT EXISTS idx_ev_day ON events(day, kind);
  CREATE INDEX IF NOT EXISTS idx_ev_dev ON events(device, ts);
  `);

  const TZ = 5 * 3600000;
  const dayOf = ts => new Date(ts + TZ).toISOString().slice(0, 10);
  const KEEP_EVENTS_DAYS = parseInt(process.env.STATS_EVENTS_DAYS, 10) || 400;
  const KINDS = new Set(['view', 'start', 'finish', 'voice', 'explain', 'exit']);
  const BOT_RE = /bot|crawl|spider|slurp|facebookexternalhit|preview|headless|lighthouse|pingdom|monitor|curl|wget|python|axios|node-fetch|go-http/i;

  function parseUA(ua, touch, w) {
    let os = 'Boshqa', browser = 'Boshqa', dtype = 'Kompyuter', m;
    if ((m = /iPhone OS (\d+)/.exec(ua)) || /iPhone/.test(ua)) { os = 'iOS' + (m ? ' ' + m[1] : ''); dtype = 'Telefon'; }
    else if ((m = /iPad.*OS (\d+)/.exec(ua)) || /iPad/.test(ua)) { os = 'iPadOS' + (m ? ' ' + m[1] : ''); dtype = 'Planshet'; }
    else if ((m = /Android (\d+)/.exec(ua)) || /Android/.test(ua)) { os = 'Android' + (m ? ' ' + m[1] : ''); dtype = /Mobile/.test(ua) ? 'Telefon' : 'Planshet'; }
    else if (/Windows NT/.test(ua)) os = 'Windows';
    else if (/CrOS/.test(ua)) os = 'ChromeOS';
    else if (/Mac OS X/.test(ua)) { if (touch > 1) { os = 'iPadOS'; dtype = 'Planshet'; } else os = 'macOS'; }
    else if (/Linux/.test(ua)) os = 'Linux';
    if (dtype === 'Kompyuter' && touch > 1 && w && w < 1100 && !/Windows NT|CrOS/.test(ua)) dtype = w < 700 ? 'Telefon' : 'Planshet';
    if (/Telegram/i.test(ua)) browser = 'Telegram';
    else if (/YaBrowser/.test(ua)) browser = 'Yandex';
    else if (/SamsungBrowser/.test(ua)) browser = 'Samsung';
    else if (/OPR\/|Opera/.test(ua)) browser = 'Opera';
    else if (/Edg\//.test(ua)) browser = 'Edge';
    else if (/Firefox|FxiOS/.test(ua)) browser = 'Firefox';
    else if (/Chrome|CriOS/.test(ua)) browser = 'Chrome';
    else if (/Safari/.test(ua)) browser = 'Safari';
    // Android/iOS telefon modeli (masalan "SM-A525F", "Redmi Note 8") — bo'lsa qo'shamiz
    let model = '';
    if ((m = /Android [\d.]+; (?:[a-z]{2}[-_][a-z]{2}; )?([^;)]+?)(?: Build|\))/i.exec(ua)) && !/^K$|wv/.test(m[1].trim())) model = m[1].trim().slice(0, 40);
    return { os, browser, dtype, model };
  }

  const upVisit = db.prepare(`INSERT INTO visit_days (day, device, user_id, dtype, os, browser, src, screen, first_at, last_at, views, tests)
    VALUES (@day, @device, @uid, @dtype, @os, @browser, @src, @screen, @ts, @ts, @views, @tests)
    ON CONFLICT(day, device) DO UPDATE SET last_at=MAX(last_at, excluded.last_at), views=views+excluded.views, tests=tests+excluded.tests,
      user_id=COALESCE(excluded.user_id, user_id), dtype=excluded.dtype, os=excluded.os, browser=excluded.browser, src=excluded.src, screen=excluded.screen`);
  const addVisitor = db.prepare('INSERT OR IGNORE INTO visitors (device, first_day, first_at) VALUES (?, ?, ?)');
  const addEvent = db.prepare('INSERT INTO events (ts, day, device, user_id, kind, path, detail) VALUES (?,?,?,?,?,?,?)');

  // Bir qurilmadan kuniga ko'pi bilan 2000 ta hodisa (suiiste'mollikdan himoya)
  const quota = new Map(); let quotaDay = dayOf(Date.now());
  const cut = (s, n) => String(s ?? '').slice(0, n);

  app.post('/api/track', (req, res) => {
    res.status(204).end();
    try {
      const ua = String(req.get('User-Agent') || '');
      if (!ua || BOT_RE.test(ua)) return;
      const b = req.body || {};
      const device = String(b.device || req.get('X-Device-Id') || '').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64);
      if (device.length < 8) return;
      const list = Array.isArray(b.events) ? b.events.slice(0, 50) : [];
      if (!list.length) return;
      const now = Date.now(), day = dayOf(now);
      if (day !== quotaDay) { quota.clear(); quotaDay = day; }
      const used = quota.get(device) || 0;
      if (used > 2000) return;
      quota.set(device, used + list.length);
      const uid = (userId && userId(req)) || null;
      const info = parseUA(ua, +b.touch || 0, +b.w || 0);
      const screen = /^\d{2,5}x\d{2,5}$/.test(b.screen || '') ? b.screen : '';
      const os = info.model ? `${info.os} · ${info.model}` : info.os;
      let views = 0, tests = 0;
      db.transaction(() => {
        for (const e of list) {
          if (!e || !KINDS.has(e.kind)) continue;
          const ts = Math.min(now, Math.max(now - 3600000, +e.ts || now));
          if (e.kind === 'view') views++;
          if (e.kind === 'finish') tests++;
          addEvent.run(ts, dayOf(ts), device, uid, e.kind, cut(e.path, 120), e.detail ? cut(typeof e.detail === 'string' ? e.detail : JSON.stringify(e.detail), 300) : '');
        }
        upVisit.run({ day, device, uid, dtype: info.dtype, os, browser: b.src === 'tg' ? 'Telegram' : info.browser, src: b.src === 'tg' ? 'tg' : 'web', screen, ts: now, views, tests });
        addVisitor.run(device, day, now);
      })();
    } catch (err) { console.error('track:', err.message); }
  });

  // Eski hodisalarni tozalash (kunlik yig'indilar — visit_days — abadiy qoladi)
  const prune = () => { try { db.prepare('DELETE FROM events WHERE ts < ?').run(Date.now() - KEEP_EVENTS_DAYS * 86400000); } catch (e) {} };
  setTimeout(prune, 60000).unref(); setInterval(prune, 86400000).unref();

  /* ---------- Admin ---------- */
  const isDay = s => /^\d{4}-\d{2}-\d{2}$/.test(s), isMonth = s => /^\d{4}-\d{2}$/.test(s), isYear = s => /^\d{4}$/.test(s);
  const pad = n => String(n).padStart(2, '0');
  function range(period, date) {
    const today = dayOf(Date.now());
    if (period === 'year') { const y = isYear(date) ? date : today.slice(0, 4); return { from: `${y}-01-01`, to: `${y}-12-31`, label: y, group: 'month', y }; }
    if (period === 'month') { const m = isMonth(date) ? date : today.slice(0, 7); const [y, mo] = m.split('-').map(Number); const last = new Date(Date.UTC(y, mo, 0)).getUTCDate(); return { from: `${m}-01`, to: `${m}-${pad(last)}`, label: m, group: 'day' }; }
    const d = isDay(date) ? date : today; return { from: d, to: d, label: d, group: 'hour' };
  }

  app.get('/api/admin/stats', auth, (req, res) => {
    const r = range(req.query.period, String(req.query.date || ''));
    const A = { from: r.from, to: r.to };
    const sum = db.prepare(`SELECT COUNT(DISTINCT device) visitors, COALESCE(SUM(views),0) views, COALESCE(SUM(tests),0) tests,
        COUNT(DISTINCT user_id) tg_users, COUNT(*) visit_days FROM visit_days WHERE day BETWEEN @from AND @to`).get(A);
    sum.new_visitors = db.prepare('SELECT COUNT(*) c FROM visitors WHERE first_day BETWEEN @from AND @to').get(A).c;
    const fin = db.prepare(`SELECT COUNT(*) n, SUM(CASE WHEN json_extract(detail,'$.passed') THEN 1 ELSE 0 END) passed,
        AVG(CAST(json_extract(detail,'$.correct') AS REAL) / NULLIF(json_extract(detail,'$.total'),0)) avg FROM events
        WHERE day BETWEEN @from AND @to AND kind='finish' AND json_valid(detail)`).get(A);
    sum.finished = fin.n || 0; sum.passed = fin.passed || 0; sum.avg_pct = fin.avg == null ? null : Math.round(fin.avg * 100);
    sum.started = db.prepare("SELECT COUNT(*) c FROM events WHERE day BETWEEN @from AND @to AND kind='start'").get(A).c;

    let series;
    if (r.group === 'hour') {
      const rows = db.prepare(`SELECT CAST(strftime('%H', (ts + ${TZ}) / 1000, 'unixepoch') AS INTEGER) h, COUNT(DISTINCT device) v, SUM(kind='view') pv, SUM(kind='finish') t
        FROM events WHERE day = @from GROUP BY h`).all(A);
      const by = new Map(rows.map(x => [x.h, x]));
      series = Array.from({ length: 24 }, (_, h) => ({ key: pad(h) + ':00', visitors: by.get(h)?.v || 0, views: by.get(h)?.pv || 0, tests: by.get(h)?.t || 0 }));
    } else if (r.group === 'day') {
      const rows = db.prepare('SELECT day k, COUNT(DISTINCT device) v, SUM(views) pv, SUM(tests) t FROM visit_days WHERE day BETWEEN @from AND @to GROUP BY day').all(A);
      const by = new Map(rows.map(x => [x.k, x])), n = +r.to.slice(8);
      series = Array.from({ length: n }, (_, i) => { const k = `${r.from.slice(0, 8)}${pad(i + 1)}`; return { key: k, visitors: by.get(k)?.v || 0, views: by.get(k)?.pv || 0, tests: by.get(k)?.t || 0 }; });
    } else {
      const rows = db.prepare('SELECT substr(day,1,7) k, COUNT(DISTINCT device) v, SUM(views) pv, SUM(tests) t FROM visit_days WHERE day BETWEEN @from AND @to GROUP BY k').all(A);
      const by = new Map(rows.map(x => [x.k, x]));
      series = Array.from({ length: 12 }, (_, i) => { const k = `${r.y}-${pad(i + 1)}`; return { key: k, visitors: by.get(k)?.v || 0, views: by.get(k)?.pv || 0, tests: by.get(k)?.t || 0 }; });
    }
    // Qurilmalar: har bir qurilma davr ichida bir marta sanaladi (oxirgi ma'lumoti bilan)
    const dev = col => db.prepare(`SELECT k, COUNT(*) n FROM (SELECT device, ${col} k FROM visit_days WHERE day BETWEEN @from AND @to GROUP BY device) GROUP BY k ORDER BY n DESC LIMIT 12`).all(A);
    const osBase = "CASE WHEN instr(os,' · ')>0 THEN substr(os,1,instr(os,' · ')-1) ELSE os END";
    const devices = { dtype: dev('dtype'), os: dev(osBase), browser: dev('browser'), src: dev('src') };
    const pages = db.prepare(`SELECT path k, COUNT(*) n, COUNT(DISTINCT device) u FROM events WHERE day BETWEEN @from AND @to AND kind='view' GROUP BY path ORDER BY n DESC LIMIT 15`).all(A);
    const tests = db.prepare(`SELECT json_extract(detail,'$.mode') mode, json_extract(detail,'$.ref') ref, COUNT(*) n,
        SUM(CASE WHEN json_extract(detail,'$.passed') THEN 1 ELSE 0 END) passed FROM events
        WHERE day BETWEEN @from AND @to AND kind='finish' AND json_valid(detail) GROUP BY mode, ref ORDER BY n DESC LIMIT 15`).all(A);
    res.json({ period: req.query.period || 'day', ...r, summary: sum, series, devices, pages, tests, today: dayOf(Date.now()), keep_days: KEEP_EVENTS_DAYS });
  });

  // Tashrif buyuruvchilar ro'yxati (davr ichida), har biri bo'yicha: qachon, qancha, qaysi qurilma
  app.get('/api/admin/stats/visitors', auth, (req, res) => {
    const r = range(req.query.period, String(req.query.date || ''));
    const page = Math.max(parseInt(req.query.page, 10) || 1, 1), size = 50;
    const A = { from: r.from, to: r.to, size, off: (page - 1) * size };
    const total = db.prepare('SELECT COUNT(DISTINCT device) c FROM visit_days WHERE day BETWEEN @from AND @to').get(A).c;
    const items = db.prepare(`SELECT v.device, MIN(v.first_at) first_at, MAX(v.last_at) last_at, SUM(v.views) views, SUM(v.tests) tests, COUNT(*) days,
        MAX(v.user_id) user_id, (SELECT dtype FROM visit_days x WHERE x.device=v.device ORDER BY x.last_at DESC LIMIT 1) dtype,
        (SELECT os FROM visit_days x WHERE x.device=v.device ORDER BY x.last_at DESC LIMIT 1) os,
        (SELECT browser FROM visit_days x WHERE x.device=v.device ORDER BY x.last_at DESC LIMIT 1) browser,
        (SELECT screen FROM visit_days x WHERE x.device=v.device ORDER BY x.last_at DESC LIMIT 1) screen,
        (SELECT first_day FROM visitors w WHERE w.device=v.device) first_day
      FROM visit_days v WHERE v.day BETWEEN @from AND @to GROUP BY v.device ORDER BY last_at DESC LIMIT @size OFFSET @off`).all(A);
    const names = db.prepare('SELECT first_name, last_name, username FROM users WHERE id=?');
    for (const it of items) { const u = it.user_id && names.get(it.user_id); it.name = u ? [u.first_name, u.last_name].filter(Boolean).join(' ') : ''; it.username = u ? u.username : ''; it.is_new = it.first_day >= r.from && it.first_day <= r.to; }
    res.json({ total, page, pages: Math.max(1, Math.ceil(total / size)), items });
  });

  // Bitta qurilmaning davr ichidagi barcha harakatlari (vaqti bilan)
  app.get('/api/admin/stats/device/:id', auth, (req, res) => {
    const device = String(req.params.id).replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64);
    const r = range(req.query.period, String(req.query.date || ''));
    const events = db.prepare('SELECT ts, kind, path, detail FROM events WHERE device=? AND day BETWEEN ? AND ? ORDER BY ts DESC LIMIT 1000').all(device, r.from, r.to);
    const days = db.prepare('SELECT day, first_at, last_at, views, tests, dtype, os, browser, screen FROM visit_days WHERE device=? ORDER BY day DESC LIMIT 400').all(device);
    const first = db.prepare('SELECT first_day, first_at FROM visitors WHERE device=?').get(device) || {};
    res.json({ device, events, days, first });
  });

  // So'nggi harakatlar (jonli lenta)
  app.get('/api/admin/stats/live', auth, (req, res) => {
    const since = Date.now() - 5 * 60000;
    const online = db.prepare('SELECT COUNT(DISTINCT device) c FROM events WHERE ts > ?').get(since).c;
    const items = db.prepare(`SELECT e.ts, e.device, e.kind, e.path, e.detail, v.dtype, v.os, v.browser FROM events e
      LEFT JOIN visit_days v ON v.day=e.day AND v.device=e.device ORDER BY e.id DESC LIMIT 60`).all();
    res.json({ online, items });
  });

  return { parseUA };
};
