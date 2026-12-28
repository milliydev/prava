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
  $('login').classList.add('hidden'); $('panel').classList.remove('hidden'); $('instrPanel').classList.add('hidden'); $('topicPanel').classList.add('hidden'); $('backupPanel').classList.add('hidden'); $('userPanel').classList.add('hidden'); $('ticketPanel').classList.add('hidden'); $('logoutBtn').classList.remove('hidden');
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
