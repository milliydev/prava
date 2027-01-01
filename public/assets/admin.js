'use strict';
const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
// Token faqat xotirada: sahifa ochilganda/yangilanganda har safar parol so'raladi
let token = '';
let TOPICS = [], page = 1, items = [], editing = null, customImage = '', curAudio = '';

function toast(msg) {
  const t = document.createElement('div'); t.className = 'toast'; t.textContent = msg;
  document.body.appendChild(t); setTimeout(() => t.remove(), 2600);
}
async function api(path, opts = {}) {
  opts.headers = { ...(opts.headers || {}), Authorization: 'Bearer ' + token };
  if (opts.json !== undefined) { opts.body = JSON.stringify(opts.json); opts.headers['Content-Type'] = 'application/json'; delete opts.json; }
  const r = await fetch('/api' + path, opts);
  const data = await r.json().catch(() => ({}));
  if (r.status === 401 && path !== '/admin/login') { logout(); throw new Error('Sessiya tugadi, qayta kiring'); }
  if (!r.ok) throw new Error(data.error || 'Xatolik');
  return data;
}
function logout() { token = ''; showLogin(); }
function showLogin() {
  ['panel', 'topicPanel', 'userPanel', 'instrPanel', 'ticketPanel', 'backupPanel', 'tabs', 'logoutBtn', 'admStats'].forEach(id => $(id).classList.add('hidden'));
  ['editDlg', 'instrDlg', 'topicDlg', 'topicDelDlg'].forEach(id => $(id).open && $(id).close());
  $('login').classList.remove('hidden');
}
// Mavzular ro'yxati: filtr va savol oynasidagi tanlovlar shu yerdan yangilanadi
async function refreshTopics() {
  TOPICS = await api('/admin/topics');
  const opts = TOPICS.map(t => `<option value="${esc(t.id)}">${esc(t.title)}</option>`).join('');
  const cur = $('topicFilter').value;
  $('topicFilter').innerHTML = '<option value="">Barcha mavzular</option>' + opts;
  if (TOPICS.some(t => t.id === cur)) $('topicFilter').value = cur;
  $('fTopic').innerHTML = opts;
}
async function showPanel() {
  if (!token) return showLogin();
  $('login').classList.add('hidden'); $('panel').classList.remove('hidden'); $('instrPanel').classList.add('hidden'); $('topicPanel').classList.add('hidden'); $('backupPanel').classList.add('hidden'); $('userPanel').classList.add('hidden'); $('statPanel').classList.add('hidden'); $('ticketPanel').classList.add('hidden'); $('logoutBtn').classList.remove('hidden');
  document.querySelectorAll('#tabs .chip').forEach(c => c.classList.toggle('on', c.dataset.tab === 'panel'));
  await refreshTopics();
  $('fImage').innerHTML = '<option value="">Rasmsiz</option>' + Object.entries(SIGNS).map(([k, s]) => `<option value="sign:${k}">Belgi: ${esc(s.n)}</option>`).join('') + '<option value="__custom">Yuklangan rasm</option>';
  $('tabs').classList.remove('hidden'); $('admStats').classList.remove('hidden');
  load();
}

$('loginForm').onsubmit = async e => {
  e.preventDefault(); $('loginErr').textContent = '';
  try {
    const d = await api('/admin/login', { method: 'POST', json: { password: $('pw').value } });
    token = d.token; $('pw').value = ''; showPanel();
  } catch (err) { $('loginErr').textContent = err.message; }
};
$('logoutBtn').onclick = logout;
$('themeBtn').onclick = () => {
  const r = document.documentElement; r.dataset.theme = r.dataset.theme === 'dark' ? 'light' : 'dark';
  try { localStorage.setItem('yolchi_theme', JSON.stringify(r.dataset.theme)); } catch (e) { }
};
const SVG = d => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${d}</svg>`;
function renderStats(st, found) {
  const total = st.total || 0, ver = st.verified || 0;
  const card = (c, icon, n, label) => `<div class="card3 adm-stat"><span class="ic ${c}">${SVG(icon)}</span><span><b>${n}</b><small>${label}</small></span></div>`;
  $('admStats').innerHTML = card('c-indigo', "<path d='M9 6h11M9 12h11M9 18h11'/><path d='M4 6h.01M4 12h.01M4 18h.01'/>", total, 'Jami savollar')
    + card('c-mint', "<path d='M20 6 9 17l-5-5'/>", ver, 'Tekshirilgan')
    + card('c-amber', "<circle cx='12' cy='12' r='9'/><path d='M12 7v5l3 2'/>", total - ver, 'Tekshirilmagan')
    + card('c-deep', "<circle cx='11' cy='11' r='7'/><path d='m20 20-3.5-3.5'/>", found, 'Filtr bo\'yicha topildi');
}

async function load() {
  const q = new URLSearchParams({ page, q: $('search').value.trim(), topic: $('topicFilter').value, verified: $('verFilter').value });
  try {
    const d = await api('/admin/questions?' + q);
    items = d.items; page = d.page;
    $('statsLine').textContent = `Savollarni qidiring, tahrirlang va YHQ matni bilan tekshirilganini belgilang.`; renderStats(d.stats, d.total);
    const tname = id => (TOPICS.find(t => t.id === id) || {}).title || id;
    regQs(items);
    $('rows').innerHTML = items.length ? items.map(it => `<tr>
      <td>${it.id}</td>
      <td>${mediaCell(it)}</td>
      <td>${esc(it.question)}<br><small class="muted">To'g'ri: ${esc(it.options[it.correct])}</small><div class="mbtns">${mediaBtns(it)}</div></td>
      <td><small>${esc(tname(it.topic))}</small></td>
      <td><button class="tag ${it.verified ? 'ok' : ''}" style="border:0" data-ver="${it.id}">${it.verified ? 'tekshirilgan' : 'tekshirilmagan'}</button></td>
      <td style="white-space:nowrap"><button class="ghost" data-edit="${it.id}">Tahrirlash</button> <button class="ghost" data-del="${it.id}">O'chirish</button></td></tr>`).join('')
      : `<tr><td colspan="6" class="muted">Hech narsa topilmadi. Qidiruvni o'zgartiring yoki yangi savol qo'shing.</td></tr>`;
    $('pager').innerHTML = d.pages > 1 ? `<button class="btn secondary small" ${page <= 1 ? 'disabled' : ''} data-p="-1">Oldingi</button><span class="muted">${page} / ${d.pages}</span><button class="btn secondary small" ${page >= d.pages ? 'disabled' : ''} data-p="1">Keyingi</button>` : '';
  } catch (err) { toast(err.message); }
}
let st; $('search').oninput = () => { clearTimeout(st); st = setTimeout(() => { page = 1; load(); }, 300); };
$('topicFilter').onchange = $('verFilter').onchange = () => { page = 1; load(); };
$('pager').onclick = e => { const b = e.target.closest('[data-p]'); if (b) { page += +b.dataset.p; load(); } };
$('rows').onclick = async e => {
  const b = e.target.closest('button'); if (!b) return;
  const id = +(b.dataset.edit || b.dataset.del || b.dataset.ver);
  const it = items.find(x => x.id === id);
  if (b.dataset.edit) openEditor(it);
  if (b.dataset.del && confirm(`${id}-savolni o'chirasizmi? Bu amalni qaytarib bo'lmaydi.`)) {
    try { await api('/admin/questions/' + id, { method: 'DELETE' }); toast("Savol o'chirildi"); load(); } catch (err) { toast(err.message); }
  }
  if (b.dataset.ver) {
    try { await api(`/admin/questions/${id}/verified`, { method: 'PATCH', json: { verified: !it.verified } }); load(); } catch (err) { toast(err.message); }
  }
};

/* ---- Tahrirlash oynasi ---- */
function optRow(text = '', checked = false) {
  const d = document.createElement('div'); d.className = 'opt-row';
  d.innerHTML = `<input type="radio" name="correct" ${checked ? 'checked' : ''} aria-label="To'g'ri javob"><input type="text" value="${esc(text)}" required><button type="button" class="ghost" aria-label="Variantni o'chirish">×</button>`;
  d.querySelector('button').onclick = () => { if ($('fOptions').children.length > 2) d.remove(); };
  $('fOptions').appendChild(d);
}
function preview(img) {
  const p = $('fPreview'); const html = img ? renderImage(img) : '';
  p.innerHTML = html; p.classList.toggle('hidden', !html);
}
function setAudio(url) {
  curAudio = url || '';
  $('fAudioBox').classList.toggle('hidden', !curAudio);
  const a = $('fAudioPrev'); a.pause();
  if (curAudio) a.src = curAudio; else a.removeAttribute('src');
}
function openEditor(it, topicId) {
  editing = it || null; customImage = '';
  setAudio(it ? it.audio : ''); $('fAudio').value = '';
  $('dlgTitle').textContent = it ? `${it.id}-savolni tahrirlash` : 'Yangi savol';
  $('fTopic').value = it ? it.topic : (topicId || TOPICS[0].id);
  $('fQuestion').value = it ? it.question : '';
  $('fExpl').value = it ? it.explanation : '';
  $('fVerified').checked = it ? it.verified : false;
  $('fOptions').innerHTML = '';
  (it ? it.options : ['', '', '', '']).forEach((o, k) => optRow(o, it ? k === it.correct : k === 0));
  const img = it ? it.image : '';
  if (img && !img.startsWith('sign:')) { customImage = img; $('fImage').value = '__custom'; } else $('fImage').value = img || '';
  $('fUpload').value = ''; preview(img); $('formErr').textContent = '';
  $('editDlg').showModal();
}
$('addBtn').onclick = () => token && openEditor(null);
$('addOpt').onclick = () => { if ($('fOptions').children.length < 6) optRow(); };
$('cancelBtn').onclick = () => $('editDlg').close();
$('fImage').onchange = () => preview($('fImage').value === '__custom' ? customImage : $('fImage').value);
$('fUpload').onchange = async () => {
  const f = $('fUpload').files[0]; if (!f) return;
  const fd = new FormData(); fd.append('image', f);
  try { const d = await api('/admin/upload', { method: 'POST', body: fd }); customImage = d.url; $('fImage').value = '__custom'; preview(customImage); toast('Rasm yuklandi'); }
  catch (err) { $('formErr').textContent = err.message; }
};
$('fAudio').onchange = async () => {
  const f = $('fAudio').files[0]; if (!f) return;
  const fd = new FormData(); fd.append('audio', f);
  toast('Audio yuklanmoqda…');
  try { const d = await api('/admin/upload-audio', { method: 'POST', body: fd }); setAudio(d.url); toast('Audio yuklandi'); }
  catch (err) { $('formErr').textContent = err.message; }
  $('fAudio').value = '';
};
$('fAudioDel').onclick = () => setAudio('');
$('editDlg').addEventListener('close', () => $('fAudioPrev').pause());
$('editForm').onsubmit = async e => {
  e.preventDefault();
  const rows = [...$('fOptions').children];
  const body = {
    topic: $('fTopic').value, question: $('fQuestion').value.trim(), explanation: $('fExpl').value.trim(),
    options: rows.map(r => r.querySelector('input[type=text]').value.trim()),
    correct: rows.findIndex(r => r.querySelector('input[type=radio]').checked),
    image: $('fImage').value === '__custom' ? customImage : $('fImage').value,
    audio: curAudio,
    verified: $('fVerified').checked
  };
  if (body.correct < 0) { $('formErr').textContent = "To'g'ri javobni belgilang"; return; }
  try {
    if (editing) await api('/admin/questions/' + editing.id, { method: 'PUT', json: body });
    else await api('/admin/questions', { method: 'POST', json: body });
    $('editDlg').close(); toast(editing ? 'Saqlandi' : "Savol qo'shildi — ro'yxat oxirida"); if (!editing) { page = 1e6; tqPage = 1e6; }
    refreshViews();
  } catch (err) { $('formErr').textContent = err.message; }
};

/* ---- Import / eksport ---- */
$('importBtn').onclick = () => $('importFile').click();
$('importFile').onchange = async () => {
  const f = $('importFile').files[0]; if (!f) return;
  try {
    const list = JSON.parse(await f.text());
    if (!confirm(`${Array.isArray(list) ? list.length : '?'} ta savol qo'shiladi. Davom etasizmi?`)) return;
    const d = await api('/admin/import', { method: 'POST', json: list });
    toast(`${d.added} ta savol qo'shildi`); page = 1; load();
  } catch (err) { toast(err instanceof SyntaxError ? "Fayl JSON formatida emas" : err.message); }
  $('importFile').value = '';
};
$('exportBtn').onclick = async () => {
  try {
    const r = await fetch('/api/admin/export', { headers: { Authorization: 'Bearer ' + token } });
    if (!r.ok) throw new Error('Eksport qilinmadi');
    const url = URL.createObjectURL(await r.blob());
    const a = document.createElement('a'); a.href = url; a.download = 'savollar.json'; a.click(); URL.revokeObjectURL(url);
  } catch (err) { toast(err.message); }
};

showLogin();

/* ---- Instruktorlar ---- */
let instrs = [], editI = null, iPhoto = '';
document.querySelectorAll('#tabs [data-tab]').forEach(b => b.onclick = () => {
  document.querySelectorAll('#tabs .chip').forEach(c => c.classList.toggle('on', c === b));
  $('panel').classList.toggle('hidden', b.dataset.tab !== 'panel');
  $('instrPanel').classList.toggle('hidden', b.dataset.tab !== 'instrPanel');
  $('ticketPanel').classList.toggle('hidden', b.dataset.tab !== 'ticketPanel');
  $('topicPanel').classList.toggle('hidden', b.dataset.tab !== 'topicPanel');
  $('backupPanel').classList.toggle('hidden', b.dataset.tab !== 'backupPanel');
  $('userPanel').classList.toggle('hidden', b.dataset.tab !== 'userPanel');
  $('statPanel').classList.toggle('hidden', b.dataset.tab !== 'statPanel');
  if (b.dataset.tab === 'statPanel') statOpen(); else statClose();
  if (b.dataset.tab === 'userPanel') { uPage = 1; loadUsers(); }
  if (b.dataset.tab === 'backupPanel') loadBackups();
  $('admStats').classList.toggle('hidden', b.dataset.tab !== 'panel');
  if (b.dataset.tab === 'topicPanel') { closeTopicQs(); loadTopics(); }
  if (b.dataset.tab === 'panel') load();
  if (b.dataset.tab === 'instrPanel') loadInstr();
  if (b.dataset.tab === 'ticketPanel') { closeTicket(); loadTickets(); }
});
async function loadInstr() {
  try {
    instrs = await api('/admin/instructors');
    $('instrRows').innerHTML = instrs.length ? instrs.map(i => `<tr>
      <td>${i.photo ? `<img src="${esc(i.photo)}" alt="" style="width:36px;height:36px;border-radius:50%;object-fit:cover">` : ''}</td>
      <td>${esc(i.name)}<br><small class="muted">${esc(i.car)}</small></td><td>${i.gender}</td><td>${i.experience} yil</td>
      <td>${Number(i.price).toLocaleString('ru-RU')}</td><td>+998${esc(i.phone)}${i.telegram ? '<br><small>@' + esc(i.telegram) + '</small>' : ''}</td>
      <td><span class="tag ${i.active ? 'ok' : ''}">${i.active ? 'ko\'rinadi' : 'yashirin'}</span></td>
      <td style="white-space:nowrap"><button class="ghost" data-ie="${i.id}">Tahrirlash</button> <button class="ghost" data-id="${i.id}">O'chirish</button></td></tr>`).join('')
      : '<tr><td colspan="8" class="muted">Hali instruktor yo\'q. "Instruktor qo\'shish" tugmasini bosing.</td></tr>';
  } catch (e) { toast(e.message); }
}
$('instrRows').onclick = async e => {
  const b = e.target.closest('button'); if (!b) return;
  if (b.dataset.ie) openInstr(instrs.find(x => x.id === +b.dataset.ie));
  if (b.dataset.id && confirm('Instruktorni o\'chirasizmi?')) { try { await api('/admin/instructors/' + b.dataset.id, { method: 'DELETE' }); loadInstr(); } catch (err) { toast(err.message); } }
};
function openInstr(i) {
  editI = i || null; iPhoto = i ? i.photo : '';
  $('instrTitle').textContent = i ? 'Instruktorni tahrirlash' : 'Yangi instruktor';
  $('iName').value = i ? i.name : ''; $('iGender').value = i ? i.gender : 'erkak'; $('iExp').value = i ? i.experience : 1;
  $('iCar').value = i ? i.car : ''; $('iPhone').value = i ? i.phone : '';
  $('iTg').value = i && i.telegram ? '@' + i.telegram : ''; $('iSch').value = i ? i.schedule : ''; $('iPrice').value = i ? i.price : 200000;
  $('iCity').value = i ? i.city : ''; $('iActive').checked = i ? !!i.active : true; $('iPhoto').value = ''; $('iErr').textContent = '';
  $('iPrev').src = iPhoto || ''; $('iPrev').style.display = iPhoto ? 'block' : 'none';
  $('instrDlg').showModal();
}
$('addInstr').onclick = () => token && openInstr(null);
$('iCancel').onclick = () => $('instrDlg').close();
$('iPhoto').onchange = async () => {
  const f = $('iPhoto').files[0]; if (!f) return;
  const fd = new FormData(); fd.append('image', f);
  try { const d = await api('/admin/upload', { method: 'POST', body: fd }); iPhoto = d.url; $('iPrev').src = iPhoto; $('iPrev').style.display = 'block'; }
  catch (e) { $('iErr').textContent = e.message; }
};
$('instrForm').onsubmit = async e => {
  e.preventDefault();
  const body = { name: $('iName').value, gender: $('iGender').value, experience: $('iExp').value, car: $('iCar').value, transmission: 'mexanika',
    phone: $('iPhone').value, telegram: $('iTg').value, schedule: $('iSch').value, price: $('iPrice').value, city: $('iCity').value, photo: iPhoto, active: $('iActive').checked };
  try {
    if (editI) await api('/admin/instructors/' + editI.id, { method: 'PUT', json: body }); else await api('/admin/instructors', { method: 'POST', json: body });
    $('instrDlg').close(); toast('Saqlandi'); loadInstr();
  } catch (err) { $('iErr').textContent = err.message; }
};

/* ---- Biletlar tahlili ---- */
let curTicket = null, tQs = [], tCount = 0;
const realIssues = q => q.issues.filter(x => x !== 'tekshirilmagan');
async function loadTickets(open) {
  try {
    const d = await api('/admin/tickets');
    tCount = d.tickets.length;
    $('tSummary').textContent = `${d.total} ta savol, ${d.tickets.length} ta bilet (har biri ${d.ticketSize} ta).` +
      (d.leftover ? ` ${d.leftover} ta savol hech bir biletga kirmagan.` : '') + ` Kamchiligi bor savollar: ${d.issues} ta.`;
    $('tGrid').innerHTML = d.tickets.map(t => {
      const bad = t.noExpl + t.duplicates + t.badOptions + t.missingImage;
      const cls = bad ? 'fail' : t.verified === t.size ? 'pass' : '';
      const tip = `Tekshirilgan: ${t.verified}/${d.ticketSize}; izohsiz: ${t.noExpl}; takroriy: ${t.duplicates}; bir xil variant: ${t.badOptions}; rasmi yo'q: ${t.missingImage}; rasmli: ${t.images}\nMavzular: ${t.topics.map(([k, n]) => tname(k) + ' — ' + n).join(', ')}`;
      return `<button class="ticket ${cls}" style="font:inherit;cursor:pointer" data-t="${t.number}" title="${esc(tip)}"><b>${t.number}</b><small>${bad ? bad + ' kamchilik' : t.verified + '/' + t.size + ' ✓'}${t.size < d.ticketSize ? ' · to\'lmagan' : ''}</small></button>`;
    }).join('') + (d.leftover ? `<button class="ticket" style="font:inherit;cursor:pointer" data-t="0"><b>+${d.leftover}</b><small>biletsiz</small></button>` : '');
    if (open != null) showTicket(open);
  } catch (e) { toast(e.message); }
}
const tname = id => (TOPICS.find(t => t.id === id) || {}).title || id;
async function showTicket(n) {
  try {
    const d = await api('/admin/tickets/' + n);
    curTicket = n; tQs = d.questions;
    $('tTitle').textContent = n ? `${n}-bilet` : 'Biletga kirmagan savollar';
    ['tGrid', 'tHelp'].forEach(id => $(id).classList.add('hidden')); $('tDetail').classList.remove('hidden');
    $('tPrev').disabled = n <= 1; $('tNext').disabled = !n || n >= tCount;
    renderTicket(); window.scrollTo(0, 0);
  } catch (e) { toast(e.message); }
}
function closeTicket() {
  curTicket = null; $('tDetail').classList.add('hidden'); ['tGrid', 'tHelp'].forEach(id => $(id).classList.remove('hidden'));
}
$('tBack').onclick = closeTicket;
$('tPrev').onclick = () => curTicket > 1 && showTicket(curTicket - 1);
$('tNext').onclick = () => curTicket < tCount && showTicket(curTicket + 1);
function renderTicket() {
  const list = $('tOnlyBad').checked ? tQs.filter(q => realIssues(q).length) : tQs;
  regQs(tQs);
  $('tRows').innerHTML = list.length ? list.map(q => `<tr>
    <td>${q.id}</td>
    <td>${esc(q.question)}${q.image ? ' <span class="tag">rasm</span>' : ''}${q.audio ? ' <span class="tag">ovoz</span>' : ''}<br><small class="muted">${esc(tname(q.topic))}</small>
      ${q.image ? `<div class="qimg" style="max-width:260px;margin:6px 0">${renderImage(q.image)}</div>` : ''}
      <ol style="margin:6px 0 0;padding-left:20px;font-size:14px">${q.options.map((o, k) => `<li style="${k === q.correct ? 'color:var(--green);font-weight:600' : ''}">${esc(o)}${k === q.correct ? ' ✓' : ''}</li>`).join('')}</ol>
      ${q.explanation ? `<small class="muted">Izoh: ${esc(q.explanation)}</small>` : ''}
      ${q.audio ? `<audio controls preload="none" src="${esc(q.audio)}" style="display:block;width:100%;max-width:320px;margin-top:6px"></audio>` : ''}
      <div class="mbtns">${mediaBtns(q)}</div>
      <div class="ai-out muted" id="ai${q.id}" style="white-space:pre-wrap;font-size:14px"></div></td>
    <td>${q.issues.length ? q.issues.map(x => `<span class="tag" style="${x === 'tekshirilmagan' ? '' : 'color:var(--red)'}">${esc(x)}</span>`).join(' ') : '<span class="tag ok">kamchiliksiz</span>'}</td>
    <td style="white-space:nowrap"><button class="ghost" data-te="${q.id}">Tahrirlash</button> <button class="ghost" data-ai="${q.id}">AI tekshiruv</button></td></tr>`).join('')
    : '<tr><td colspan="4" class="muted">Bu biletda kamchiligi bor savol yo\'q.</td></tr>';
}
$('tOnlyBad').onchange = renderTicket;
$('tGrid').onclick = e => { const b = e.target.closest('[data-t]'); if (b) showTicket(+b.dataset.t); };
$('tRows').onclick = async e => {
  const b = e.target.closest('button'); if (!b) return;
  if (b.dataset.te) openEditor(tQs.find(q => q.id === +b.dataset.te));
  if (b.dataset.ai) {
    const out = $('ai' + b.dataset.ai); b.disabled = true; out.textContent = 'AI tekshirmoqda…';
    try {
      const d = await api(`/admin/questions/${b.dataset.ai}/ai-check`, { method: 'POST' });
      out.style.color = /^\W*XATO/i.test(d.text) ? 'var(--red)' : /^\W*TO.G.RI/i.test(d.text) ? 'var(--green)' : '';
      out.textContent = d.text;
    } catch (err) { out.textContent = err.message; }
    b.disabled = false;
  }
};

/* ---- Mavzular ---- */
let editT = null, delT = null;
const slug = v => v.toLowerCase().replace(/[ʻʼ'`‘’]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40);
async function loadTopics() {
  try {
    await refreshTopics();
    const last = TOPICS.length - 1;
    $('topicRows').innerHTML = TOPICS.length ? TOPICS.map((t, i) => `<tr>
      <td>${i + 1}</td>
      <td><b>${esc(t.title)}</b>${t.description ? `<br><small class="muted">${esc(t.description)}</small>` : ''}</td>
      <td><code>${esc(t.id)}</code></td>
      <td><span class="tag ${t.count ? 'ok' : ''}">${t.count} ta</span></td>
      <td style="white-space:nowrap"><button class="ghost" data-up="${i}" ${i === 0 ? 'disabled' : ''} aria-label="Yuqoriga">↑</button> <button class="ghost" data-down="${i}" ${i === last ? 'disabled' : ''} aria-label="Pastga">↓</button> <button class="ghost" data-tqs="${i}">Savollar</button> <button class="ghost" data-tedit="${i}">Tahrirlash</button> <button class="ghost" data-tdel="${i}" ${TOPICS.length < 2 ? 'disabled' : ''}>O'chirish</button></td></tr>`).join('')
      : `<tr><td colspan="5" class="muted">Hali mavzu yo'q. "Mavzu qo'shish" tugmasini bosing.</td></tr>`;
  } catch (err) { toast(err.message); }
}
function openTopic(t) {
  editT = t || null;
  $('topicTitle').textContent = t ? 'Mavzuni tahrirlash' : 'Yangi mavzu';
  $('tpTitle').value = t ? t.title : ''; $('tpDesc').value = t ? t.description || '' : '';
  $('tpId').value = t ? t.id : ''; $('tpId').disabled = !!t; $('tpId').dataset.auto = t ? '' : '1';
  $('tpErr').textContent = '';
  $('topicDlg').showModal(); $('tpTitle').focus();
}
$('addTopic').onclick = () => openTopic(null);
$('tpCancel').onclick = () => $('topicDlg').close();
$('tpTitle').oninput = () => { if ($('tpId').dataset.auto) $('tpId').value = slug($('tpTitle').value); };
$('tpId').oninput = () => { $('tpId').dataset.auto = ''; };
$('topicForm').onsubmit = async e => {
  e.preventDefault(); $('tpErr').textContent = '';
  const body = { title: $('tpTitle').value.trim(), description: $('tpDesc').value.trim(), id: slug($('tpId').value) };
  try {
    if (editT) await api('/admin/topics/' + encodeURIComponent(editT.id), { method: 'PUT', json: body });
    else await api('/admin/topics', { method: 'POST', json: body });
    $('topicDlg').close(); toast(editT ? 'Mavzu saqlandi' : "Mavzu qo'shildi"); loadTopics();
  } catch (err) { $('tpErr').textContent = err.message; }
};
$('topicRows').onclick = async e => {
  const b = e.target.closest('button'); if (!b || b.disabled) return;
  if (b.dataset.tqs) return openTopicQs(TOPICS[+b.dataset.tqs]);
  if (b.dataset.tedit) return openTopic(TOPICS[+b.dataset.tedit]);
  if (b.dataset.tdel) {
    delT = TOPICS[+b.dataset.tdel];
    $('tdTitle').textContent = `"${delT.title}" mavzusini o'chirish`;
    $('tdText').textContent = delT.count ? `Bu mavzuda ${delT.count} ta savol bor. Ular tanlangan mavzuga o'tkaziladi, keyin mavzu o'chiriladi.` : "Bu mavzuda savol yo'q. Mavzu o'chiriladi.";
    $('tdMoveBox').classList.toggle('hidden', !delT.count);
    $('tdMove').innerHTML = TOPICS.filter(t => t.id !== delT.id).map(t => `<option value="${esc(t.id)}">${esc(t.title)}</option>`).join('');
    $('tdErr').textContent = '';
    return $('topicDelDlg').showModal();
  }
  const i = +(b.dataset.up ?? b.dataset.down), j = b.dataset.up !== undefined ? i - 1 : i + 1;
  const ids = TOPICS.map(t => t.id); [ids[i], ids[j]] = [ids[j], ids[i]];
  try { await api('/admin/topics-order', { method: 'POST', json: { ids } }); loadTopics(); } catch (err) { toast(err.message); }
};
$('tdCancel').onclick = () => $('topicDelDlg').close();
$('topicDelForm').onsubmit = async e => {
  e.preventDefault(); $('tdErr').textContent = '';
  const q = delT.count ? '?moveTo=' + encodeURIComponent($('tdMove').value) : '';
  try {
    const d = await api('/admin/topics/' + encodeURIComponent(delT.id) + q, { method: 'DELETE' });
    $('topicDelDlg').close(); toast(d.moved ? `Mavzu o'chirildi, ${d.moved} ta savol o'tkazildi` : "Mavzu o'chirildi"); loadTopics();
  } catch (err) { $('tdErr').textContent = err.message; }
};

/* ---- Zaxira nusxalar ---- */
const kb = n => n > 1048576 ? (n / 1048576).toFixed(1) + ' MB' : Math.round(n / 1024) + ' KB';
const bkKind = n => n.includes('-qolda') ? 'qo\'lda' : n.includes('-kunlik') ? 'kunlik' : n.includes('-ochirishdan') ? 'o\'chirishdan oldin' : '';
async function loadBackups() {
  try {
    const d = await api('/admin/backups');
    $('bkInfo').innerHTML = (d.persistent ? '<b style="color:var(--ok)">✓ Ma\'lumotlar doimiy diskda saqlanmoqda.</b>' : '<b style="color:var(--warn)">Lokal rejim:</b> ma\'lumotlar loyiha papkasida.')
      + ` <span class="muted">Zaxiralar papkasi: <code>${esc(d.dir)}</code>. Oxirgi ${d.keep} ta nusxa saqlanadi.</span>`;
    $('bkRows').innerHTML = d.items.length ? d.items.map(b => `<tr><td><code>${esc(b.name)}</code> <span class="tag">${bkKind(b.name)}</span></td>
      <td>${new Date(b.at).toLocaleString('ru-RU')}</td><td>${kb(b.size)}</td>
      <td><button class="ghost" data-bk="${esc(b.name)}">Yuklab olish</button></td></tr>`).join('')
      : `<tr><td colspan="4" class="muted">Hali zaxira yo'q. "Hozir zaxira olish" tugmasini bosing.</td></tr>`;
  } catch (err) { toast(err.message); }
}
$('bkNow').onclick = async () => {
  $('bkNow').disabled = true;
  try { const d = await api('/admin/backups', { method: 'POST' }); toast('Zaxira olindi: ' + d.name); loadBackups(); }
  catch (err) { toast(err.message); }
  $('bkNow').disabled = false;
};
$('bkRows').onclick = async e => {
  const b = e.target.closest('[data-bk]'); if (!b) return;
  try {
    const r = await fetch('/api/admin/backups/' + encodeURIComponent(b.dataset.bk), { headers: { Authorization: 'Bearer ' + token } });
    if (r.status === 401) { logout(); throw new Error('Sessiya tugadi, qayta kiring'); }
    if (!r.ok) throw new Error('Yuklab bo\'lmadi');
    const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(await r.blob()), download: b.dataset.bk });
    document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  } catch (err) { toast(err.message); }
};

/* ---- Foydalanuvchilar ---- */
let uPage = 1, uT;
const dt = ms => ms ? new Date(ms).toLocaleString('ru-RU', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '—';
async function loadUsers() {
  try {
    const d = await api('/admin/users?' + new URLSearchParams({ page: uPage, q: $('uSearch').value.trim() }));
    const st = d.stats || {}, card = (c, icon, n, l) => `<div class="card3 adm-stat"><span class="ic ${c}">${SVG(icon)}</span><span><b>${n || 0}</b><small>${l}</small></span></div>`;
    $('uStats').innerHTML = card('c-indigo', "<circle cx='9' cy='8' r='4'/><path d='M2 21c1-4 3.8-6 7-6s6 2 7 6'/>", st.total, 'Jami foydalanuvchi')
      + card('c-mint', "<path d='M22 12h-4l-3 9L9 3l-3 9H2'/>", st.active24h, 'Oxirgi 24 soatda faol')
      + card('c-amber', "<path d='M12 5v14M5 12h14'/>", st.new24h, 'Oxirgi 24 soatda yangi');
    $('uInfo').innerHTML = d.bot ? "Telegram bot orqali kirgan foydalanuvchilar. Har birining progressi va yechgan testlari serverda saqlanadi."
      : '<b style="color:var(--warn)">Telegram bot ulanmagan.</b> Serverga <code>BOT_TOKEN</code>, <code>BOT_USERNAME</code> va <code>PUBLIC_URL</code> qo\'shing — shunda foydalanuvchilar bot orqali kira boshlaydi.';
    $('uRows').innerHTML = d.items.length ? d.items.map(u => `<tr>
      <td><b>${esc([u.first_name, u.last_name].filter(Boolean).join(' ') || '—')}</b>${u.premium_until > Date.now() ? ' <span class="tag ok">premium</span>' : ''}</td>
      <td>${u.username ? `<a href="https://t.me/${esc(u.username)}" target="_blank" rel="noopener">@${esc(u.username)}</a>` : ''}<br><small class="muted">ID ${u.tg_id}${u.bot_started ? ' · botda' : ''}</small></td>
      <td>${u.attempts}</td><td><small>${dt(u.last_seen_at)}</small></td><td><small>${dt(u.created_at)}</small></td></tr>`).join('')
      : `<tr><td colspan="5" class="muted">Hali foydalanuvchi yo'q.</td></tr>`;
    $('uPager').innerHTML = d.pages > 1 ? `<button class="btn secondary small" ${uPage <= 1 ? 'disabled' : ''} data-up="-1">Oldingi</button><span class="muted">${uPage} / ${d.pages}</span><button class="btn secondary small" ${uPage >= d.pages ? 'disabled' : ''} data-up="1">Keyingi</button>` : '';
  } catch (err) { toast(err.message); }
}
$('uSearch').oninput = () => { clearTimeout(uT); uT = setTimeout(() => { uPage = 1; loadUsers(); }, 300); };
$('uPager').onclick = e => { const b = e.target.closest('[data-up]'); if (b) { uPage += +b.dataset.up; loadUsers(); } };

/* ---- Mavzu ichidagi savollar ---- */
let curTopic = null, tqPage = 1, tqItems = [], tqT;
function openTopicQs(t) {
  curTopic = t; tqPage = 1; $('tqSearch').value = '';
  $('tqTitle').textContent = t.title;
  $('tpList').classList.add('hidden'); $('tpDetail').classList.remove('hidden');
  loadTopicQs(); window.scrollTo(0, 0);
}
function closeTopicQs() { curTopic = null; $('tpDetail').classList.add('hidden'); $('tpList').classList.remove('hidden'); }
async function loadTopicQs() {
  if (!curTopic) return;
  try {
    const d = await api('/admin/questions?' + new URLSearchParams({ page: tqPage, topic: curTopic.id, q: $('tqSearch').value.trim() }));
    tqItems = d.items; tqPage = d.page; regQs(tqItems);
    $('tqTitle').textContent = `${curTopic.title} — ${d.total} ta savol`;
    $('tqRows').innerHTML = tqItems.length ? tqItems.map(q => `<tr><td>${q.id}</td><td>${mediaCell(q)}</td>
      <td>${esc(q.question)}<br><small class="muted">To'g'ri: ${esc(q.options[q.correct])}</small><div class="mbtns">${mediaBtns(q)}</div></td>
      <td style="white-space:nowrap"><button class="ghost" data-qe="${q.id}">Tahrirlash</button></td></tr>`).join('')
      : `<tr><td colspan="4" class="muted">Bu mavzuda hali savol yo'q. "Shu mavzuga savol qo'shish" tugmasini bosing.</td></tr>`;
    $('tqPager').innerHTML = d.pages > 1 ? `<button class="btn secondary small" ${tqPage <= 1 ? 'disabled' : ''} data-tp="-1">Oldingi</button><span class="muted">${tqPage} / ${d.pages}</span><button class="btn secondary small" ${tqPage >= d.pages ? 'disabled' : ''} data-tp="1">Keyingi</button>` : '';
  } catch (err) { toast(err.message); }
}
$('tqBack').onclick = () => { closeTopicQs(); loadTopics(); };
$('tqAdd').onclick = () => curTopic && openEditor(null, curTopic.id);
$('tqSearch').oninput = () => { clearTimeout(tqT); tqT = setTimeout(() => { tqPage = 1; loadTopicQs(); }, 300); };
$('tqPager').onclick = e => { const b = e.target.closest('[data-tp]'); if (b) { tqPage += +b.dataset.tp; loadTopicQs(); } };
$('tqRows').onclick = e => { const b = e.target.closest('[data-qe]'); if (b) openEditor(tqItems.find(q => q.id === +b.dataset.qe)); };

/* ---- Rasm va ovozni tez biriktirish: Savollar, Mavzular va Biletlar tahlilidagi har bir savolda ---- */
const QREG = new Map();
function regQs(list) { list.forEach(q => QREG.set(q.id, q)); }
function mediaCell(q) {
  return `<div class="qmedia">${q.image ? `<span class="qthumb" title="Rasm">${renderImage(q.image)}</span>` : '<span class="qthumb empty" title="Rasm yo\'q">—</span>'}
    ${q.audio ? `<audio controls preload="none" src="${esc(q.audio)}"></audio>` : ''}</div>`;
}
function mediaBtns(q) {
  return `<button type="button" class="ghost" data-mimg="${q.id}">🖼 ${q.image ? 'Rasmni almashtirish' : 'Rasm qo\'yish'}</button>`
    + (q.image ? ` <button type="button" class="ghost" data-mimgdel="${q.id}">Rasmni olib tashlash</button>` : '')
    + ` <button type="button" class="ghost" data-maud="${q.id}">🔊 ${q.audio ? 'Ovozni almashtirish' : 'Ovoz qo\'yish'}</button>`
    + (q.audio ? ` <button type="button" class="ghost" data-mauddel="${q.id}">Ovozni olib tashlash</button>` : '');
}
// Qaysi bo'lim ochiq bo'lsa, o'sha ro'yxat yangilanadi
function refreshViews() {
  if (!$('panel').classList.contains('hidden')) load();
  if (!$('topicPanel').classList.contains('hidden')) curTopic ? loadTopicQs() : loadTopics();
  if (!$('ticketPanel').classList.contains('hidden')) loadTickets(curTicket);
}
async function saveMedia(id, patch) {
  const q = QREG.get(id); if (!q) return toast('Savol topilmadi, sahifani yangilang');
  const body = { topic: q.topic, question: q.question, options: q.options, correct: q.correct, explanation: q.explanation || '',
    image: q.image || '', audio: q.audio || '', verified: !!q.verified, ...patch };
  await api('/admin/questions/' + id, { method: 'PUT', json: body });
  Object.assign(q, patch); refreshViews();
}
let mediaFor = null;
document.addEventListener('click', async e => {
  const b = e.target.closest('[data-mimg],[data-maud],[data-mimgdel],[data-mauddel]'); if (!b) return;
  const id = +(b.dataset.mimg || b.dataset.maud || b.dataset.mimgdel || b.dataset.mauddel);
  if (b.dataset.mimg) { mediaFor = id; $('mImgFile').value = ''; return $('mImgFile').click(); }
  if (b.dataset.maud) { mediaFor = id; $('mAudFile').value = ''; return $('mAudFile').click(); }
  const what = b.dataset.mimgdel ? 'rasmini' : 'ovozini';
  if (!confirm(`${id}-savolning ${what} olib tashlaysizmi?`)) return;
  try { await saveMedia(id, b.dataset.mimgdel ? { image: '' } : { audio: '' }); toast(b.dataset.mimgdel ? 'Rasm olib tashlandi' : 'Ovoz olib tashlandi'); }
  catch (err) { toast(err.message); }
});
async function uploadMedia(input, path, field, okMsg) {
  const f = input.files[0], id = mediaFor; if (!f || !id) return;
  const fd = new FormData(); fd.append(field, f);
  toast('Yuklanmoqda…');
  try {
    const d = await api(path, { method: 'POST', body: fd });
    await saveMedia(id, field === 'image' ? { image: d.url } : { audio: d.url });
    toast(okMsg);
  } catch (err) { toast(err.message); }
  input.value = ''; mediaFor = null;
}
$('mImgFile').onchange = () => uploadMedia($('mImgFile'), '/admin/upload', 'image', 'Rasm qo\'yildi');
$('mAudFile').onchange = () => uploadMedia($('mAudFile'), '/admin/upload-audio', 'audio', 'Ovoz qo\'yildi');

/* ---- Planshet va telefonda jadval kartochkaga aylanganda har bir qiymat oldiga ustun nomi yoziladi ---- */
function labelCells(table) {
  const heads = [...table.querySelectorAll('thead th')].map(th => th.textContent.trim());
  table.querySelectorAll('tbody tr').forEach(tr => [...tr.children].forEach((td, i) => {
    const h = heads[i] || '';
    if (i === 0 || !h || td.hasAttribute('colspan') || td.querySelector('.qmedia, button, a.btn')) td.removeAttribute('data-label');
    else td.setAttribute('data-label', h);
  }));
}
document.querySelectorAll('.table-wrap table').forEach(t => {
  labelCells(t);
  new MutationObserver(() => labelCells(t)).observe(t.querySelector('tbody') || t, { childList: true });
});


/* ================= Statistika ================= */
const ST = { period: 'day', date: '', metric: 'visitors', page: 1, live: null, data: null };
const stPad = n => String(n).padStart(2, '0');
const tashkentToday = () => new Date(Date.now() + 5 * 3600000).toISOString().slice(0, 10);
const MODE_NAME = { ticket: 'Bilet', exam: 'Imtihon', topic: 'Mavzu', marathon: 'Barcha testlar', mistakes: 'Xatolar ustida', quiz: 'Viktorina' };
const MONTHS = ['yanvar', 'fevral', 'mart', 'aprel', 'may', 'iyun', 'iyul', 'avgust', 'sentabr', 'oktabr', 'noyabr', 'dekabr'];
const tm = ms => new Date(ms).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Tashkent' });
const dtT = ms => new Date(ms).toLocaleString('ru-RU', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Tashkent' });
const fmtN = n => (n || 0).toLocaleString('ru-RU');
function pageName(p) {
  p = String(p || '/').replace(/\/+$/, '') || '/';
  const m = p.split('/').filter(Boolean);
  const names = { '': 'Bosh sahifa', biletlar: 'Biletlar ro\'yxati', imtihon: 'Imtihon sahifasi', 'imtihon-boshlash': 'Imtihon (yechish)', marafon: 'Barcha testlar', 'marafon-yechish': 'Barcha testlar (yechish)', mavzular: 'Mavzular', belgilar: 'Yo\'l belgilari', qollanma: 'Qo\'llanma', xatolar: 'Xatolar ustida ishlash', viktorina: 'Viktorina', 'viktorina-boshlash': 'Viktorina (yechish)', tarif: 'Tariflar', instruktorlar: 'Instruktorlar' };
  if (m[0] === 'bilet' && m[1]) return `${m[1]}-bilet`;
  if (m[0] === 'mavzu' && m[1]) { const t = TOPICS.find(x => x.id === m[1]); return `Mavzu: ${t ? t.title : m[1]}`; }
  if (m[0] === 'bob' && m[1]) return `Qo'llanma: ${m[1]}-bob`;
  return names[m[0] || ''] || p;
}
const testName = (mode, ref) => mode === 'ticket' ? `${ref}-bilet` : mode === 'topic' ? `Mavzu: ${(TOPICS.find(x => x.id === ref) || {}).title || ref || '—'}` : (MODE_NAME[mode] || mode || 'Test');
const devIcon = t => t === 'Telefon' ? '📱' : t === 'Planshet' ? '📲' : '💻';
function evText(e) {
  let d = {}; try { d = e.detail ? JSON.parse(e.detail) : {}; } catch (x) {}
  if (e.kind === 'view') return `<span class="ev v">Ochdi</span> ${esc(pageName(e.path))}`;
  if (e.kind === 'start') return `<span class="ev s">Test boshladi</span> ${esc(testName(d.mode, d.ref))}${d.total ? ` · ${d.total} savol` : ''}`;
  if (e.kind === 'finish') return `<span class="ev ${d.passed ? 'ok' : 'bad'}">Test yakunladi</span> ${esc(testName(d.mode, d.ref))} — <b>${d.correct}/${d.total}</b>${d.passed ? ' · o\'tdi' : ' · o\'ta olmadi'}${d.seconds ? ` · ${Math.floor(d.seconds / 60)} daq ${d.seconds % 60} s` : ''}`;
  if (e.kind === 'voice') return `<span class="ev a">Ovozli tushuntirish</span> tingladi · ${esc(pageName(e.path))}`;
  if (e.kind === 'explain') return `<span class="ev a">Sharhni</span> ochdi · ${esc(pageName(e.path))}`;
  return esc(e.kind);
}
function stSyncInputs() {
  const p = ST.period;
  $('stDay').classList.toggle('hidden', p !== 'day'); $('stMonth').classList.toggle('hidden', p !== 'month'); $('stYear').classList.toggle('hidden', p !== 'year');
  const today = tashkentToday();
  if (!ST.date) ST.date = p === 'year' ? today.slice(0, 4) : p === 'month' ? today.slice(0, 7) : today;
  if (p === 'day') { $('stDay').value = ST.date; $('stDay').max = today; }
  if (p === 'month') { $('stMonth').value = ST.date; $('stMonth').max = today.slice(0, 7); }
  if (p === 'year') { const y = +today.slice(0, 4); $('stYear').innerHTML = Array.from({ length: 6 }, (_, i) => y - i).map(v => `<option ${String(v) === ST.date ? 'selected' : ''}>${v}</option>`).join(''); }
  document.querySelectorAll('#statPanel .seg [data-period]').forEach(b => b.classList.toggle('on', b.dataset.period === p));
}
function stShift(d) {
  const p = ST.period;
  if (p === 'day') { const t = new Date(ST.date + 'T00:00:00Z'); t.setUTCDate(t.getUTCDate() + d); ST.date = t.toISOString().slice(0, 10); }
  else if (p === 'month') { let [y, m] = ST.date.split('-').map(Number); m += d; if (m < 1) { m = 12; y--; } if (m > 12) { m = 1; y++; } ST.date = `${y}-${stPad(m)}`; }
  else ST.date = String(+ST.date + d);
  const today = tashkentToday(), lim = p === 'day' ? today : p === 'month' ? today.slice(0, 7) : today.slice(0, 4);
  if (ST.date > lim) ST.date = lim;
  ST.page = 1; stSyncInputs(); loadStats();
}
function barList(rows, total) {
  if (!rows || !rows.length) return '<p class="muted st-empty">Ma\'lumot yo\'q</p>';
  const max = Math.max(...rows.map(r => r.n)), sum = total || rows.reduce((a, r) => a + r.n, 0);
  return `<ul class="st-bars">${rows.map(r => `<li><span class="l">${esc(r.k === 'tg' ? 'Telegram ilova' : r.k === 'web' ? 'Sayt (brauzer)' : r.k || '—')}</span><span class="b"><i style="width:${Math.max(3, r.n / max * 100)}%"></i></span><span class="n">${fmtN(r.n)} <small>${Math.round(r.n / sum * 100)}%</small></span></li>`).join('')}</ul>`;
}
function drawChart() {
  const d = ST.data; if (!d) return;
  const m = ST.metric, rows = d.series, max = Math.max(1, ...rows.map(r => r[m]));
  const label = k => d.group === 'hour' ? k.slice(0, 2) : d.group === 'day' ? String(+k.slice(8)) : MONTHS[+k.slice(5) - 1].slice(0, 3);
  const full = k => d.group === 'hour' ? `${k}–${k.slice(0, 2)}:59` : d.group === 'day' ? `${+k.slice(8)} ${MONTHS[+k.slice(5, 7) - 1]}` : `${MONTHS[+k.slice(5) - 1]} ${k.slice(0, 4)}`;
  const unit = { visitors: 'odam', views: 'sahifa', tests: 'test' }[m];
  const step = max <= 5 ? 1 : Math.ceil(max / 4);
  const ticks = []; for (let v = 0; v <= max; v += step) ticks.push(v);
  $('stChart').innerHTML = `<div class="st-y">${ticks.reverse().map(v => `<span style="bottom:${v / max * 100}%">${fmtN(v)}</span>`).join('')}</div>
    <div class="st-cols" style="--n:${rows.length}">${rows.map(r => `<div class="c${r[m] ? '' : ' z'}" title="${esc(full(r.key))}: ${fmtN(r[m])} ${unit}"><i style="height:${r[m] / max * 100}%"><em>${r[m] ? fmtN(r[m]) : ''}</em></i><span>${esc(label(r.key))}</span></div>`).join('')}</div>`;
  $('stChartTitle').textContent = d.group === 'hour' ? 'Soatlar bo\'yicha' : d.group === 'day' ? 'Kunlar bo\'yicha' : 'Oylar bo\'yicha';
}
async function loadStats() {
  try {
    const q = new URLSearchParams({ period: ST.period, date: ST.date });
    const d = await api('/admin/stats?' + q); ST.data = d;
    const s = d.summary, card = (c, icon, n, l, sub) => `<div class="card3 adm-stat"><span class="ic ${c}">${SVG(icon)}</span><span><b>${n}</b><small>${l}</small>${sub ? `<em>${sub}</em>` : ''}</span></div>`;
    $('stCards').innerHTML =
      card('c-indigo', "<circle cx='9' cy='8' r='4'/><path d='M2 21c1-4 3.8-6 7-6s6 2 7 6'/><path d='M16 4a4 4 0 0 1 0 8M19 15c1.6 1 2.6 3 3 6'/>", fmtN(s.visitors), 'Kirgan odamlar', `${fmtN(s.new_visitors)} yangi · ${fmtN(Math.max(0, s.visitors - s.new_visitors))} qaytgan`)
      + card('c-mint', "<path d='M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z'/><circle cx='12' cy='12' r='3'/>", fmtN(s.views), 'Sahifa ochildi', s.visitors ? `odam boshiga ${(s.views / s.visitors).toFixed(1)}` : '')
      + card('c-amber', "<path d='M4 6h16v4a2 2 0 0 0 0 4v4H4v-4a2 2 0 0 0 0-4z'/><path d='M10 9v6'/>", fmtN(s.finished), 'Test yakunlandi', `${fmtN(s.started)} ta boshlangan`)
      + card('c-red', "<path d='M20 6L9 17l-5-5'/>", s.finished ? Math.round(s.passed / s.finished * 100) + '%' : '—', 'O\'tish darajasi', s.avg_pct != null ? `o'rtacha natija ${s.avg_pct}%` : '')
      + card('c-deep', "<path d='M21 4L3 11l6 2 2 6 3-4 5 4z'/>", fmtN(s.tg_users), 'Telegram orqali kirgan', '');
    drawChart();
    const tv = d.devices.dtype.reduce((a, r) => a + r.n, 0);
    $('stDtype').innerHTML = barList(d.devices.dtype.map(r => ({ ...r, k: `${devIcon(r.k)} ${r.k}` })), tv);
    $('stOs').innerHTML = barList(d.devices.os, tv);
    $('stBrowser').innerHTML = barList(d.devices.src, tv) + (d.devices.browser.some(r => r.k !== 'Telegram') ? '<h3 class="st-sub">Brauzerlar</h3>' + barList(d.devices.browser.filter(r => r.k !== 'Telegram'), 0) : '');
    $('stPages').innerHTML = d.pages.length ? `<table class="st-t"><thead><tr><th>Sahifa</th><th>Ochildi</th><th>Odam</th></tr></thead><tbody>${d.pages.map(p => `<tr><td>${esc(pageName(p.k))}</td><td>${fmtN(p.n)}</td><td>${fmtN(p.u)}</td></tr>`).join('')}</tbody></table>` : '<p class="muted st-empty">Ma\'lumot yo\'q</p>';
    $('stTests').innerHTML = d.tests.length ? `<table class="st-t"><thead><tr><th>Test</th><th>Yechildi</th><th>O'tdi</th></tr></thead><tbody>${d.tests.map(t => `<tr><td>${esc(testName(t.mode, t.ref))}</td><td>${fmtN(t.n)}</td><td>${fmtN(t.passed)} <small class="muted">(${Math.round((t.passed || 0) / t.n * 100)}%)</small></td></tr>`).join('')}</tbody></table>` : '<p class="muted st-empty">Bu davrda test yakunlanmagan</p>';
    loadVisitors();
  } catch (err) { toast(err.message); }
}
async function loadVisitors() {
  try {
    const d = await api('/admin/stats/visitors?' + new URLSearchParams({ period: ST.period, date: ST.date, page: ST.page }));
    $('stVisCount').textContent = `${fmtN(d.total)} ta qurilma`;
    $('stVisRows').innerHTML = d.items.length ? d.items.map(v => `<tr>
      <td><b>${v.name ? esc(v.name) : 'Mehmon'}</b>${v.username ? ` <small class="muted">@${esc(v.username)}</small>` : ''}<br><small class="muted">${v.is_new ? '<span class="tag ok">yangi</span>' : `birinchi marta: ${esc(v.first_day || '—')}`}</small></td>
      <td>${devIcon(v.dtype)} ${esc(v.dtype || '—')}<br><small class="muted">${esc(v.os || '')} · ${esc(v.browser || '')}${v.screen ? ' · ' + esc(v.screen) : ''}</small></td>
      <td><small>${ST.period === 'day' ? `${tm(v.first_at)} – ${tm(v.last_at)}` : `${dtT(v.first_at)}<br>${dtT(v.last_at)} · ${v.days} kun`}</small></td>
      <td>${fmtN(v.views)}</td><td>${fmtN(v.tests)}</td>
      <td><button class="btn secondary small" data-dev="${esc(v.device)}">Nima qildi</button></td></tr>`).join('')
      : `<tr><td colspan="6" class="muted">Bu davrda hech kim kirmagan.</td></tr>`;
    $('stVisPager').innerHTML = d.pages > 1 ? `<button class="btn secondary small" ${ST.page <= 1 ? 'disabled' : ''} data-sp="-1">Oldingi</button><span class="muted">${ST.page} / ${d.pages}</span><button class="btn secondary small" ${ST.page >= d.pages ? 'disabled' : ''} data-sp="1">Keyingi</button>` : '';
  } catch (err) { toast(err.message); }
}
async function openDevice(id) {
  try {
    const d = await api(`/admin/stats/device/${encodeURIComponent(id)}?` + new URLSearchParams({ period: ST.period, date: ST.date }));
    const last = d.days[0] || {};
    $('devTitle').textContent = `${devIcon(last.dtype)} ${last.dtype || 'Qurilma'} — ${last.os || ''}`;
    $('devInfo').innerHTML = `${esc(last.browser || '')}${last.screen ? ' · ekran ' + esc(last.screen) : ''} · birinchi marta: <b>${d.first.first_at ? dtT(d.first.first_at) : '—'}</b> · jami ${d.days.length} kun kirgan`;
    let prevDay = '';
    $('devFeed').innerHTML = d.events.length ? d.events.map(e => { const day = new Date(e.ts + 5 * 3600000).toISOString().slice(0, 10); const h = day !== prevDay ? `<li class="day">${esc(day)}</li>` : ''; prevDay = day; return `${h}<li><time>${tm(e.ts)}</time><span>${evText(e)}</span></li>`; }).join('') : '<li class="muted">Bu davrda harakat yo\'q</li>';
    $('devDlg').showModal();
  } catch (err) { toast(err.message); }
}
async function loadLive() {
  try {
    const d = await api('/admin/stats/live');
    $('stLive').querySelector('b').textContent = fmtN(d.online);
    $('stLive').classList.toggle('on', d.online > 0);
    $('stFeed').innerHTML = d.items.length ? d.items.map(e => `<li><time>${tm(e.ts)}</time><span>${evText(e)}</span><small class="muted">${devIcon(e.dtype)} ${esc(e.os || '')} · ${esc(e.browser || '')}</small></li>`).join('') : '<li class="muted">Hali harakat yo\'q</li>';
  } catch (err) { /* jim */ }
}
function statOpen() { stSyncInputs(); loadStats(); loadLive(); clearInterval(ST.live); ST.live = setInterval(() => { if (!document.hidden) loadLive(); }, 15000); }
function statClose() { clearInterval(ST.live); ST.live = null; }
document.querySelectorAll('#statPanel .seg [data-period]').forEach(b => b.onclick = () => { ST.period = b.dataset.period; ST.date = ''; ST.page = 1; stSyncInputs(); loadStats(); });
document.querySelectorAll('#stMetric [data-m]').forEach(b => b.onclick = () => { ST.metric = b.dataset.m; document.querySelectorAll('#stMetric [data-m]').forEach(x => x.classList.toggle('on', x === b)); drawChart(); });
$('stDay').onchange = e => { if (e.target.value) { ST.date = e.target.value; ST.page = 1; loadStats(); } };
$('stMonth').onchange = e => { if (e.target.value) { ST.date = e.target.value; ST.page = 1; loadStats(); } };
$('stYear').onchange = e => { ST.date = e.target.value; ST.page = 1; loadStats(); };
$('stPrev').onclick = () => stShift(-1); $('stNext').onclick = () => stShift(1);
$('stToday').onclick = () => { ST.date = ''; ST.page = 1; stSyncInputs(); loadStats(); };
$('stVisPager').onclick = e => { const b = e.target.closest('[data-sp]'); if (b) { ST.page += +b.dataset.sp; loadVisitors(); } };
$('stVisRows').onclick = e => { const b = e.target.closest('[data-dev]'); if (b) openDevice(b.dataset.dev); };
