'use strict';
/* =====================================================================
   Foydalanuvchilar: Telegram Mini App orqali kirish, natijalarni saqlash, test tarixi, Telegram bot.

   Kirish oqimi:
     1) Odam botda /start bosadi → bot "Testni boshlash" (web_app) tugmasini yuboradi.
     2) Sayt Telegram ichida ochiladi; Telegram sahifaga imzolangan initData beradi.
     3) Sayt initData ni POST /api/auth/telegram ga yuboradi; server imzoni BOT_TOKEN bilan tekshiradi,
        foydalanuvchini (ismi bilan) bazaga yozadi va 30 kunlik token qaytaradi.
     4) Keyingi so'rovlar X-User-Token sarlavhasi bilan keladi.

   Token holatsiz (HMAC imzoli): serverning xotirasida saqlanmaydi, shuning uchun bir nechta
   server nusxasi (cluster) yoki qayta ishga tushirish foydalanuvchini tizimdan chiqarib yubormaydi.
   ===================================================================== */
const crypto = require('crypto');

module.exports = function users(app, { db, getSetting, setSetting, auth }) {
  const BOT_TOKEN = process.env.BOT_TOKEN || '';
  const PUBLIC_URL = (process.env.PUBLIC_URL || '').replace(/\/$/, '');
  const INIT_MAX_AGE = (parseInt(process.env.TG_INIT_MAX_AGE, 10) || 86400) * 1000; // initData necha soat yaroqli
  const TOKEN_TTL = 30 * 86400 * 1000;

  db.exec(`
  CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    tg_id INTEGER NOT NULL UNIQUE,
    first_name TEXT NOT NULL DEFAULT '', last_name TEXT DEFAULT '', username TEXT DEFAULT '',
    language TEXT DEFAULT '', photo_url TEXT DEFAULT '', is_premium_tg INTEGER DEFAULT 0,
    bot_started INTEGER DEFAULT 0,          -- botga /start bosganmi (xabar yuborish mumkinmi)
    premium_until INTEGER DEFAULT 0,        -- pullik tarif muddati (ms); to'lov ulanganda ishlatiladi
    created_at INTEGER NOT NULL, last_seen_at INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_users_seen ON users(last_seen_at);
  -- Har bir foydalanuvchining progressi: xatolar, biletlar, marafon, viktorina... (kalit -> {v, t})
  CREATE TABLE IF NOT EXISTS user_state (
    user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    data TEXT NOT NULL DEFAULT '{}', updated_at INTEGER NOT NULL
  );
  -- Yechilgan testlar tarixi: har bir bilet/imtihon/mavzu/viktorina yakuni
  CREATE TABLE IF NOT EXISTS attempts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    mode TEXT NOT NULL, ref TEXT DEFAULT '', total INTEGER NOT NULL, correct INTEGER NOT NULL,
    passed INTEGER DEFAULT 0, seconds INTEGER DEFAULT 0, finished_at INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_attempts_user ON attempts(user_id, finished_at DESC);
  `);
  // To'lov tuzilmasi: buyurtma endi foydalanuvchiga bog'lanadi (qurilma ID eski buyurtmalar uchun qoladi)
  if (!db.prepare('PRAGMA table_info(orders)').all().some(c => c.name === 'user_id')) {
    db.exec('ALTER TABLE orders ADD COLUMN user_id INTEGER REFERENCES users(id)');
  }
  db.exec('CREATE INDEX IF NOT EXISTS idx_orders_user ON orders(user_id)');

  // Token imzolash kaliti: bir marta yaratiladi va bazada saqlanadi (env berilsa — o'sha)
  let secret = process.env.SESSION_SECRET || getSetting('session_secret');
  if (!secret) { secret = crypto.randomBytes(32).toString('hex'); setSetting('session_secret', secret); }
  const b64 = b => Buffer.from(b).toString('base64url');
  const sign = s => crypto.createHmac('sha256', secret).update(s).digest('base64url');
  const issueToken = uid => { const p = b64(JSON.stringify({ u: uid, e: Date.now() + TOKEN_TTL })); return p + '.' + sign(p); };
  function readToken(t) {
    const [p, s] = String(t || '').split('.');
    if (!p || !s) return null;
    const exp = sign(p);
    if (s.length !== exp.length || !crypto.timingSafeEqual(Buffer.from(s), Buffer.from(exp))) return null;
    try { const d = JSON.parse(Buffer.from(p, 'base64url').toString()); return d.e > Date.now() ? d.u : null; } catch (e) { return null; }
  }
  const userId = req => readToken(req.get('X-User-Token'));

  /* ---- Telegram initData tekshiruvi (core.telegram.org/bots/webapps#validating-data-received-via-the-mini-app) ---- */
  function checkInitData(initData) {
    if (!BOT_TOKEN || typeof initData !== 'string' || initData.length > 4096) return null;
    const p = new URLSearchParams(initData), hash = p.get('hash');
    if (!hash || !/^[a-f0-9]{64}$/.test(hash)) return null;
    p.delete('hash');
    const check = [...p.entries()].map(([k, v]) => `${k}=${v}`).sort().join('\n');
    const key = crypto.createHmac('sha256', 'WebAppData').update(BOT_TOKEN).digest();
    const calc = crypto.createHmac('sha256', key).update(check).digest('hex');
    if (!crypto.timingSafeEqual(Buffer.from(calc), Buffer.from(hash))) return null;
    if (Date.now() - (parseInt(p.get('auth_date'), 10) || 0) * 1000 > INIT_MAX_AGE) return null;
    try { const u = JSON.parse(p.get('user') || 'null'); return u && Number.isSafeInteger(u.id) ? u : null; } catch (e) { return null; }
  }
  const cut = (s, n) => String(s || '').slice(0, n);
  const upsertStmt = db.prepare(`INSERT INTO users (tg_id, first_name, last_name, username, language, photo_url, is_premium_tg, bot_started, created_at, last_seen_at)
    VALUES (@tg_id, @first_name, @last_name, @username, @language, @photo_url, @is_premium_tg, @bot_started, @now, @now)
    ON CONFLICT(tg_id) DO UPDATE SET first_name=excluded.first_name, last_name=excluded.last_name, username=excluded.username,
      language=excluded.language, photo_url=CASE WHEN excluded.photo_url<>'' THEN excluded.photo_url ELSE users.photo_url END,
      is_premium_tg=excluded.is_premium_tg, bot_started=MAX(users.bot_started, excluded.bot_started), last_seen_at=excluded.last_seen_at`);
  const byTg = db.prepare('SELECT * FROM users WHERE tg_id=?');
  function upsertUser(tg, botStarted = 0) {
    upsertStmt.run({ tg_id: tg.id, first_name: cut(tg.first_name, 64), last_name: cut(tg.last_name, 64), username: cut(tg.username, 32),
      language: cut(tg.language_code, 8), photo_url: /^https:\/\//.test(tg.photo_url || '') ? cut(tg.photo_url, 300) : '',
      is_premium_tg: tg.is_premium ? 1 : 0, bot_started: botStarted, now: Date.now() });
    return byTg.get(tg.id);
  }
  const publicUser = u => ({ id: u.id, first_name: u.first_name, last_name: u.last_name, username: u.username, photo_url: u.photo_url, premium_until: u.premium_until });

  app.post('/api/auth/telegram', (req, res) => {
    if (!BOT_TOKEN) return res.status(503).json({ error: 'Telegram orqali kirish sozlanmagan (BOT_TOKEN yo\'q)' });
    const tg = checkInitData(req.body && req.body.initData);
    if (!tg) return res.status(401).json({ error: 'Telegram ma\'lumoti tasdiqlanmadi. Ilovani botdan qayta oching.' });
    const u = upsertUser(tg);
    res.json({ token: issueToken(u.id), user: publicUser(u) });
  });

  // Majburiy kirish talab qiladigan yo'llar uchun
  const getUser = db.prepare('SELECT * FROM users WHERE id=?');
  const touch = db.prepare('UPDATE users SET last_seen_at=? WHERE id=? AND last_seen_at<?');
  function needUser(req, res, next) {
    const id = userId(req), u = id && getUser.get(id);
    if (!u) return res.status(401).json({ error: 'Kirish kerak', login: true });
    req.user = u; touch.run(Date.now(), u.id, Date.now() - 300000); // last_seen ni 5 daqiqada bir marta yangilaymiz
    next();
  }

  /* ---- Progress: kalit bo'yicha "yangisi yutadi" (bir nechta qurilmada ham to'g'ri birlashadi) ---- */
  const STATE_KEYS = new Set(['mistakes', 'tickets', 'exam', 'answered', 'streak', 'marathon', 'quizBest']);
  const STATE_MAX = 512 * 1024;
  const getState = db.prepare('SELECT data FROM user_state WHERE user_id=?');
  const putState = db.prepare(`INSERT INTO user_state (user_id, data, updated_at) VALUES (?, ?, ?)
    ON CONFLICT(user_id) DO UPDATE SET data=excluded.data, updated_at=excluded.updated_at`);
  const readState = uid => { try { return JSON.parse((getState.get(uid) || {}).data || '{}'); } catch (e) { return {}; } };
  app.get('/api/state', needUser, (req, res) => res.json({ user: publicUser(req.user), data: readState(req.user.id) }));
  app.put('/api/state', needUser, (req, res) => {
    const inc = req.body && req.body.data;
    if (!inc || typeof inc !== 'object' || Array.isArray(inc)) return res.status(400).json({ error: 'data obyekt bo\'lishi kerak' });
    const merged = db.transaction(() => {
      const cur = readState(req.user.id);
      for (const [k, e] of Object.entries(inc)) {
        if (!STATE_KEYS.has(k) || !e || typeof e !== 'object' || !Number.isFinite(e.t)) continue;
        if (!cur[k] || e.t > cur[k].t) cur[k] = { v: e.v, t: Math.min(e.t, Date.now() + 60000) };
      }
      const json = JSON.stringify(cur);
      if (json.length > STATE_MAX) throw Object.assign(new Error('Progress hajmi juda katta'), { status: 413 });
      putState.run(req.user.id, json, Date.now());
      return cur;
    });
    try { res.json({ data: merged() }); } catch (e) { res.status(e.status || 500).json({ error: e.message }); }
  });

  /* ---- Test tarixi ---- */
  const MODES = new Set(['ticket', 'exam', 'topic', 'marathon', 'mistakes', 'quiz']);
  const addAttempt = db.prepare('INSERT INTO attempts (user_id, mode, ref, total, correct, passed, seconds, finished_at) VALUES (?,?,?,?,?,?,?,?)');
  app.post('/api/attempts', needUser, (req, res) => {
    const b = req.body || {}, total = parseInt(b.total, 10), correct = parseInt(b.correct, 10);
    if (!MODES.has(b.mode) || !(total > 0 && total <= 2000) || !(correct >= 0 && correct <= total)) return res.status(400).json({ error: 'Natija noto\'g\'ri' });
    const id = addAttempt.run(req.user.id, b.mode, cut(b.ref, 40), total, correct, b.passed ? 1 : 0, Math.min(Math.max(parseInt(b.seconds, 10) || 0, 0), 86400), Date.now()).lastInsertRowid;
    res.status(201).json({ id });
  });
  app.get('/api/attempts', needUser, (req, res) => {
    const limit = Math.min(parseInt(req.query.limit, 10) || 20, 100);
    const items = db.prepare('SELECT mode, ref, total, correct, passed, seconds, finished_at FROM attempts WHERE user_id=? ORDER BY finished_at DESC LIMIT ?').all(req.user.id, limit);
    const sum = db.prepare('SELECT COUNT(*) n, SUM(passed) passed, SUM(correct) correct, SUM(total) total FROM attempts WHERE user_id=?').get(req.user.id);
    res.json({ items, summary: sum });
  });

  /* ---- Admin: foydalanuvchilar ---- */
  app.get('/api/admin/users', auth, (req, res) => {
    const q = cut(req.query.q, 64).trim(), page = Math.max(parseInt(req.query.page, 10) || 1, 1), size = 50;
    const where = q ? 'WHERE u.first_name LIKE @q OR u.last_name LIKE @q OR u.username LIKE @q OR CAST(u.tg_id AS TEXT) = @raw' : '';
    const args = { q: `%${q}%`, raw: q };
    const total = db.prepare(`SELECT COUNT(*) c FROM users u ${where}`).get(args).c;
    const items = db.prepare(`SELECT u.id, u.tg_id, u.first_name, u.last_name, u.username, u.bot_started, u.premium_until, u.created_at, u.last_seen_at,
        (SELECT COUNT(*) FROM attempts a WHERE a.user_id=u.id) attempts FROM users u ${where} ORDER BY u.last_seen_at DESC LIMIT @size OFFSET @off`).all({ ...args, size, off: (page - 1) * size });
    const day = Date.now() - 86400000;
    const stats = db.prepare('SELECT COUNT(*) total, SUM(last_seen_at > ?) active24h, SUM(created_at > ?) new24h FROM users').get(day, day);
    res.json({ total, page, pages: Math.max(1, Math.ceil(total / size)), items, stats, bot: !!BOT_TOKEN });
  });

  /* ---- Telegram bot (webhook) ---- */
  const WEBHOOK_SECRET = BOT_TOKEN ? crypto.createHmac('sha256', secret).update('tg-webhook:' + BOT_TOKEN).digest('hex').slice(0, 48) : '';
  const tgApi = (method, body) => fetch(`https://api.telegram.org/bot${BOT_TOKEN}/${method}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(10000)
  }).then(r => r.json());
  const appButton = text => ({ inline_keyboard: [[{ text, web_app: { url: PUBLIC_URL + '/' } }]] });
  const escHtml = s => String(s).replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));

  app.post('/api/telegram/webhook', (req, res) => {
    if (!BOT_TOKEN || req.get('X-Telegram-Bot-Api-Secret-Token') !== WEBHOOK_SECRET) return res.sendStatus(403);
    res.sendStatus(200); // Telegram javobni kutmasin; xabar alohida yuboriladi
    const m = req.body && req.body.message;
    if (!m || !m.from || m.from.is_bot || !m.chat || m.chat.type !== 'private') return;
    const u = upsertUser(m.from, 1);
    const text = String(m.text || '');
    const reply = text.startsWith('/start')
      ? `Salom, <b>${escHtml(u.first_name || 'do\'st')}</b>! 👋\n\n<b>Oson Hayda</b> — prava imtihoniga tayyorgarlik: biletlar, imtihon rejimi, mavzular va yo'l belgilari.\n\nNatijalaringiz saqlanib boradi — xohlagan payt to'xtab, keyin davom ettirishingiz mumkin.`
      : `Testlarni yechish uchun quyidagi tugmani bosing.`;
    tgApi('sendMessage', { chat_id: m.chat.id, text: reply, parse_mode: 'HTML', reply_markup: appButton('🚗 Testni boshlash') })
      .catch(e => console.error('Telegram xabari yuborilmadi:', e.message));
  });

  // Ishga tushganda webhook va menyu tugmasini o'rnatamiz (PUBLIC_URL https bo'lishi shart)
  if (BOT_TOKEN && /^https:\/\//.test(PUBLIC_URL)) {
    setTimeout(async () => {
      try {
        const w = await tgApi('setWebhook', { url: PUBLIC_URL + '/api/telegram/webhook', secret_token: WEBHOOK_SECRET, allowed_updates: ['message'], drop_pending_updates: false });
        await tgApi('setChatMenuButton', { menu_button: { type: 'web_app', text: 'Testlar', web_app: { url: PUBLIC_URL + '/' } } });
        console.log('Telegram bot ulandi:', w.ok ? 'webhook o\'rnatildi' : w.description);
      } catch (e) { console.error('Telegram bot ulanmadi:', e.message); }
    }, 2000).unref();
  } else if (BOT_TOKEN) console.warn('[ogohlantirish] BOT_TOKEN bor, lekin PUBLIC_URL (https://...) berilmagan — bot webhook o\'rnatilmadi.');

  return { userId, getUser: id => id && getUser.get(id) };
};
