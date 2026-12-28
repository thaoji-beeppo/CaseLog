'use strict';
const N = window.Native, $ = s => document.querySelector(s);
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
const { fmt, dur, parse, STATUS, BLN, nowISO } = CX;
const ENV = ['PROD', 'DRC', 'UAT', 'DEV'], SEV = ['Rendah', 'Sedang', 'Tinggi', 'Kritis'], VT = ['Server', 'Database', 'Aplikasi', 'VPN', 'Lainnya'], SYS = ['OPICS', 'GRIT', 'JasperReports', 'SQL Server'];
const LONG = [['error', 'Pesan error / gejala', 1], ['impact', 'Dampak'], ['cause', 'Penyebab'], ['fix', 'Resolusi'], ['query', 'Query / command', 1], ['prevent', 'Pencegahan']];
let newUser = '', db = null, tab = 'case', view = { n: 'list' }, form = null, dirty = false, sheet = null, filt = { q: '', st: '', client: '', system: '', from: '', to: '' }, vq = '', shown = {}, cust = null, hq = '', homeY = 0, scrollY = 0, tt; // cust: null = daftar customer, '*' = semua case, lainnya = kunci customer
const photoCache = {};

/* ---------- util ---------- */
function toast(m) { const t = $('#toast'); t.textContent = m; t.hidden = false; clearTimeout(tt); tt = setTimeout(() => { t.hidden = true; }, 3200); }
function busy(b, label, fn) { const o = b.textContent; b.disabled = true; b.textContent = label; setTimeout(() => { try { fn(); } finally { b.disabled = false; b.textContent = o; } }, 60); }
function commit(next) { // db di memori baru berubah kalau tulis ke disk berhasil
  if (N.write('db', JSON.stringify(next)) !== 'ok') { toast('Gagal menyimpan. Data belum berubah, coba lagi.'); return false; }
  db = next; return true;
}
const uniq = a => [...new Set(a.filter(Boolean))].sort((x, y) => x.localeCompare(y));
const clients = () => uniq([...db.cases, ...db.vault].map(x => x.client));
const NOC = 'Tanpa customer';
// "bank a" dan "Bank A" dianggap customer yang sama
const sameClient = v => { v = v.trim().replace(/\s+/g, ' '); return [...db.cases, ...db.vault].filter(x => x.id !== view.id).map(x => x.client).find(c => c && c.toLowerCase() === v.toLowerCase()) || v; };
const ckey = x => (x.client || '').toLowerCase();
function groups(l) {
  const m = new Map(); l.forEach(x => { const k = ckey(x); if (!m.has(k)) m.set(k, { k, name: x.client || NOC, items: [] }); m.get(k).items.push(x); });
  return [...m.values()].sort((a, b) => !a.k - !b.k || a.name.localeCompare(b.name));
}
const systems = () => [...new Set([...SYS, ...uniq(db.cases.map(c => c.system))])];
const byId = (l, id) => l.find(x => x.id === id);
function photo(id) { if (!photoCache[id]) { const r = N.read('p_' + id); photoCache[id] = r && r !== '!err' ? r : ''; } return photoCache[id]; }
const st = s => `<span class="st ${s}">${STATUS[s]}</span>`;

/* ---------- kunci ---------- */
function showLock(msg) {
  const s = JSON.parse(N.state()), L = $('#lock'); shown = {}; L.hidden = false; $('#app').inert = true; $('#sheetbg').inert = true; $('#view').hidden = true;
  if (document.activeElement) document.activeElement.blur();
  L.innerHTML = s.setup
    ? `<form data-f="unlock"><h1>CaseLog</h1><p>Masukkan PIN untuk membuka.</p><input name="pin" type="password" inputmode="numeric" autocomplete="off" aria-label="PIN" required><button class="btn full">Buka</button>${s.auth && s.authAvail ? '<button type="button" class="btn ghost full" data-a="authopen">Pakai sidik jari / kunci HP</button>' : ''}<button type="button" class="link" data-a="forgot">Lupa PIN?</button><div class="err" role="alert">${esc(msg)}</div></form>`
    : `<form data-f="setup"><h1>CaseLog</h1><p>Buat PIN minimal 6 angka. PIN ini mengunci semua case dan password. Kalau lupa, data cuma bisa balik dari file backup.</p><input name="user" autocomplete="off" autocapitalize="words" maxlength="40" placeholder="Nama kamu" aria-label="Nama kamu" required><input name="pin" type="password" inputmode="numeric" autocomplete="off" placeholder="PIN baru" minlength="6" required><input name="pin2" type="password" inputmode="numeric" autocomplete="off" placeholder="Ulangi PIN" required><button class="btn full">Mulai</button><div class="err" role="alert">${esc(msg)}</div></form>`;
}
const lockForm = h => { $('#lock').innerHTML = h; };
function forgotInfo() {
  lockForm(`<form><h1>Lupa PIN</h1><p>Sidik jari / kunci HP belum aktif di aplikasi ini, jadi PIN nggak bisa dibuat ulang. Data masih bisa balik kalau kamu punya file backup dan ingat password-nya:</p><ol><li>Pastikan file backup sudah tersimpan di luar CaseLog.</li><li>Uninstall lalu install lagi CaseLog. Ini menghapus data di HP.</li><li>Buat PIN baru.</li><li>Buka Pengaturan, pilih Pulihkan dari backup.</li></ol><p>Tanpa backup, data nggak bisa dibuka lagi. Jangan uninstall dulu kalau masih mau coba ingat PIN-nya.</p><button type="button" class="btn full" data-a="relock">Kembali</button></form>`);
}
function newPinForm() {
  lockForm(`<form data-f="newpin"><h1>PIN baru</h1><p>Minimal 6 angka. Semua case dan password tetap ada.</p><input name="pin" type="password" inputmode="numeric" autocomplete="off" placeholder="PIN baru" aria-label="PIN baru" required><input name="pin2" type="password" inputmode="numeric" autocomplete="off" placeholder="Ulangi PIN" aria-label="Ulangi PIN" required><button class="btn full">Simpan PIN</button><button type="button" class="btn ghost full" data-a="relock">Batal</button><div class="err" role="alert"></div></form>`);
}
const lockErr = m => { const e = $('#lock .err'); if (e) e.textContent = m; };
function opened() {
  if (!db) {
    const r = N.read('db');
    if (r === '!err') { N.lock(); showLock('Data tidak bisa dibaca. Jangan hapus aplikasi, siapkan file backup.'); return; }
    db = r ? JSON.parse(r) : { v: 1, user: newUser, cases: [], vault: [], lastBackup: '' };
    if (!r && newUser) commit(db);
  }
  $('#lock').hidden = true; $('#lock').innerHTML = ''; $('#app').hidden = false; $('#app').inert = false; $('#sheetbg').inert = false;
  if (view.n !== 'form' && view.n !== 'vform') render();
  incoming();
  if (!db.user && view.n === 'list' && !sheet) A.setuser(); // pengguna versi lama belum punya nama
}
function incoming() {
  if (view.n === 'form' || view.n === 'vform') { return; } // jangan timpa form yang belum disimpan; diambil setelah form ditutup
  const t = N.takeShared(); if (!t) return;
  closeSheet(); tab = 'case'; openForm(null, { error: t, title: t.trim().split('\n')[0].slice(0, 90) }); dirty = true;
}
window.__native = (type, d) => {
  if (type === 'lock') showLock('');
  else if (type === 'shared') { if ($('#lock').hidden) { if (view.n === 'form' || view.n === 'vform') toast('Teks kiriman dibuka setelah form ini selesai.'); incoming(); } }
  else if (type === 'saved') toast(d === 'ok' ? 'File tersimpan.' : 'File gagal disimpan.');
  else if (type === 'authOn') { toast(d === 'ok' ? 'Sidik jari / kunci HP aktif.' : 'Gagal diaktifkan. PIN tetap dipakai.'); render(); }
  else if (type === 'authReset') { if (d === 'ok') newPinForm(); else if (d === 'err') lockErr('Kunci HP tidak bisa dipakai. Coba lagi, atau masukkan PIN.'); }
  else if (type === 'authOpen') { if (d === 'ok') opened(); else if (d === 'err') lockErr('Tidak bisa pakai kunci HP. Masukkan PIN.'); }
};
window.__back = () => {
  if (!$('#lock').hidden) return 'exit';
  if (!$('#view').hidden) { $('#view').hidden = true; return 'ok'; }
  if (sheet) { closeSheet(); return 'ok'; }
  if (view.n !== 'list') { leave(); return 'ok'; }
  if (tab !== 'case') { tab = 'case'; render(); return 'ok'; }
  if (cust !== null) { A.home(); return 'ok'; }
  return 'exit';
};
function leave() {
  if ((view.n === 'form' || view.n === 'vform') && dirty) { confirmSheet('Buang perubahan?', 'Isian yang belum disimpan akan hilang.', 'Buang', () => { dirty = false; leave(); }); return; }
  if (view.n === 'form' && view.id) view = { n: 'detail', id: view.id }; else view = { n: 'list' };
  form = null; dirty = false; render(); if (view.n === 'list') $('#main').scrollTop = scrollY; incoming();
}

/* ---------- daftar ---------- */
function filtered() {
  return db.cases.filter(c => {
    if (cust && cust !== '*' && ckey(c) !== cust || filt.st && c.status !== filt.st || filt.client && c.client !== filt.client || filt.system && c.system !== filt.system) return false;
    const d = c.at.slice(0, 10); if (filt.from && d < filt.from || filt.to && d > filt.to) return false;
    return match(c, filt.q);
  }).sort(byDate);
}
function row(c, inCust) {
  const d = parse(c.at), low = c.at.slice(11, 16);
  return `<button class="case" data-a="open" data-id="${c.id}"><span class="when"><b>${d.getDate()}</b><i>${low}</i></span><span class="grow"><span class="t">${esc(c.title)}</span><span class="sub" style="display:block">${esc([inCust ? c.no : c.client, c.system, c.env].filter(Boolean).join(' / ')) || c.no}</span>${st(c.status)}</span></button>`;
}
const custName = () => cust === '*' ? 'Semua case' : (db.cases.find(c => ckey(c) === cust) || {}).client || NOC;
const byDate = (a, b) => b.at.localeCompare(a.at);
const match = (c, q) => { const h = [c.no, c.title, c.client, c.system, c.env, c.reporter, c.pic, c.error, c.impact, c.cause, c.fix, c.query, c.prevent, (c.tags || []).join(' '), (c.log || []).map(l => l.text).join(' '), fmt(c.at)].join(' ').toLowerCase(); return q.toLowerCase().split(/\s+/).filter(Boolean).every(x => h.includes(x)); };
/* halaman depan: customer, lalu case-nya di bawah */
function homeHTML() {
  if (!db.cases.length) return '<div class="empty"><b>Belum ada case</b>Catat issue pertama lewat tombol Case baru, atau bagikan teks error dari WhatsApp ke CaseLog.</div>';
  const g = groups(db.cases.filter(c => match(c, hq)));
  if (!g.length) return '<div class="empty"><b>Nggak ketemu</b>Coba kata lain.</div>';
  return g.map(x => {
    const l = x.items.sort(byDate), n = l.filter(c => c.status !== 'solved').length, top = hq ? l : l.slice(0, 4);
    return `<section class="grp"><button class="gh gt" data-a="cust" data-k="${esc(x.k)}"><span class="grow"><b>${esc(x.name)}</b><span class="sub">${l.length} case${n ? `, <span class="live">${n} belum selesai</span>` : ', semua solved'}</span></span><span class="go" aria-hidden="true">&#8250;</span></button>
    ${top.map(c => `<button class="mini" data-a="open" data-id="${c.id}"><span class="dot ${c.status}"></span><span class="grow">${esc(c.title)}<span class="vh">, ${STATUS[c.status]}</span></span></button>`).join('')}${l.length > top.length ? `<button class="mini more" data-a="cust" data-k="${esc(x.k)}">${l.length - top.length} case lainnya</button>` : ''}</section>`;
  }).join('') + (hq ? '' : `<button class="set" style="margin-top:28px;border-top:1px solid var(--line)" data-a="cust" data-k="*"><span class="grow">Semua case per tanggal<span class="hint">${db.cases.length} case dari semua customer</span></span><span class="go" aria-hidden="true">&#8250;</span></button>`);
}
function listHTML() {
  const l = filtered(); let m = '', h = '';
  if (!l.length) return db.cases.length ? '<div class="empty"><b>Nggak ketemu</b>Coba kata lain atau hapus filternya.</div>' : '<div class="empty"><b>Belum ada case</b>Catat issue pertama lewat tombol Case baru, atau bagikan teks error dari WhatsApp ke CaseLog.</div>';
  l.forEach(c => {
    const d = parse(c.at), k = `${BLN[d.getMonth()]} ${d.getFullYear()}`; if (k !== m) { m = k; h += `<div class="month">${k}</div>`; }
    h += row(c, cust !== '*');
  }); return h;
}
const inCust = () => db.cases.filter(c => cust === '*' || ckey(c) === cust);
const nfilt = () => ['client', 'system', 'from', 'to'].filter(k => filt[k]).length;
function clearFilt() { filt = { q: '', st: '', client: '', system: '', from: '', to: '' }; }
function render() {
  const M = $('#main'), full = view.n !== 'list'; $('#nav').hidden = full; $('#fab').hidden = full || tab === 'set'; $('#fab').textContent = tab === 'vault' ? 'Akses baru' : 'Case baru';
  $('#nav').innerHTML = [['case', 'Case'], ['vault', 'Vault'], ['set', 'Pengaturan']].map(([k, t]) => `<button data-a="tab" data-k="${k}" class="${tab === k ? 'on' : ''}"${tab === k ? ' aria-current="page"' : ''}>${t}</button>`).join('');
  if (view.n === 'detail') return detail(M); if (view.n === 'form') return formView(M); if (view.n === 'vform') return vformView(M);
  if (tab === 'case' && cust && cust !== '*' && !db.cases.some(c => ckey(c) === cust)) cust = null;
  if (tab === 'case' && cust === null) {
    M.innerHTML = `<div class="top"><button class="who" data-a="setuser" aria-label="Ganti nama"><span class="ava" aria-hidden="true">${esc((db.user || '?').trim()[0].toUpperCase())}</span><span class="grow"><span class="sub">Login sebagai</span><h1>${esc(db.user || 'Isi nama kamu')}</h1></span></button><input id="hq" type="search" placeholder="Cari customer, error, solusi" aria-label="Cari customer atau case" value="${esc(hq)}"></div><div id="list">${homeHTML()}</div>`;
  } else if (tab === 'case') {
    M.innerHTML = `<div class="top"><button class="txt" style="margin:-8px 0 0 -10px" data-a="home">Semua customer</button><div class="row sp"><h1 class="grow" style="overflow-wrap:anywhere">${esc(custName())}</h1><button class="txt" data-a="exportlist"${db.cases.length ? '' : ' hidden'}>Export</button></div>
    <div class="row" style="margin:8px 0 10px"><input id="q" type="search" placeholder="Cari error, customer, solusi" aria-label="Cari case" value="${esc(filt.q)}"><button class="btn" data-a="filter">Filter${nfilt() ? ' ' + nfilt() : ''}</button></div>
    <div class="chips">${[['', 'Semua'], ...Object.entries(STATUS)].map(([k, t]) => `<button class="chip ${filt.st === k ? 'on' : ''}" data-a="st" data-k="${k}">${t} ${k ? inCust().filter(c => c.status === k).length : inCust().length}</button>`).join('')}</div></div><div id="list">${listHTML()}</div>`;
  } else if (tab === 'vault') {
    M.innerHTML = `<div class="top"><h1>Vault</h1><p class="hint" style="margin:2px 0 8px">IP, user, dan password. Nggak pernah ikut export case.</p><input id="vq" type="search" placeholder="Cari server atau customer" aria-label="Cari vault" value="${esc(vq)}"></div><div id="list">${vaultHTML()}</div>`;
  } else settings(M);
}
/* ---------- detail ---------- */
function detail(M) {
  const c = byId(db.cases, view.id); if (!c) { view = { n: 'list' }; return render(); }
  const mt = [['Terjadi', fmt(c.at)], ['Selesai', fmt(c.solvedAt) || 'Belum'], ['Durasi', dur(c.at, c.solvedAt)], ['Tingkat', c.sev], ['Customer', c.client], ['Sistem', [c.system, c.env].filter(Boolean).join(' / ')], ['Pelapor', c.reporter], ['PIC', c.pic]].filter(x => x[1]);
  M.innerHTML = `<div class="top row sp"><button class="txt" style="margin-left:-10px" data-a="back">Kembali</button><div class="row"><button class="txt" data-a="edit">Edit</button><button class="btn pri" data-a="exportone">Export</button></div></div>
  <div class="row sp"><span class="no">${c.no}</span>${st(c.status)}</div><h1 style="margin-top:4px;overflow-wrap:anywhere">${esc(c.title)}</h1>
  <div class="meta">${mt.map(([k, v]) => `<div><span>${k}</span>${esc(v)}</div>`).join('')}</div>
  ${c.status !== 'solved' ? '<button class="btn full" style="margin-top:16px" data-a="solve">Tandai solved</button>' : ''}
  ${LONG.filter(([k]) => (c[k] || '').trim()).map(([k, t, code]) => `<div class="row sp" style="margin-top:18px"><h2 style="margin:0">${t}</h2><button class="txt" data-a="copyf" data-k="${k}">Salin</button></div><div class="${code ? 'code' : 'body'}">${esc(c[k])}</div>`).join('')}
  <div class="row sp" style="margin-top:18px"><h2 style="margin:0">Kronologi</h2><button class="txt" data-a="addlog">Tambah</button></div>
  ${(c.log || []).map(l => `<div class="logi"><time>${fmt(l.at)}</time><p>${esc(l.text)}</p></div>`).join('') || '<p class="hint" style="margin:0">Catat urutan kejadian dan tindakan di sini.</p>'}
  ${(c.photos || []).length ? `<h2>Foto</h2><div class="ph">${c.photos.map(p => `<div><button data-a="photo" data-id="${p}" style="width:100%;height:100%"><img src="${esc(photo(p))}" alt="Lampiran"></button></div>`).join('')}</div>` : ''}
  ${(c.tags || []).length ? `<h2>Tag</h2><div class="body">${esc(c.tags.join(', '))}</div>` : ''}
  <button class="btn danger full" style="margin-top:32px" data-a="delcase">Hapus case</button>`;
}
/* ---------- form case ---------- */
function openForm(c, pre) {
  scrollY = $('#main').scrollTop; view = { n: 'form', id: c && c.id };
  form = c ? JSON.parse(JSON.stringify(c)) : Object.assign({ title: '', client: filt.client || (cust && cust !== '*' ? custName() : ''), system: '', env: 'PROD', sev: 'Sedang', status: 'open', at: nowISO(), solvedAt: '', reporter: '', pic: db.user || '', error: '', impact: '', cause: '', fix: '', query: '', prevent: '', tags: [], log: [], photos: [] }, pre);
  form.newPhotos = {}; dirty = false; render(); $('#main').scrollTop = 0;
}
const inp = (k, t, ex = '') => `<label class="f"><span>${t}</span><input data-k="${k}" value="${esc(form[k])}" autocomplete="off" ${ex}></label>`;
const seg = (k, o) => `<div class="seg" role="group">${o.map(([v, t]) => `<button type="button" data-a="seg" data-k="${k}" data-v="${v}" class="${form[k] === v ? 'on' : ''}" aria-pressed="${form[k] === v}">${t}</button>`).join('')}</div>`;
const sug = (k, l) => l.length ? `<div class="chips">${l.map(v => `<button type="button" class="chip sm" data-a="sug" data-k="${k}" data-v="${esc(v)}">${esc(v)}</button>`).join('')}</div>` : '';
const formTop = (t) => `<div class="top row sp"><button class="txt" style="margin-left:-10px" data-a="back">Batal</button><b>${t}</b><button class="btn pri" data-a="save">Simpan</button></div>`;
function formView(M) {
  M.innerHTML = `${formTop(view.id ? 'Edit case' : 'Case baru')}
  ${inp('title', 'Judul issue', 'maxlength="160" placeholder="Contoh: Job EOD OPICS gagal"')}
  <div class="f" style="margin-top:16px"><span class="lab">Status</span>${seg('status', Object.entries(STATUS))}</div>
  ${inp('at', 'Kapan terjadi', 'type="datetime-local"')}
  <div id="solvedbox"${form.status === 'solved' ? '' : ' hidden'}>${inp('solvedAt', 'Kapan selesai', 'type="datetime-local"')}</div>
  ${inp('client', 'Customer')}${sug('client', clients())}${inp('system', 'Sistem')}${sug('system', systems())}
  <div class="f" style="margin-top:16px"><span class="lab">Environment</span>${seg('env', ENV.map(x => [x, x]))}</div>
  <div class="f" style="margin-top:16px"><span class="lab">Tingkat</span>${seg('sev', SEV.map(x => [x, x]))}</div>
  ${LONG.map(([k, t, code]) => `<label class="f"><span>${t}</span><textarea data-k="${k}" class="${code ? 'mono' : ''}" rows="${k === 'fix' ? 5 : 3}"${code ? ' spellcheck="false" autocapitalize="off"' : ''}>${esc(form[k])}</textarea></label>`).join('')}
  <div class="two">${inp('reporter', 'Pelapor')}${inp('pic', 'PIC')}</div>
  <label class="f"><span>Tag, pisahkan dengan koma</span><input data-k="tagstr" value="${esc(form.tagstr != null ? form.tagstr : (form.tags || []).join(', '))}" autocapitalize="off"></label>
  <h2>Foto</h2><div class="ph" id="fph">${photosHTML()}</div><button type="button" class="btn full" style="margin-top:10px" data-a="pick">Tambah foto</button><input type="file" id="pf" accept="image/*" multiple hidden>
  ${(form.log || []).length ? `<h2>Kronologi</h2>${form.log.map((l, i) => `<div class="logi"><time>${fmt(l.at)}</time><p>${esc(l.text)}</p><button type="button" class="txt" data-a="dellog" data-i="${i}">Hapus</button></div>`).join('')}` : ''}`;
}
const photosHTML = () => form.photos.map(p => `<div><img src="${esc(form.newPhotos[p] || photo(p))}" alt="Lampiran"><button type="button" class="x" data-a="delph" data-id="${p}" aria-label="Hapus foto"><span>&#10005;</span></button></div>`).join('');
function nextNo() { const y = new Date().getFullYear(), p = `CL-${y}-`, n = Math.max(db.seq && db.seq.y === y ? db.seq.n : 0, ...db.cases.filter(c => c.no.startsWith(p)).map(c => +c.no.slice(p.length) || 0)) + 1; return { no: p + String(n).padStart(3, '0'), seq: { y, n } }; }
function saveCase() {
  const f = form; f.title = f.title.trim();
  if (!f.title) { toast('Judul issue belum diisi.'); $('[data-k=title]').focus(); return; }
  if (!parse(f.at)) { toast('Tanggal kejadian belum diisi.'); return; }
  if (f.status !== 'solved') f.solvedAt = ''; else if (!parse(f.solvedAt)) { toast('Kapan selesai belum diisi.'); return; } else if (f.solvedAt < f.at) { toast('Waktu selesai lebih awal dari waktu kejadian.'); return; }
  if (f.tagstr != null) f.tags = uniq(f.tagstr.split(',').map(s => s.trim()));
  f.client = sameClient(f.client); f.system = f.system.trim();
  const np = f.newPhotos, old = view.id ? byId(db.cases, view.id).photos || [] : [], c = Object.assign({}, f); delete c.newPhotos; delete c.tagstr;
  for (const id of c.photos) if (np[id] && N.write('p_' + id, np[id]) !== 'ok') { toast('Foto gagal disimpan. Coba lagi.'); return; }
  const next = Object.assign({}, db); c.updated = nowISO();
  if (view.id) next.cases = db.cases.map(x => x.id === view.id ? c : x); else { const n = nextNo(); c.id = uid(); c.no = n.no; next.seq = n.seq; next.cases = [...db.cases, c]; }
  if (!commit(next)) return;
  old.filter(p => !c.photos.includes(p)).forEach(p => { N.remove('p_' + p); delete photoCache[p]; });
  view = { n: 'detail', id: c.id }; form = null; dirty = false; render(); $('#main').scrollTop = 0; toast(`${c.no} tersimpan.`); incoming();
}
async function addPhotos(files) {
  const target = form; let bad = 0;
  for (const f of files) {
    try {
      const url = await new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = no; r.readAsDataURL(f); });
      const im = await new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = no; i.src = url; });
      const k = Math.min(1, 1800 / Math.max(im.naturalWidth, im.naturalHeight)), cv = document.createElement('canvas'); cv.width = Math.round(im.naturalWidth * k); cv.height = Math.round(im.naturalHeight * k);
      const g = cv.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, cv.width, cv.height); g.drawImage(im, 0, 0, cv.width, cv.height);
      const id = uid(); target.newPhotos[id] = cv.toDataURL('image/jpeg', .82); target.photos.push(id); dirty = true;
    } catch (e) { bad++; }
  }
  if (form === target && $('#fph')) $('#fph').innerHTML = photosHTML(); if (bad) toast(`${bad} foto tidak bisa dibuka.`);
}
/* ---------- vault ---------- */
function vaultHTML() {
  const q = vq.toLowerCase(), l = db.vault.filter(v => [v.name, v.client, v.type, v.host, v.user, v.url, v.note].join(' ').toLowerCase().includes(q)).sort((a, b) => (a.client || '').localeCompare(b.client || '') || a.name.localeCompare(b.name));
  if (!l.length) return db.vault.length ? '<div class="empty"><b>Nggak ketemu</b>Coba kata lain.</div>' : '<div class="empty"><b>Vault masih kosong</b>Simpan IP dan password server di sini.</div>';
  const card = v => `<div class="v"><div class="row sp"><div class="grow"><b style="overflow-wrap:anywhere">${esc(v.name)}</b><div class="sub">${esc([v.type, v.env].filter(Boolean).join(' / '))}</div></div><button class="txt" data-a="vedit" data-id="${v.id}">Edit</button></div>
  ${[['host', 'IP / host', v.host + (v.port ? ':' + v.port : '')], ['user', 'User', v.user], ['password', 'Password', v.password], ['url', 'URL / DB', v.url]].filter(x => x[2]).map(([k, t, x]) => `<div class="kv"><span>${t}</span><code>${k === 'password' && !shown[v.id] ? '••••••••' : esc(x)}</code>${k === 'password' ? `<button class="txt" data-a="peek" data-id="${v.id}">${shown[v.id] ? 'Tutup' : 'Lihat'}</button>` : ''}<button class="txt" data-a="vcopy" data-id="${v.id}" data-k="${k}" aria-label="Salin ${t}">Salin</button></div>`).join('')}
  ${v.note ? `<div class="body hint" style="border-top:1px solid var(--line);padding-top:8px">${esc(v.note)}</div>` : ''}</div>`;
  return groups(l).map(g => `<section class="grp"><div class="gh gt"><b>${esc(g.name)}</b><span class="sub">${g.items.length} akses</span></div>${g.items.map(card).join('')}</section>`).join('');
}
function openV(v) { scrollY = $('#main').scrollTop; view = { n: 'vform', id: v && v.id }; form = Object.assign({ name: '', client: '', type: 'Server', env: 'PROD', host: '', port: '', user: '', password: '', url: '', note: '' }, v); dirty = false; render(); $('#main').scrollTop = 0; }
function vformView(M) {
  const off = 'autocapitalize="off" spellcheck="false"';
  M.innerHTML = `${formTop(view.id ? 'Edit akses' : 'Akses baru')}${inp('name', 'Nama', 'placeholder="Contoh: Server OPICS PROD"')}
  <div class="f" style="margin-top:16px"><span class="lab">Jenis</span><div class="chips wrap">${VT.map(t => `<button type="button" class="chip ${form.type === t ? 'on' : ''}" data-a="vtype" data-v="${t}">${t}</button>`).join('')}</div></div>
  <div class="f" style="margin-top:16px"><span class="lab">Environment</span>${seg('env', ENV.map(x => [x, x]))}</div>${inp('client', 'Customer')}${sug('client', clients())}
  <div class="two" style="grid-template-columns:2fr 1fr">${inp('host', 'IP / host', off)}${inp('port', 'Port', 'inputmode="numeric"')}</div>${inp('user', 'User', off)}
  <label class="f"><span>Password</span><div class="row"><input id="pw" data-k="password" type="password" value="${esc(form.password)}" autocomplete="off" ${off}><button type="button" class="txt" data-a="pwshow">Lihat</button></div></label>
  ${inp('url', 'URL / nama database', off)}<label class="f"><span>Catatan</span><textarea data-k="note">${esc(form.note)}</textarea></label>
  ${view.id ? '<button class="btn danger full" style="margin-top:28px" data-a="delv">Hapus akses</button>' : ''}`;
}
function saveV() {
  const f = Object.assign({}, form); ['name', 'client', 'host', 'port', 'user', 'url'].forEach(k => { f[k] = f[k].trim(); });
  if (!f.name) { toast('Nama belum diisi.'); return; } f.client = sameClient(f.client);
  const next = Object.assign({}, db); if (view.id) next.vault = db.vault.map(x => x.id === view.id ? f : x); else { f.id = uid(); next.vault = [...db.vault, f]; }
  if (commit(next)) { dirty = false; leave(); toast('Akses tersimpan.'); }
}
/* ---------- pengaturan ---------- */
function settings(M) {
  const s = JSON.parse(N.state());
  M.innerHTML = `<div class="top"><h1>Pengaturan</h1></div><h2>Akun</h2><button class="set" data-a="setuser"><span class="grow">Nama<span class="hint">${esc(db.user || 'Belum diisi')}</span></span></button><h2>Keamanan</h2>
  <label class="set"><span class="grow">Sidik jari / kunci HP<span class="hint">${s.authAvail ? 'Buka tanpa ketik PIN, dan bisa bikin PIN baru kalau lupa.' : 'Pasang kunci layar di HP dulu.'}</span></span><input type="checkbox" id="auth" style="width:24px;height:24px;min-height:0;accent-color:var(--acc)" ${s.auth ? 'checked' : ''} ${s.authAvail || s.auth ? '' : 'disabled'}></label>
  <label class="set"><span class="grow">Kunci otomatis<span class="hint">Setelah aplikasi ditinggal.</span></span><select id="al" style="width:auto">${[[0, 'Langsung'], [1, '1 menit'], [2, '2 menit'], [5, '5 menit'], [15, '15 menit']].map(([v, t]) => `<option value="${v}" ${s.autolock === v ? 'selected' : ''}>${t}</option>`).join('')}</select></label>
  <button class="set" data-a="chpin">Ganti PIN</button><button class="set" data-a="locknow">Kunci sekarang</button>
  <h2>Backup</h2><button class="set" data-a="backup"><span class="grow">Buat backup<span class="hint">${db.lastBackup ? 'Terakhir dibuat ' + fmt(db.lastBackup) : 'Belum pernah. HP hilang berarti data hilang.'}</span></span></button><button class="set" data-a="restore">Pulihkan dari backup</button><input type="file" id="rf" hidden>
  <p class="hint" style="margin-top:20px">CaseLog v${esc(s.ver)}. Tanpa izin internet, semua data ada di HP ini.</p>`;
}
/* ---------- sheet ---------- */
function openSheet(kind, html) { sheet = kind; $('#sheet').innerHTML = html; $('#sheetbg').hidden = false; $('#sheet').scrollTop = 0; }
function closeSheet() { sheet = null; $('#sheetbg').hidden = true; $('#sheet').innerHTML = ''; cfn = null; }
let cfn = null;
function confirmSheet(t, m, ok, fn) { openSheet('confirm', `<h1>${esc(t)}</h1><p>${esc(m)}</p><div class="two"><button class="btn" data-a="closesheet">Batal</button><button class="btn danger" data-a="yes">${esc(ok)}</button></div>`); cfn = fn; }
function filterSheet() {
  const sel = (k, t, l) => `<label class="f"><span>${t}</span><select data-fk="${k}"><option value="">Semua</option>${l.map(v => `<option ${filt[k] === v ? 'selected' : ''}>${esc(v)}</option>`).join('')}</select></label>`;
  openSheet('filter', `<h1>Filter</h1>${cust === '*' ? sel('client', 'Customer', uniq(db.cases.map(c => c.client))) : ''}${sel('system', 'Sistem', uniq(inCust().map(c => c.system)))}<div class="two"><label class="f"><span>Dari tanggal</span><input type="date" data-fk="from" value="${filt.from}"></label><label class="f"><span>Sampai</span><input type="date" data-fk="to" value="${filt.to}"></label></div><div class="two" style="margin-top:20px"><button class="btn" data-a="clearf">Hapus filter</button><button class="btn pri" data-a="closesheet">Lihat hasil</button></div>`);
}
let ex = null;
function exportSheet(list) {
  if (!list.length) return toast('Nggak ada case yang bisa di-export.');
  ex = { list, fmt: list.length > 1 ? 'xlsx' : 'pdf', mask: true, anon: false, photos: false }; drawExport();
}
const prepared = () => CX.prepare(ex.list, db.vault, ex);
function drawExport() {
  const np = ex.list.reduce((n, c) => n + (c.photos || []).length, 0), t = CX.text(prepared()), sw = (k, l, h) => `<label class="sw"><input type="checkbox" data-ek="${k}" ${ex[k] ? 'checked' : ''}><span>${l}<small>${h}</small></span></label>`;
  openSheet('export', `<h1>${ex.list.length > 1 ? 'Export ' + ex.list.length + ' case' : 'Export ' + ex.list[0].no}</h1><div class="seg" style="margin:14px 0 6px">${[['pdf', 'PDF'], ['xlsx', 'Excel'], ['text', 'Teks']].map(([k, l]) => `<button data-a="exfmt" data-k="${k}" class="${ex.fmt === k ? 'on' : ''}">${l}</button>`).join('')}</div>
  ${sw('mask', 'Sembunyikan IP dan password', 'Yang ketulis di isi case diganti jadi [IP] atau [disembunyikan].')}${sw('anon', 'Samarkan nama customer', 'Jadi Customer A, Customer B, dan seterusnya.')}${np && ex.fmt === 'pdf' ? sw('photos', `Sertakan ${np} foto`, 'Isi foto nggak ikut disensor, cek dulu.') : ''}
  <h2>Cek isinya sebelum dikirim</h2><div class="code prev">${esc(t.length > 6000 ? t.slice(0, 6000) + '\n...' : t)}</div>
  <div class="two" style="margin-top:16px"><button class="btn" data-a="exsave">Simpan ke HP</button><button class="btn pri" data-a="exshare">Bagikan</button></div>`);
}
function doExport(b, share) {
  busy(b, 'Menyiapkan', () => {
    try {
      const l = prepared(), one = l.length === 1, day = nowISO().slice(0, 10), name = one ? `${l[0].no} ${l[0].title}`.replace(/[^A-Za-z0-9 _-]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 70) : `Log case ${l.every(c => c.client && c.client === l[0].client) ? l[0].client.replace(/[^A-Za-z0-9 _-]+/g, ' ').trim().slice(0, 40) + ' ' : ''}${day}`;
      let data, mime, ext;
      if (ex.fmt === 'text') { const t = CX.text(l); if (share) { N.shareText(name, t); closeSheet(); return; } data = b64text(t); mime = 'text/plain'; ext = '.txt'; }
      else if (ex.fmt === 'pdf') { const ph = {}; l.forEach(c => c.photos.forEach(p => { ph[p] = photo(p); })); data = CX.pdf(l, ph, 'Log case'); mime = 'application/pdf'; ext = '.pdf'; }
      else { data = CX.xlsx(l); mime = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'; ext = '.xlsx'; }
      if (share) { if (N.shareFile(name + ext, mime, data) !== 'ok') throw 0; } else N.saveFile(name + ext, mime, data);
      closeSheet();
    } catch (e) { toast('Export gagal. Coba format lain.'); }
  });
}
const b64text = t => { const u = new TextEncoder().encode(t); let s = ''; u.forEach(x => { s += String.fromCharCode(x); }); return btoa(s); };
const pwForm = (f, title, msg, fields, ok) => openSheet(f, `<form data-f="${f}"><h1>${title}</h1><p>${msg}</p>${fields.map(([n, l, num]) => `<label class="f"><span>${l}</span><input name="${n}" type="password" autocomplete="off" ${num ? 'inputmode="numeric"' : ''} required></label>`).join('')}<div class="hint" role="alert" id="ferr" style="color:var(--open);min-height:22px;margin-top:8px"></div><div class="two"><button type="button" class="btn" data-a="closesheet">Batal</button><button class="btn pri" id="fok">${ok}</button></div></form>`);
const ferr = m => { const e = $('#ferr'); if (e) e.textContent = m; };
let rdata = '';
const FORMS = {
  newpin(f, b) { if (!/^\d{6,}$/.test(f.pin.value)) return lockErr('PIN minimal 6 angka.'); if (f.pin.value !== f.pin2.value) return lockErr('Kedua PIN belum sama.'); busy(b, 'Menyimpan', () => { if (N.resetPin(f.pin.value) !== 'ok') return lockErr('Waktu verifikasi habis. Tekan Batal, lalu ulangi.'); opened(); toast('PIN baru sudah aktif.'); }); },
  setuser(f) { const u = f.user.value.trim(); if (!u) return ferr('Nama belum diisi.'); if (commit(Object.assign({}, db, { user: u }))) { closeSheet(); render(); } },
  setup(f, b) { newUser = f.user.value.trim(); if (!newUser) return lockErr('Nama belum diisi.'); if (!/^\d{6,}$/.test(f.pin.value)) return lockErr('PIN minimal 6 angka.'); if (f.pin.value !== f.pin2.value) return lockErr('Kedua PIN belum sama.'); busy(b, 'Menyiapkan', () => { N.setup(f.pin.value) === 'ok' ? opened() : lockErr('Gagal membuat kunci. Coba lagi.'); }); },
  unlock(f, b) { busy(b, 'Membuka', () => { const r = N.unlock(f.pin.value); if (r === 'ok') return opened(); f.pin.value = ''; const w = JSON.parse(N.state()).wait; lockErr(r === 'keystore' ? 'Kunci di HP ini rusak. Data harus dipulihkan dari backup.' : w ? `Terlalu banyak salah. Coba lagi ${w} detik lagi.` : 'PIN salah.'); }); },
  chpin(f, b) { if (!/^\d{6,}$/.test(f.a.value)) return ferr('PIN baru minimal 6 angka.'); if (f.a.value !== f.b.value) return ferr('Kedua PIN baru belum sama.'); busy(b, 'Mengganti', () => { const r = N.changePin(f.old.value, f.a.value); if (r === 'ok') { closeSheet(); toast('PIN sudah diganti.'); } else ferr(r === 'wait' ? 'Terlalu banyak salah. Tunggu sebentar.' : 'PIN lama salah.'); }); },
  backup(f, b) {
    if (f.a.value.length < 10) return ferr('Password backup minimal 10 karakter.'); if (f.a.value !== f.b.value) return ferr('Kedua password belum sama.');
    busy(b, 'Membuat', () => {
      const ph = {}; for (const c of db.cases) for (const p of c.photos || []) { const d = photo(p); if (!d) return ferr(`Foto di ${c.no} tidak bisa dibaca, backup dibatalkan.`); ph[p] = d; }
      const r = N.backupMake(f.a.value, JSON.stringify({ db, photos: ph })); if (r === '!err') return ferr('Backup gagal dibuat.');
      N.saveFile(`CaseLog backup ${nowISO().slice(0, 10)}.caselog`, 'application/octet-stream', r); commit(Object.assign({}, db, { lastBackup: nowISO() })); closeSheet(); render();
    });
  },
  restore(f, b) {
    busy(b, 'Membuka', () => {
      const r = N.backupOpen(f.pw.value, rdata); let o; try { o = r !== '!err' && JSON.parse(r); } catch (e) { o = null; }
      if (!o || !o.db || !Array.isArray(o.db.cases) || !Array.isArray(o.db.vault)) return ferr('Password salah atau file bukan backup CaseLog.');
      confirmSheet('Gabungkan backup ini?', `Isi: ${o.db.cases.length} case dan ${o.db.vault.length} akses. Data yang sama diganti versi backup, data lain di HP tetap ada.`, 'Gabungkan', () => {
        for (const [id, d] of Object.entries(o.photos || {})) if (!/^[a-z0-9]{1,40}$/.test(id) || !/^data:image\/jpeg;base64,/.test(d) || N.write('p_' + id, d) !== 'ok') return toast('Foto gagal dipulihkan, data tidak diubah.');
        const mg = (a, z) => [...a.filter(x => !z.some(y => y.id === x.id)), ...z], next = Object.assign({}, db, { cases: mg(db.cases, o.db.cases), vault: mg(db.vault, o.db.vault), user: db.user || o.db.user || '' });
        Object.keys(o.photos || {}).forEach(k => delete photoCache[k]); if (commit(next)) { tab = 'case'; render(); toast('Backup sudah digabungkan.'); }
      }); rdata = '';
    });
  }
};
/* ---------- aksi ---------- */
const A = {
  tab(b) { if (tab === 'case' && b.dataset.k === 'case' && cust !== null) return A.home(); tab = b.dataset.k; shown = {}; render(); $('#main').scrollTop = 0; }, add() { tab === 'vault' ? openV(null) : openForm(null); },
  open(b) { scrollY = $('#main').scrollTop; view = { n: 'detail', id: b.dataset.id }; render(); $('#main').scrollTop = 0; }, back: leave, edit() { openForm(byId(db.cases, view.id)); },
  save() { view.n === 'form' ? saveCase() : saveV(); }, st(b) { filt.st = b.dataset.k; render(); }, filter: filterSheet, closesheet: closeSheet, clearf() { ['client', 'system', 'from', 'to'].forEach(k => { filt[k] = ''; }); closeSheet(); render(); },
  yes() { const f = cfn; closeSheet(); f && f(); }, authopen() { N.authOpen(); }, forgot() { const s = JSON.parse(N.state()); s.auth && s.authAvail ? N.authReset() : forgotInfo(); }, relock() { N.lock(); showLock(''); }, locknow() { N.lock(); showLock(''); },
  seg(b) { form[b.dataset.k] = b.dataset.v; dirty = true; b.parentNode.querySelectorAll('button').forEach(x => { x.classList.toggle('on', x === b); x.setAttribute('aria-pressed', x === b); }); if (b.dataset.k === 'status') { const s = $('#solvedbox'); s.hidden = b.dataset.v !== 'solved'; if (!s.hidden && !form.solvedAt) { form.solvedAt = nowISO(); $('[data-k=solvedAt]').value = form.solvedAt; } } },
  sug(b) { form[b.dataset.k] = b.dataset.v; dirty = true; $(`input[data-k=${b.dataset.k}]`).value = b.dataset.v; }, vtype(b) { form.type = b.dataset.v; dirty = true; b.parentNode.querySelectorAll('button').forEach(x => x.classList.toggle('on', x === b)); },
  pick() { $('#pf').click(); }, delph(b) { form.photos = form.photos.filter(p => p !== b.dataset.id); dirty = true; $('#fph').innerHTML = photosHTML(); }, dellog(b) { form.log.splice(+b.dataset.i, 1); dirty = true; b.closest('.logi').remove(); const y = $('#main').scrollTop; formView($('#main')); $('#main').scrollTop = y; },
  solve() { openForm(byId(db.cases, view.id)); form.status = 'solved'; form.solvedAt = nowISO(); dirty = true; render(); $('[data-k=fix]').scrollIntoView({ block: 'center' }); $('[data-k=fix]').focus(); toast('Isi resolusinya, lalu Simpan.'); },
  addlog() { openSheet('log', `<h1>Tambah kronologi</h1><label class="f"><span>Waktu</span><input id="la" type="datetime-local" value="${nowISO()}"></label><label class="f"><span>Kejadian atau tindakan</span><textarea id="lt"></textarea></label><div class="two" style="margin-top:16px"><button class="btn" data-a="closesheet">Batal</button><button class="btn pri" data-a="savelog">Tambah</button></div>`); $('#lt').focus(); },
  savelog() { const at = $('#la').value, text = $('#lt').value.trim(); if (!parse(at) || !text) return toast('Waktu dan isinya harus diisi.'); if (commit(Object.assign({}, db, { cases: db.cases.map(c => c.id === view.id ? Object.assign({}, c, { log: [...(c.log || []), { at, text }].sort((a, b) => a.at.localeCompare(b.at)) }) : c) }))) { closeSheet(); render(); } },
  copyf(b) { N.copy(byId(db.cases, view.id)[b.dataset.k], false); toast('Tersalin.'); }, photo(b) { $('#view').innerHTML = `<img src="${esc(photo(b.dataset.id))}" alt="Foto lampiran">`; $('#view').hidden = false; }, closeview() { $('#view').hidden = true; },
  delcase() { const c = byId(db.cases, view.id); confirmSheet(`Hapus ${c.no}?`, 'Case dan fotonya hilang permanen.', 'Hapus', () => { if (commit(Object.assign({}, db, { cases: db.cases.filter(x => x.id !== c.id) }))) { (c.photos || []).forEach(p => N.remove('p_' + p)); view = { n: 'list' }; render(); toast('Case dihapus.'); } }); },
  exportone() { exportSheet([byId(db.cases, view.id)]); }, exportlist() { exportSheet(filtered()); }, setuser() { openSheet('setuser', `<form data-f="setuser"><h1>Nama kamu</h1><p>Tampil di halaman depan dan otomatis jadi PIC di case baru.</p><input name="user" value="${esc(db.user || '')}" maxlength="40" autocomplete="off" autocapitalize="words" aria-label="Nama kamu" required><div class="hint" role="alert" id="ferr" style="color:var(--open);min-height:22px;margin-top:8px"></div><div class="two"><button type="button" class="btn" data-a="closesheet">Nanti</button><button class="btn pri">Simpan</button></div></form>`); }, home() { cust = null; clearFilt(); render(); $('#main').scrollTop = homeY; }, cust(b) { homeY = $('#main').scrollTop; clearFilt(); cust = b.dataset.k; render(); $('#main').scrollTop = 0; }, exfmt(b) { ex.fmt = b.dataset.k; if (ex.fmt !== 'pdf') ex.photos = false; drawExport(); }, exsave(b) { doExport(b, false); }, exshare(b) { doExport(b, true); },
  vedit(b) { openV(byId(db.vault, b.dataset.id)); }, peek(b) { shown[b.dataset.id] = !shown[b.dataset.id]; $('#list').innerHTML = vaultHTML(); }, vcopy(b) { const v = byId(db.vault, b.dataset.id); N.copy(v[b.dataset.k], b.dataset.k === 'password'); toast(b.dataset.k === 'password' ? 'Tersalin. Clipboard dikosongkan 45 detik lagi.' : 'Tersalin.'); },
  pwshow(b) { const p = $('#pw'), s = p.type === 'password'; p.type = s ? 'text' : 'password'; b.textContent = s ? 'Tutup' : 'Lihat'; },
  delv() { confirmSheet('Hapus akses ini?', 'IP dan password-nya hilang permanen.', 'Hapus', () => { if (commit(Object.assign({}, db, { vault: db.vault.filter(x => x.id !== view.id) }))) { dirty = false; leave(); toast('Akses dihapus.'); } }); },
  chpin() { pwForm('chpin', 'Ganti PIN', 'PIN baru minimal 6 angka.', [['old', 'PIN lama', 1], ['a', 'PIN baru', 1], ['b', 'Ulangi PIN baru', 1]], 'Ganti'); },
  backup() { pwForm('backup', 'Buat backup', 'File berisi semua case, foto, dan vault, dikunci password ini. Password lupa berarti backup nggak bisa dibuka.', [['a', 'Password backup'], ['b', 'Ulangi password']], 'Buat backup'); }, restore() { $('#rf').click(); }
};
document.addEventListener('click', e => { if (e.target.id === 'sheetbg') return closeSheet(); const b = e.target.closest('[data-a]'); if (b && A[b.dataset.a]) A[b.dataset.a](b); });
document.addEventListener('submit', e => { e.preventDefault(); const f = e.target, b = f.querySelector('button:not([type=button])'); if (!b.disabled) FORMS[f.dataset.f](f, b); });
document.addEventListener('input', e => {
  const t = e.target, k = t.dataset.k; if (k && form) { form[k] = t.value; dirty = true; }
  if (t.id === 'q') { filt.q = t.value; $('#list').innerHTML = listHTML(); } if (t.id === 'hq') { hq = t.value; $('#list').innerHTML = homeHTML(); } if (t.id === 'vq') { vq = t.value; $('#list').innerHTML = vaultHTML(); }
});
document.addEventListener('change', e => {
  const t = e.target; if (t.dataset.fk) { filt[t.dataset.fk] = t.value; render(); } if (t.dataset.ek) { ex[t.dataset.ek] = t.checked; const y = $('#sheet').scrollTop; drawExport(); $('#sheet').scrollTop = y; }
  if (t.id === 'pf') { addPhotos([...t.files]); t.value = ''; } if (t.id === 'al') N.setAutolock(+t.value); if (t.id === 'auth') { if (t.checked) { t.checked = false; N.authOn(); } else { N.authOff(); toast('Sidik jari / kunci HP dimatikan.'); } }
  if (t.id === 'rf' && t.files[0]) { const r = new FileReader(); r.onload = () => { rdata = String(r.result).split('base64,')[1] || ''; pwForm('restore', 'Pulihkan backup', 'Masukkan password yang dipakai saat backup dibuat.', [['pw', 'Password backup']], 'Buka'); }; r.readAsDataURL(t.files[0]); t.value = ''; }
});
showLock('');
{ const s = JSON.parse(N.state()); if (s.setup && s.auth && s.authAvail) N.authOpen(); }
