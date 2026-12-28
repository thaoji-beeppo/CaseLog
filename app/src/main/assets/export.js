/* Export case: teks, PDF, Excel. Data vault TIDAK pernah ikut; vault hanya dipakai untuk mencari apa yang harus disensor. */
(function () {
  'use strict';
  const BLN = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
  const HID = '[disembunyikan]';
  const STATUS = { open: 'Open', progress: 'Proses', solved: 'Solved' };
  const p2 = n => String(n).padStart(2, '0');
  const parse = s => { const m = /^(\d{4})-(\d\d)-(\d\d)T(\d\d):(\d\d)/.exec(s || ''); return m ? new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]) : null; };
  const fmt = s => { const d = parse(s); return d ? `${d.getDate()} ${BLN[d.getMonth()]} ${d.getFullYear()}, ${p2(d.getHours())}:${p2(d.getMinutes())}` : ''; };
  function dur(a, b) {
    const x = parse(a), y = parse(b); if (!x || !y || y < x) return '';
    let m = Math.round((y - x) / 60000); const h = Math.floor(m / 1440); m -= h * 1440; const j = Math.floor(m / 60); m -= j * 60;
    return [h && h + ' hari', j && j + ' jam', m && m + ' menit'].filter(Boolean).join(' ') || '0 menit';
  }

  /* ---------- sensor ---------- */
  const reEsc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  function makeMask(vault) {
    const vals = [];
    (vault || []).forEach(v => [v.password, v.host, v.url].forEach(x => { x = (x || '').trim(); if (x.length >= 4) vals.push(x); }));
    vals.sort((a, b) => b.length - a.length);
    const known = vals.length ? new RegExp(vals.map(reEsc).join('|'), 'gi') : null;
    const val = `(?:"[^"\\n]*"|'[^'\\n]*'|[^\\s;,<]+)`;
    const kv = new RegExp(`((?:password|passwd|passphrase|pwd|pass|kata sandi|sandi|secret|token|api[_-]?key)["']?\\s*[:=]\\s*)${val}`, 'gi');
    return s => {
      s = String(s || '');
      if (known) s = s.replace(known, HID);
      return s
        .replace(/(<(\w*(?:password|passwd|pwd))\b[^>]*>)[^<]*(<\/\2>)/gi, `$1${HID}$3`)
        .replace(/(:\/\/[^\s:\/@]+:)[^\s@\/]+@/g, `$1${HID}@`)
        .replace(kv, `$1${HID}`)
        .replace(/(identified\s+by\s+)\S+/gi, `$1${HID}`)
        .replace(/((?:sqlcmd|bcp|isql)\b[^\n]*?\s-P\s*)\S+/g, `$1${HID}`)
        .replace(/\b(?:(?:25[0-5]|2[0-4]\d|1?\d?\d)\.){3}(?:25[0-5]|2[0-4]\d|1?\d?\d)\b/g, '[IP]');
    };
  }
  const FIELDS = ['title', 'client', 'system', 'reporter', 'pic', 'error', 'impact', 'cause', 'fix', 'query', 'prevent'];
  /* Salinan case yang siap keluar dari aplikasi. */
  function prepare(cases, vault, opt) {
    const m = opt.mask ? makeMask(vault) : s => String(s || '');
    const alias = {}; let n = 0;
    return cases.map(c => {
      const o = { no: c.no, env: c.env, sev: c.sev, status: c.status, at: c.at, solvedAt: c.solvedAt, photos: opt.photos ? c.photos || [] : [] };
      FIELDS.forEach(f => { o[f] = m(c[f]); });
      o.tags = (c.tags || []).map(m);
      o.log = (c.log || []).map(l => ({ at: l.at, text: m(l.text) }));
      if (opt.anon && c.client) {
        const k = c.client.toLowerCase();
        if (!alias[k]) alias[k] = 'Customer ' + String.fromCharCode(65 + (n++ % 26));
        const re = new RegExp(reEsc(c.client), 'gi');
        FIELDS.forEach(f => { o[f] = o[f].replace(re, alias[k]); });
        o.tags = o.tags.map(t => t.replace(re, alias[k]));
        o.log.forEach(l => { l.text = l.text.replace(re, alias[k]); });
        o.client = alias[k];
      }
      return o;
    });
  }
  const meta = c => [
    ['Customer', c.client], ['Sistem', [c.system, c.env].filter(Boolean).join(' / ')], ['Tingkat', c.sev], ['Status', STATUS[c.status]],
    ['Terjadi', fmt(c.at)], ['Selesai', fmt(c.solvedAt)], ['Durasi', dur(c.at, c.solvedAt)], ['Pelapor', c.reporter], ['PIC', c.pic]
  ].filter(x => x[1]);
  const sections = c => [
    ['Pesan error / gejala', c.error, 1], ['Dampak', c.impact], ['Penyebab', c.cause], ['Resolusi', c.fix],
    ['Query / command', c.query, 1], ['Pencegahan', c.prevent]
  ].filter(x => x[1] && x[1].trim());

  /* ---------- teks ---------- */
  function text(cases) {
    return cases.map(c => {
      const o = [`*[${c.no}] ${c.title}*`]; meta(c).forEach(([k, v]) => o.push(`${k}: ${v}`));
      sections(c).forEach(([k, v, code]) => o.push('', `*${k}*`, code ? '```' + v.trim() + '```' : v.trim()));
      if (c.log.length) { o.push('', '*Kronologi*'); c.log.forEach(l => o.push(`- ${fmt(l.at)}: ${l.text}`)); }
      if (c.tags.length) o.push('', 'Tag: ' + c.tags.join(', '));
      return o.join('\n');
    }).join('\n\n--------------------\n\n');
  }

  /* ---------- PDF ---------- */
  function pdf(cases, photos, heading) {
    const d = new window.jspdf.jsPDF({ unit: 'mm', format: 'a4', compress: true });
    [['R', 'normal'], ['B', 'bold'], ['M', 'mono']].forEach(([k, st]) => { d.addFileToVFS(k + '.ttf', window.PDF_FONTS[k]); d.addFont(k + '.ttf', 'DJ', st); });
    const L = 18, W = 174, BOT = 278; let y = 18;
    const font = (st, sz, col) => { d.setFont('DJ', st); d.setFontSize(sz); d.setTextColor(col || '#1B2B2B'); };
    const clean = s => String(s).replace(/\t/g, '    ').replace(/\r/g, '').replace(/[^\n\u0020-\u007e\u00a0-\u017f\u2010-\u2026\u2030\u20ac\u2122\u2190-\u2193\u21d2\u2212\u2260-\u2265\u2500-\u257f\u25cf\u2713\u2717]/gu, '');
    const need = h => { if (y + h > BOT) { d.addPage(); y = 18; } };
    const lines = (s, w) => { // potong juga token panjang tanpa spasi
      const out = []; clean(s).split('\n').forEach(l => { const r = d.splitTextToSize(l, w); (r.length ? r : ['']).forEach(x => out.push(x)); }); return out;
    };
    const para = (s, st, sz, lh, x, w, col) => { font(st, sz, col); lines(s, w || W).forEach(l => { need(lh); font(st, sz, col); d.text(l, x || L, y + lh * .72); y += lh; }); };
    const code = s => {
      font('mono', 8); const ls = lines(s.trim(), W - 8);
      ls.forEach((l, i) => {
        const top = i === 0 ? 2.5 : 0, bot = i === ls.length - 1 ? 2.5 : 0; need(4.2 + top + bot);
        d.setFillColor('#EDF1F0'); d.rect(L, y, W, 4.25 + top + bot, 'F'); y += top;
        font('mono', 8); d.text(l, L + 4, y + 3.1); y += 4.2 + bot;
      });
    };
    if (cases.length > 1) {
      para(heading || 'Log case', 'bold', 17, 8.5); para(`${cases.length} case, dibuat ${fmt(nowISO())}`, 'normal', 9, 5, L, W, '#5B6B6B'); y += 4;
      const cols = [[0, 24, 'No'], [25, 36, 'Terjadi'], [62, 74, 'Case'], [137, 20, 'Status'], [157, 17, 'Tingkat']];
      const head = () => { font('bold', 8, '#5B6B6B'); cols.forEach(k => d.text(k[2], L + k[0], y + 3.5)); y += 5.5; d.setDrawColor('#1B2B2B'); d.setLineWidth(.3); d.line(L, y, L + W, y); y += 1.5; };
      head();
      cases.forEach(c => {
        font('bold', 8.5); const t = lines(c.title, 72), h = Math.max(t.length * 4.2, 4.2) + (c.client ? 4 : 0) + 3;
        if (y + h > BOT) { d.addPage(); y = 18; head(); }
        font('normal', 8.5); d.text(c.no, L, y + 3.4); d.text(fmt(c.at), L + 25, y + 3.4, { maxWidth: 36 }); d.text(STATUS[c.status], L + 137, y + 3.4); d.text(c.sev || '', L + 157, y + 3.4);
        font('bold', 8.5); t.forEach((l, i) => d.text(l, L + 62, y + 3.4 + i * 4.2));
        if (c.client) { font('normal', 7.5, '#5B6B6B'); d.text(clean([c.client, c.system].filter(Boolean).join(' / ')), L + 62, y + 3.4 + t.length * 4.2, { maxWidth: 74 }); }
        y += h; d.setDrawColor('#D5DDDB'); d.setLineWidth(.15); d.line(L, y - 1.2, L + W, y - 1.2);
      });
      d.addPage(); y = 18;
    }
    cases.forEach((c, i) => {
      if (i) { d.addPage(); y = 18; }
      para(c.no, 'mono', 9, 5, L, W, '#0E5A5A'); para(c.title, 'bold', 15, 7.4); y += 2;
      const mt = meta(c); for (let k = 0; k < mt.length; k += 3) {
        const row = mt.slice(k, k + 3).map(([a, b]) => { font('bold', 9); return [a, lines(b, 54)]; });
        const h = 4.2 + Math.max(...row.map(r => r[1].length)) * 4.4 + 2; need(h);
        row.forEach(([a, b], q) => { font('normal', 7.5, '#5B6B6B'); d.text(a, L + q * 58, y + 3); font('bold', 9); b.forEach((l, z) => d.text(l, L + q * 58, y + 7.3 + z * 4.4)); }); y += h;
      }
      y += 1; d.setDrawColor('#1B2B2B'); d.setLineWidth(.3); d.line(L, y, L + W, y); y += 4;
      sections(c).forEach(([k, v, cd]) => { need(14); para(k, 'bold', 10, 6); if (cd) code(v); else para(v.trim(), 'normal', 9.5, 5); y += 4; });
      if (c.log.length) { need(14); para('Kronologi', 'bold', 10, 6); c.log.forEach(l => { need(5); font('mono', 8, '#0E5A5A'); d.text(fmt(l.at), L, y + 3.4); para(l.text, 'normal', 9.5, 5, L + 42, W - 42); }); y += 4; }
      if (c.tags.length) para('Tag: ' + c.tags.join(', '), 'normal', 8.5, 5, L, W, '#5B6B6B');
      const ph = c.photos.map(id => photos[id]).filter(Boolean);
      if (ph.length) {
        const place = (src, first) => {
          const g = d.getImageProperties(src); let w = Math.min(W, 150), h = w * g.height / g.width; if (h > 115) { w *= 115 / h; h = 115; }
          if (first) { need(8 + h); para('Lampiran foto', 'bold', 10, 7); } else need(h + 4);
          d.addImage(src, 'JPEG', L, y, w, h); y += h + 4;
        }; ph.forEach((s, q) => place(s, q === 0));
      }
    });
    const n = d.getNumberOfPages(); for (let i = 1; i <= n; i++) { d.setPage(i); font('normal', 7.5, '#5B6B6B'); d.text('CaseLog', L, 289); d.text(`${i} / ${n}`, L + W, 289, { align: 'right' }); }
    return d.output('datauristring').split('base64,')[1];
  }

  /* ---------- Excel (.xlsx asli, tanpa library besar) ---------- */
  function xlsx(cases) {
    const x = s => String(s).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, '').slice(0, 32000).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    const serial = s => { const d = parse(s); return d ? (Date.UTC(d.getFullYear(), d.getMonth(), d.getDate(), d.getHours(), d.getMinutes()) - Date.UTC(1899, 11, 30)) / 864e5 : null; };
    const cols = [['No', 13, c => c.no], ['Judul', 36, c => c.title], ['Customer', 18, c => c.client], ['Sistem', 16, c => c.system], ['Environment', 13, c => c.env], ['Tingkat', 11, c => c.sev], ['Status', 11, c => STATUS[c.status]],
      ['Terjadi', 17, c => serial(c.at)], ['Selesai', 17, c => serial(c.solvedAt)], ['Durasi', 18, c => dur(c.at, c.solvedAt)], ['Pelapor', 16, c => c.reporter], ['PIC', 16, c => c.pic],
      ['Pesan error', 45, c => c.error], ['Dampak', 30, c => c.impact], ['Penyebab', 40, c => c.cause], ['Resolusi', 45, c => c.fix], ['Query / command', 45, c => c.query], ['Pencegahan', 30, c => c.prevent],
      ['Kronologi', 45, c => c.log.map(l => `${fmt(l.at)}: ${l.text}`).join('\n')], ['Tag', 18, c => c.tags.join(', ')]];
    const col = i => String.fromCharCode(65 + i);
    const cell = (v, i, r, s) => v == null || v === '' ? `<c r="${col(i)}${r}" s="${s}"/>` : typeof v === 'number' ? `<c r="${col(i)}${r}" s="2"><v>${v}</v></c>` : `<c r="${col(i)}${r}" s="${s}" t="inlineStr"><is><t xml:space="preserve">${x(v)}</t></is></c>`;
    const last = col(cols.length - 1), H = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n', NS = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main', R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships', P = 'http://schemas.openxmlformats.org/package/2006/';
    const sheet = `${H}<worksheet xmlns="${NS}"><sheetViews><sheetView workbookViewId="0"><pane xSplit="2" ySplit="1" topLeftCell="C2" activePane="bottomRight" state="frozen"/></sheetView></sheetViews><cols>${cols.map((c, i) => `<col min="${i + 1}" max="${i + 1}" width="${c[1]}" customWidth="1"/>`).join('')}</cols><sheetData><row r="1">${cols.map((c, i) => cell(c[0], i, 1, 1)).join('')}</row>${cases.map((c, r) => `<row r="${r + 2}">${cols.map((k, i) => cell(k[2](c), i, r + 2, 3)).join('')}</row>`).join('')}</sheetData><autoFilter ref="A1:${last}${cases.length + 1}"/></worksheet>`;
    const styles = `${H}<styleSheet xmlns="${NS}"><numFmts count="1"><numFmt numFmtId="164" formatCode="dd/mm/yyyy\\ hh:mm"/></numFmts><fonts count="2"><font><sz val="10"/><name val="Calibri"/></font><font><b/><sz val="10"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font></fonts><fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF0E5A5A"/></patternFill></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf/></cellStyleXfs><cellXfs count="4"><xf/><xf fontId="1" fillId="2" applyFont="1" applyFill="1"/><xf numFmtId="164" applyNumberFormat="1" applyAlignment="1"><alignment vertical="top" horizontal="left"/></xf><xf applyAlignment="1"><alignment vertical="top" wrapText="1"/></xf></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`;
    const f = {
      '[Content_Types].xml': `${H}<Types xmlns="${P}content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>`,
      '_rels/.rels': `${H}<Relationships xmlns="${P}relationships"><Relationship Id="rId1" Type="${R}/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
      'xl/workbook.xml': `${H}<workbook xmlns="${NS}" xmlns:r="${R}"><sheets><sheet name="Log case" sheetId="1" r:id="rId1"/></sheets></workbook>`,
      'xl/_rels/workbook.xml.rels': `${H}<Relationships xmlns="${P}relationships"><Relationship Id="rId1" Type="${R}/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="${R}/styles" Target="styles.xml"/></Relationships>`,
      'xl/styles.xml': styles, 'xl/worksheets/sheet1.xml': sheet
    };
    const z = {}; Object.keys(f).forEach(k => { z[k] = window.fflate.strToU8(f[k]); });
    return u8b64(window.fflate.zipSync(z));
  }
  function u8b64(u) { let s = ''; for (let i = 0; i < u.length; i += 8192) s += String.fromCharCode.apply(null, u.subarray(i, i + 8192)); return btoa(s); }
  function nowISO(d) { d = d || new Date(); return `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}T${p2(d.getHours())}:${p2(d.getMinutes())}`; }
  window.CX = { STATUS, BLN, HID, parse, fmt, dur, makeMask, prepare, text, pdf, xlsx, nowISO };
})();
