/* DriveOS — spreadsheet importers.
   Reads the school's existing Google Sheets / Excel files (via SheetJS) and turns them into one
   clean import payload for the import_batch() database function. Runs in the browser and in Node (tests).
   Nothing here talks to the database. */
(function (root) {
'use strict';
const XL = () => root.XLSX || (typeof require === 'function' ? require('xlsx') : null);

// ---------- small helpers ----------
const S = (v) => (v === null || v === undefined) ? '' : String(v).replace(/\s+/g, ' ').trim();
const title = (s) => S(s).toLowerCase().replace(/(^|[\s\-.]|\bmc|\bo')([a-z])/g, (m, a, b) => a + b.toUpperCase());
const ymd = (v) => {
  if (v instanceof Date && !isNaN(v)) { const d = new Date(v.getTime() + 12 * 3600e3); return d.toISOString().slice(0, 10); }
  const s = S(v); let m;
  if ((m = s.match(/^(\d{4})-(\d{2})-(\d{2})/))) return `${m[1]}-${m[2]}-${m[3]}`;
  if ((m = s.match(/^(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{2,4})$/))) { const y = m[3].length === 2 ? '20' + m[3] : m[3]; return `${y}-${m[1].padStart(2, '0')}-${m[2].padStart(2, '0')}`; }
  return null;
};
// "1230" / 1230 / "8:00a" / "4:30p" / "200p" / "6:30 PM" -> "HH:MM" (24h). Bare numbers 100-659 are read as PM.
function hm(v) {
  if (v instanceof Date && !isNaN(v)) return String(v.getUTCHours()).padStart(2, '0') + ':' + String(v.getUTCMinutes()).padStart(2, '0');
  let s = S(v).toLowerCase().replace(/\s+/g, ''); if (!s) return null;
  if (/^0?\.\d+$/.test(s)) { const mins = Math.round(parseFloat(s) * 1440); return String(Math.floor(mins / 60)).padStart(2, '0') + ':' + String(mins % 60).padStart(2, '0'); }
  const m = s.match(/^(\d{1,2}):?(\d{2})?(?:\.0)?(a|p|am|pm)?$/) || s.match(/^(\d{1,2})(\d{2})(?:\.0)?(a|p|am|pm)?$/);
  if (!m) return null;
  let h = +m[1], mi = +(m[2] || 0); const ap = m[3];
  if (h > 23 || mi > 59) return null;
  if (ap) { if (ap[0] === 'p' && h < 12) h += 12; if (ap[0] === 'a' && h === 12) h = 0; }
  else if (h >= 1 && h <= 6) h += 12;            // "130", "430" in these sheets are afternoon times
  return String(h).padStart(2, '0') + ':' + String(mi).padStart(2, '0');
}
const addMin = (t, n) => { const [h, m] = t.split(':').map(Number); const x = h * 60 + m + n; return String(Math.floor(x / 60) % 24).padStart(2, '0') + ':' + String(x % 60).padStart(2, '0'); };
const truthy = (v) => v === true || /^(true|x|yes|y|✓|✔)$/i.test(S(v));
const num = (v) => { const n = typeof v === 'number' ? v : parseFloat(S(v)); return isFinite(n) ? n : null; };
const cell = (ws, ref) => { const c = ws[ref]; return c ? (c.t === 'd' ? c.v : c.v) : null; };
const col = (n) => { let s = ''; n++; while (n) { const r = (n - 1) % 26; s = String.fromCharCode(65 + r) + s; n = Math.floor((n - 1) / 26); } return s; };
const cleanFirst = (f) => S(f).split(/-{2,}|\(|\/|"/)[0].trim();
const key = (last, first) => (S(last) + '|' + cleanFirst(first)).toLowerCase().replace(/[^a-z|]/g, '');
const NICK = { gus:'augustus', charlie:'charles', chuck:'charles', will:'william', bill:'william', liam:'william', bob:'robert', rob:'robert', bobby:'robert', jim:'james', jimmy:'james', mike:'michael', matt:'matthew', nick:'nicholas', alex:'alexander', sam:'samuel', ben:'benjamin', jake:'jacob', joe:'joseph', tom:'thomas', chris:'christopher', kate:'katherine', katie:'katherine', liz:'elizabeth', beth:'elizabeth', abby:'abigail', maddie:'madison', josh:'joshua', zach:'zachary', tony:'anthony', dan:'daniel', danny:'daniel', dave:'david', andy:'andrew', drew:'andrew', nate:'nathan', max:'maxwell', cam:'cameron', gabe:'gabriel', ed:'edward', ted:'edward', teddy:'theodore', theo:'theodore', jon:'jonathan', johnny:'john', jack:'john', pat:'patrick', steve:'steven', tim:'timothy', greg:'gregory', ally:'allison', ellie:'eleanor', nora:'eleanor', mia:'amelia', izzy:'isabella', bella:'isabella', sophie:'sophia', livvy:'olivia', ava:'ava' };
const sameFirst = (a, b) => { a = a.toLowerCase().replace(/[^a-z]/g, ''); b = b.toLowerCase().replace(/[^a-z]/g, ''); if (!a || !b) return false;
  if (a === b || a.startsWith(b) || b.startsWith(a) || a.includes(b) || b.includes(a)) return true; return (NICK[a] || a) === (NICK[b] || b); };

// Classroom from a class code suffix or tab name.
const LOC_SUFFIX = { P: 'Portsmouth', D: 'Dover', N: 'North Hampton', NH: 'North Hampton', E: 'Exeter', EX: 'Exeter', EP: 'Epping' };
function locFrom(code, text) {
  const t = S(text).toUpperCase();
  if (/NORTH\s*HAMP|NHAMP|\bNH\b/.test(t)) return 'North Hampton';
  if (/PORTS/.test(t)) return 'Portsmouth'; if (/DOVER/.test(t)) return 'Dover'; if (/EXETER/.test(t)) return 'Exeter'; if (/EPPING/.test(t)) return 'Epping';
  const m = S(code).toUpperCase().match(/\.\d([A-Z]+)$/); return m ? (LOC_SUFFIX[m[1]] || null) : null;
}
const SUFFIX_OF = { Portsmouth: 'P', Dover: 'D', 'North Hampton': 'N', Exeter: 'E', Epping: 'EP' };
function typeFrom(text) {
  const t = S(text).toUpperCase();
  if (/PRIVATE/.test(t)) return 'private';
  if (/WEEKEND|SATSUN|SAT\s*SUN|\bWE\b/.test(t)) return 'weekend';
  if (/\bSUN\b|SUNDAY/.test(t)) return 'sunday';
  if (/ACCEL/.test(t)) return 'accelerated';
  return 'weeknight';
}
// "6-8 PM", "8-10 AM", "430-630", "930-1130" -> [start, end]
function timesFrom(text) {
  const m = S(text).toUpperCase().match(/(\d{1,4})\s*-\s*(\d{1,4})\s*(AM|PM|A|P)?/);
  if (!m) return null;
  const ap = m[3] ? m[3][0].toLowerCase() : '';
  const fix = (x, isEnd) => { let s = x.length <= 2 ? x + '00' : x; const t = hm(s + (ap || '')); return t; };
  let a = fix(m[1]), b = fix(m[2], true); if (!a || !b) return null;
  if (b <= a) { const [h, mi] = b.split(':').map(Number); b = String(h + 12).padStart(2, '0') + ':' + String(mi).padStart(2, '0'); }
  if (b <= a) return null;
  const mins = (t) => +t.slice(0, 2) * 60 + +t.slice(3); if (mins(b) - mins(a) > 180 || mins(b) - mins(a) < 60) return null;
  return [a, b];
}

// The app's fixed course order (matches course_outline).
const OUTLINE = [['Signs',1],['2',2],['1',3],['3',3],['5',4],['15',5],['9',5],['4',6],['10',6],['6',7],['11',8],['14',8],['8',9],['12',10],['16',11],['17',11],['13',12],['7',13],['Review',14],['Final',15]]
  .map(([chapter, class_no], i) => ({ seq: i + 1, chapter, class_no }));
const seqOfChapter = (v) => { const s = S(v).toUpperCase(); if (!s) return null;
  if (s.startsWith('SIGN')) return 1; if (s.startsWith('REVIEW')) return 19; if (s.startsWith('FINAL')) return 20;
  const n = num(s); if (n === null) return null; const o = OUTLINE.find(x => x.chapter === String(Math.round(n))); return o ? o.seq : null; };

// ---------- detection ----------
function detect(wb, fileName) {
  const names = wb.SheetNames;
  if (names.includes('Drive Sheet')) return 'drive_sheet';
  if (names.some(n => /ATTENDANCE/i.test(n)) && names.some(n => /GRADE/i.test(n))) return 'gradebook';
  if (names.includes('Master') && names.some(n => /DATA Lists/i.test(n))) return 'weekly_schedule';
  const ws = wb.Sheets[names[0]]; const hdr = XL().utils.sheet_to_json(ws, { header: 1, range: 0 })[0] || [];
  if (hdr.some(h => /LAST\s*Name/i.test(S(h))) && hdr.some(h => /FIRST\s*Name/i.test(S(h)))) return 'student_form';
  return 'unknown';
}

// ---------- grade & attendance workbook ----------
function parseGradebook(wb, file, today) {
  const out = { classes: [], warnings: [] };
  const byCode = {};
  const codeOf = (name) => { const m = S(name).match(/(\d{3,4})\.(\d)([A-Z]*)/i); if (!m) return null; const sfx = m[3].length <= 2 ? m[3].toUpperCase() : ''; return { base: m[1] + '.' + m[2], suffix: sfx }; };
  for (const name of wb.SheetNames) {
    if (/TEMPLATE/i.test(name)) continue;
    const kind = /ATTEND/i.test(name) ? 'att' : /GRADE/i.test(name) ? 'grd' : null;
    const c = codeOf(name); if (!kind || !c) continue;            // older combined tabs ("1207.4") are skipped: archive only
    const loc = locFrom(c.base + c.suffix, name) || (c.suffix ? LOC_SUFFIX[c.suffix] : null);
    const k = c.base + '|' + (loc || '');
    byCode[k] = byCode[k] || { base: c.base, suffix: c.suffix, location: loc, tabs: {} };
    if (c.suffix && !byCode[k].suffix) byCode[k].suffix = c.suffix;
    byCode[k].tabs[kind] = name;
    byCode[k].label = byCode[k].label || name;
  }
  for (const g of Object.values(byCode)) {
    if (!g.tabs.att) continue;
    const ws = wb.Sheets[g.tabs.att]; const rows = XL().utils.sheet_to_json(ws, { header: 1, defval: null, raw: true });
    const chapRow = rows[0] || [], hdr = rows[1] || []; const cw = [];
    const isPrivate = /PRIVATE/i.test(g.tabs.att + ' ' + (g.tabs.grd || ''));
    const code = g.base + (g.suffix || (g.location ? SUFFIX_OF[g.location] : '') || (isPrivate ? 'PV' : ''));
    // chapter columns: header row has dates, row 1 has chapter labels (G1 holds "SIGNS")
    const cols = [];
    for (let j = 0; j < hdr.length; j++) {
      const d = hdr[j] instanceof Date ? ymd(hdr[j]) : null; if (!d) continue;
      const seq = seqOfChapter(chapRow[j]) || (j === hdr.findIndex(h => h instanceof Date) ? 1 : null);
      cols.push({ j, date: d, seq });
    }
    // Class dates typed with the wrong year (e.g. January entered as this January instead of next): move them next to the rest.
    if (cols.length > 2 && !/PRIVATE/i.test(g.tabs.att)) { const srt = cols.map(c => c.date).sort(); const mid = new Date(srt[Math.floor(srt.length / 2)] + 'T12:00:00Z');
      let fixed = 0; for (const c of cols) { const d = new Date(c.date + 'T12:00:00Z'); const diff = (d - mid) / 864e5;
        if (diff < -183) { d.setUTCFullYear(d.getUTCFullYear() + 1); c.date = d.toISOString().slice(0, 10); fixed++; }
        else if (diff > 183) { d.setUTCFullYear(d.getUTCFullYear() - 1); c.date = d.toISOString().slice(0, 10); fixed++; } }
      if (fixed) cw.push(`${code}: ${fixed} class date(s) had the wrong year in the sheet — corrected (for example Jan 2026 → Jan 2027).`); }
    const idx = (re) => hdr.findIndex(h => re.test(S(h)));
    const iBirth = idx(/BIRTH/i), iPol = idx(/POLIC/i), iFam = idx(/10\s*HOURS/i), iPaid = idx(/^PAID/i), iCom = idx(/COMMENT/i);
    // A column nobody is checked in hasn't been taken yet; a mostly-empty column was only partly filled in.
    // Only treat an unchecked box as "absent" when the column was clearly filled in for the class.
    const rosterRows = rows.slice(2).filter(rw => S(rw[0]) && S(rw[1]) && !/STUDENT/i.test(S(rw[0])));
    let partial = 0;
    for (const c of cols) { const on = rosterRows.filter(rw => rw[c.j] === true || truthy(rw[c.j])).length; c.taken = on > 0; c.full = rosterRows.length ? on / rosterRows.length >= 0.3 : false; if (c.taken && !c.full && c.date <= today) partial++; }
    if (partial) cw.push(`${code}: ${partial} attendance column(s) were only partly filled in — imported the check-marks but didn't mark anyone absent for those chapters.`);
    const students = [];
    for (let r = 2; r < rows.length; r++) {
      const row = rows[r]; const last = S(row[0]), first = S(row[1]);
      if (!last || !first || /STUDENT/i.test(last)) continue;
      const marks = [];
      for (const c of cols) { if (!c.seq || !c.taken) continue; const v = row[c.j];
        if (v === true || truthy(v)) marks.push({ seq: c.seq, date: c.date, status: 'present' });
        else if (c.full && (v === false || S(v) === '' || /^(false|a|abs)/i.test(S(v))) && c.date <= today) marks.push({ seq: c.seq, date: c.date, status: 'absent' }); }
      students.push({ key: key(last, first), last_name: title(last), first_name: title(cleanFirst(first)), nickname: /-{2,}|\(/.test(first) ? title(S(first).split(/-{2,}|\(/)[1].replace(/\)/, '')) : null,
        birth_cert: iBirth >= 0 ? truthy(row[iBirth]) : null, policy: iPol >= 0 ? truthy(row[iPol]) : null,
        family_10h: iFam >= 0 ? truthy(row[iFam]) : null, paid: iPaid >= 0 ? truthy(row[iPaid]) : null,
        comment: iCom >= 0 ? S(row[iCom]) || null : null, marks, grades: [] });
    }
    // grades: "number wrong" per chapter exam; sign test "X" = passed
    if (g.tabs.grd) {
      const gr = XL().utils.sheet_to_json(wb.Sheets[g.tabs.grd], { header: 1, defval: null, raw: true });
      const gh = gr[1] || [];
      const gcols = gh.map((h, j) => { const t = S(h);
        if (/^Chapter\s*\d+/i.test(t)) return { j, seq: seqOfChapter(t.match(/\d+/)[0]) };
        if (/NUMBER\s*WRONG.*FINAL/i.test(t)) return { j, seq: 20 };
        if (/^Sign/i.test(t)) return { j, seq: 1, sign: true };
        return null; }).filter(Boolean);
      const byKey = Object.fromEntries(students.map(s => [s.key, s]));
      for (let r = 2; r < gr.length; r++) { const row = gr[r]; const s = byKey[key(row[0], row[1])]; if (!s) continue;
        for (const c of gcols) { const v = row[c.j];
          if (c.sign) { s.sign_test = truthy(v); continue; }
          const n = num(v); if (n === null || n < 0 || n > 80 || Math.round(n) !== n) continue;   // skip blanks and broken formula values
          s.grades.push({ seq: c.seq, wrong: n }); } }
    }
    const dates = cols.map(c => c.date).sort();
    if (!dates.length) { if (g.base.endsWith('.' + String(today).slice(3, 4))) out.warnings.push(`${g.tabs.att.trim()}: no class dates found — skipped.`); continue; }
    const times = timesFrom(g.tabs.att) || timesFrom(g.tabs.grd || '');

    // sessions: one per date, class_no from the first chapter taught that day
    const sessions = []; for (const c of cols) { let s = sessions.find(x => x.date === c.date);
      if (!s) { s = { date: c.date, seqs: [] }; sessions.push(s); } if (c.seq) s.seqs.push(c.seq); }
    sessions.forEach((s, i) => { s.session_no = i + 1; s.class_no = s.seqs.length ? OUTLINE[s.seqs[0] - 1].class_no : null; s.start = (times || ['18:00', '20:00'])[0]; s.end = (times || ['18:00', '20:00'])[1]; });
    const named = typeFrom(g.tabs.att + ' ' + (g.tabs.grd || ''));
    const wd = [...new Set(sessions.map(x => new Date(x.date + 'T12:00:00Z').getUTCDay()))];
    const byDays = wd.every(d => d === 0) ? 'sunday' : wd.every(d => d === 0 || d === 6) ? 'weekend' : (wd.includes(6) && wd.includes(4) && wd.length <= 3) ? 'accelerated' : 'weeknight';
    out.classes.push({ code, notes: cw, location: g.location, times_known: !!times, course_type: isPrivate ? 'private' : (named !== 'weeknight' ? named : byDays),
      start_date: dates[0], end_date: dates[dates.length - 1], sessions, students, source: g.tabs.att.trim() });
  }
  out.classes.sort((a, b) => b.start_date.localeCompare(a.start_date));
  return out;
}

// ---------- weekly schedules: read class meeting times + who teaches them ----------
function parseWeekly(wb) {
  const found = [];   // {base, date, time, instructor}
  const skip = /^(Master|Sheet\d*|NewEmployee\d*|TomL-HR|DATA Lists)$/i;
  for (const name of wb.SheetNames) {
    if (skip.test(name.trim())) continue;
    const rows = XL().utils.sheet_to_json(wb.Sheets[name], { header: 1, defval: null, raw: true });
    const dates = rows[3] || []; 
    for (let r = 6; r < rows.length; r++) { const row = rows[r] || [];
      for (let d = 0; d < 7; d++) { const nm = S(row[d * 4 + 1]); if (!/^class\b/i.test(nm)) continue;
        const t = hm(row[d * 4]); const cc = S(row[d * 4 + 3]).toUpperCase().match(/(\d{3,4})\.(\d)/);
        if (t && cc) found.push({ base: cc[1] + '.' + cc[2], date: ymd(dates[d * 4]), time: t, instructor: title(name.trim()) }); } }
  }
  return found;
}
function classTimesFrom(found) {
  const by = {};
  for (const f of found) { const k = f.base; by[k] = by[k] || { days: {}, who: {} };
    const day = by[k].days[f.date] = by[k].days[f.date] || []; day.push(f.time); by[k].who[f.instructor] = (by[k].who[f.instructor] || 0) + 1; }
  const out = {};
  for (const [k, v] of Object.entries(by)) {
    const starts = {}, ends = {};
    for (const ts of Object.values(v.days)) { ts.sort(); starts[ts[0]] = (starts[ts[0]] || 0) + 1; const e = addMin(ts[ts.length - 1], 60); ends[e] = (ends[e] || 0) + 1; }
    const top = (o) => Object.entries(o).sort((a, b) => b[1] - a[1])[0][0];
    let start = top(starts), end = top(ends); if (end <= start) end = addMin(start, 120);
    out[k] = { start, end, instructor: top(v.who) };
  }
  return out;
}

// ---------- one student's drive sheet ----------
function parseDriveSheet(wb, file, today) {
  const ws = wb.Sheets['Drive Sheet']; const w = [];
  const name = S(cell(ws, 'D2'));
  const parts = name.split(' '); const first = title(parts[0] || ''), last = title(parts.slice(1).join(' '));
  const classNo = S(cell(ws, 'H15') || cell(ws, 'H14') || cell(ws, 'H16')) || (S(file).match(/(\d{3,4}\.\d[A-Z]{0,2})/i) || [])[1] || '';
  const addr = S(cell(ws, 'D3'));
  const st = { key: key(last, first), first_name: first, last_name: last, class_code: classNo.toUpperCase(),
    address_raw: addr || null, phone: S(cell(ws, 'D4')) || null, parent_phone: S(cell(ws, 'D5')) || null,
    high_school: S(cell(ws, 'P3')) && !/^n\/?a$/i.test(S(cell(ws, 'P3'))) ? S(cell(ws, 'P3')) : null,
    dob: ymd(cell(ws, 'P4')), glasses: truthy(cell(ws, 'P2')) || null, cert_no: S(cell(ws, 'U4')) || S(cell(ws, 'U3')) || null, notes: S(cell(ws, 'B8')) || null };
  for (let r = 12; r <= 17; r++) { const lbl = S(cell(ws, 'B' + r)).toLowerCase(), v = cell(ws, 'A' + r);
    if (lbl.startsWith('birth')) st.birth_cert = truthy(v); if (lbl.includes('contract')) st.contract_signed = truthy(v);
    if (lbl.startsWith('sign')) st.sign_test = truthy(v); if (lbl.startsWith('10 hour')) st.family_10h = truthy(v); }
  const lessons = []; let obsTotal = 0;
  for (let r = 19; r < 140; r++) {
    const a = S(cell(ws, 'A' + r)); const m = a.match(/^Lesson\s*#?\s*(\d+)/i); if (!m) continue;
    const date = ymd(cell(ws, 'H' + r)); const startRaw = cell(ws, 'B' + (r + 2));
    const obsTot = num(cell(ws, 'X' + (r + 7))); if (obsTot !== null && obsTot > obsTotal) obsTotal = obsTot;
    if (!date) continue;                                      // empty template slot
    const start = hm(startRaw); const mins = num(cell(ws, 'D' + (r + 7))) || 60;
    if (!start) { w.push(`${first} ${last}, lesson ${m[1]}: start time "${S(startRaw)}" not readable — skipped.`); continue; }
    const txt = (cols, rows) => { const v = []; for (const rr of rows) for (const cc of cols) { const x = S(cell(ws, cc + (r + rr))); if (x && !/^(Lesson Topics|Areas need Work|Instructor|Misc)/i.test(x)) v.push(x); } return v; };
    const notes = txt(['F', 'G', 'H', 'I', 'J', 'K', 'L', 'M', 'N'], [4, 5, 6, 7]).filter(x => !/^(Instructor Notes:|End Time|Minutes)$/i.test(x)).join(' ').trim();
    lessons.push({ hour_no: +m[1], date, start, end: addMin(start, mins), minutes: mins, plate: S(cell(ws, 'M' + r)) || null,
      instructor: title(S(cell(ws, 'V' + (r + 1)))) || null, route: S(cell(ws, 'H' + (r + 2))) || null,
      topics: txt(['P', 'Q', 'R'], [1, 2, 3]), areas: txt(['S', 'T', 'U'], [1, 2, 3]), rating: S(cell(ws, 'I' + (r + 9))) || null,
      misc: txt(['S', 'T', 'U', 'V', 'W', 'X'], [9]), obs_minutes: num(cell(ws, 'V' + (r + 7))) || 0, note: notes || null,
      status: date <= today ? 'completed' : 'scheduled' });
  }
  st.obs_minutes = obsTotal || lessons.reduce((t, l) => t + (l.obs_minutes || 0), 0);
  // vehicles from the Data tab
  const vehicles = [];
  if (wb.Sheets['Data']) { const rows = XL().utils.sheet_to_json(wb.Sheets['Data'], { header: 1, defval: null, raw: true }); const h = (rows[1] || []).map(S);
    const iV = h.indexOf('Vehicle'), iP = h.indexOf('LICENSE PLATE'), iD = h.indexOf('Current Driver'), iT = h.indexOf('Transponder'), iVin = h.indexOf('VIN'), iS = h.findIndex(x => /Current\/Gone/i.test(x));
    for (let r = 2; r < rows.length; r++) { const p = S(rows[r][iP]); if (!p || iP < 0) continue;
      vehicles.push({ plate: p, description: S(rows[r][iV]) || null, driver: S(rows[r][iD]) || null, transponder: S(rows[r][iT]) || null, vin: S(rows[r][iVin]) || null, active: !/^g/i.test(S(rows[r][iS])) }); } }
  return { student: st, lessons, vehicles, warnings: w };
}

// ---------- Google Form "Student Info Responses" ----------
function parseStudentForm(wb, file) {
  const rows = XL().utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, defval: null, raw: true });
  const h = (rows[0] || []).map(S); const f = (re) => h.findIndex(x => re.test(x));
  const iL = f(/LAST\s*Name/i), iF = f(/FIRST\s*Name/i), iE = f(/Email/i), iS = f(/High School/i), iD = f(/Birth/i), iC = f(/Cell/i), iA = f(/Address\s*#?1/i), iA2 = f(/Address\s*#?2/i), iI = f(/Additional/i);
  const classCode = (S(file).match(/(\d{3,4}\.\d[A-Z]{0,2})/i) || [])[1] || null;
  const students = [];
  for (let r = 1; r < rows.length; r++) { const x = rows[r]; if (!S(x[iL]) || !S(x[iF])) continue;
    students.push({ key: key(x[iL], x[iF]), last_name: title(x[iL]), first_name: title(x[iF]), email: S(x[iE]).toLowerCase() || null,
      high_school: S(x[iS]) && !/^n\/?a$/i.test(S(x[iS])) ? S(x[iS]) : null, dob: ymd(x[iD]), phone: S(x[iC]) || null,
      address_raw: S(x[iA]) || null, address2: iA2 >= 0 ? S(x[iA2]) || null : null, info: iI >= 0 ? S(x[iI]) || null : null, class_code: classCode ? classCode.toUpperCase() : null }); }
  return { students, class_code: classCode };
}

// "15 QUAKER LANE, SEABROOK NH 03874" -> address / city / state / zip (best effort)
const TOWNS = ['North Hampton', 'Hampton Falls', 'New Castle', 'Newcastle', 'Portsmouth', 'Dover', 'Exeter', 'Epping', 'Hampton', 'Rye', 'Stratham', 'Greenland', 'Newington', 'Durham', 'Seabrook', 'Rochester', 'Somersworth', 'Newmarket', 'Lee', 'Madbury', 'Barrington', 'Brentwood', 'Kensington', 'Kingston', 'East Kingston', 'Newfields', 'Raymond', 'Fremont', 'Nottingham', 'Northwood', 'Deerfield', 'Candia', 'Chester', 'Sandown', 'Danville', 'Plaistow', 'Atkinson', 'Hampstead', 'Salem', 'Windham', 'Derry', 'Londonderry', 'Rollinsford', 'Berwick', 'South Berwick', 'Eliot', 'Kittery', 'York', 'Wells', 'Lebanon', 'Milton', 'Farmington', 'Strafford', 'Northwood'];
function splitAddress(raw) {
  let s = S(raw); if (!s) return {};
  let zip = null, state = null; let m;
  if ((m = s.match(/\b(\d{5})(?:-\d{4})?\s*$/))) { zip = m[1]; s = s.slice(0, m.index).trim().replace(/,$/, ''); }
  if ((m = s.match(/[,\s](NH|ME|MA|N\.H\.|New Hampshire|Maine|Massachusetts)\.?\s*$/i))) { const t = m[1].toUpperCase(); state = t.startsWith('ME') || t === 'MAINE' ? 'ME' : t.startsWith('MA') ? 'MA' : 'NH'; s = s.slice(0, m.index).trim().replace(/,$/, ''); }
  let city = null; const low = s.toLowerCase();
  for (const t of TOWNS.slice().sort((a, b) => b.length - a.length)) { const i = low.lastIndexOf(t.toLowerCase());
    if (i > 0 && i + t.length >= low.length - 1) { city = t === 'Newcastle' ? 'New Castle' : t; s = s.slice(0, i).trim().replace(/,$/, ''); break; } }
  if (!city && s.includes(',')) { const p = s.split(','); city = title(p.pop()); s = p.join(',').trim(); }
  return { address: title(s).replace(/\b(Nh|Me|Ma)\b/g, x => x.toUpperCase()), city, state: state || (city ? 'NH' : null), zip };
}

// ---------- combine everything into one payload ----------
function build(files, opts = {}) {
  const today = opts.today || new Date().toISOString().slice(0, 10);
  const res = { classes: [], drive_students: [], form_students: [], vehicles: {}, skipped: [], used: [], warnings: [], files: [] }; const weekly = [];
  for (const f of files) {
    const t = detect(f.wb, f.name); res.files.push({ name: f.name, type: t });
    if (t === 'gradebook') { const g = parseGradebook(f.wb, f.name, today); res.classes.push(...g.classes); res.warnings.push(...g.warnings); }
    else if (t === 'drive_sheet') { const d = parseDriveSheet(f.wb, f.name, today); res.drive_students.push({ ...d.student, lessons: d.lessons, file: f.name }); d.vehicles.forEach(v => res.vehicles[v.plate] = v); res.warnings.push(...d.warnings); }
    else if (t === 'student_form') { const s = parseStudentForm(f.wb, f.name); res.form_students.push(...s.students); }
    else if (t === 'weekly_schedule') { weekly.push(...parseWeekly(f.wb)); res.used.push(`${f.name}: used for class meeting times and classroom instructors. (Completed drives come from the drive sheets; new drives are booked in the app.)`); }
    else res.skipped.push(`${f.name}: not a sheet type the importer knows.`);
  }
  // de-duplicate classes that appear in more than one workbook (keep the one with more students)
  const cm = {}; for (const c of res.classes) if (!cm[c.code] || c.students.length > cm[c.code].students.length) cm[c.code] = c; res.classes = Object.values(cm).sort((a, b) => b.start_date.localeCompare(a.start_date));
  res.vehicles = Object.values(res.vehicles);
  const ct = classTimesFrom(weekly);
  for (const c of res.classes) { const t = ct[c.code.replace(/[A-Z]+$/, '')]; if (!t) continue;
    if (!c.times_known) { c.sessions.forEach(s => { s.start = t.start; s.end = t.end; }); c.times_known = true; c.times_from = 'schedule'; }
    c.instructor = t.instructor; }
  for (const c of res.classes) if (!c.times_known) c.warn_times = true;
  return res;
}

// Merge the parsed files into the shape import_batch() expects, for the classes the user picked.
function toPayload(res, pick, opts = {}) {
  const today = opts.today || new Date().toISOString().slice(0, 10);
  const classes = res.classes.filter(c => pick.includes(c.code));
  const stuMap = {};          // key|class -> student
  const loose = [];           // students known only from a drive sheet / form whose class wasn't picked or isn't in the workbook
  const norm = (c) => S(c).toUpperCase().replace(/^C\.?\s*|^CT/, '');
  const classFor = (code) => { const n = norm(code); return classes.find(c => c.code === n) || classes.find(c => c.code.split('.')[0] === n.split('.')[0] && c.code.slice(0, n.length) === n) || classes.find(c => n.startsWith(c.code.replace(/[A-Z]+$/, ''))); };
  const out = { classes: [], students: [], vehicles: res.vehicles, warnings: res.warnings.slice() };
  for (const c of classes) {
    const status = c.end_date < today ? 'completed' : c.start_date > today ? 'upcoming' : 'active';
    (c.notes || []).forEach(w => out.warnings.push(w));
    if (c.warn_times) out.warnings.push(`${c.code}: class times aren't in the sheets — set to 6:00–8:00 PM. Fix them on the class page.`);
    if (!c.location) out.warnings.push(`${c.code}: classroom location isn't clear from the sheet — pick it on the class page.`);
    out.classes.push({ code: c.code, location: c.location, instructor: c.instructor || null, course_type: c.course_type === 'private' ? 'weeknight' : c.course_type, private: c.course_type === 'private',
      start_date: c.start_date, end_date: c.end_date, status, meets: c.sessions[0] ? `${c.sessions[0].start}–${c.sessions[0].end}` : null,
      sessions: c.sessions.map(s => ({ session_no: s.session_no, date: s.date, start: s.start, end: s.end, class_no: s.class_no })) });
    for (const s of c.students) stuMap[s.key + '|' + c.code] = { ...s, class_code: c.code };
  }
  const merge = (src, label) => {
    const cls = src.class_code ? classFor(src.class_code) : null;
    let target = cls ? stuMap[src.key + '|' + cls.code] : null;
    if (!target) { const cands = Object.values(stuMap).filter(x => x.key === src.key); if (cands.length === 1) target = cands[0]; }
    if (!target && cls) { const same = Object.values(stuMap).filter(x => x.class_code === cls.code && x.last_name.toLowerCase() === src.last_name.toLowerCase());
      const m = same.filter(x => sameFirst(x.first_name, src.first_name) || (x.nickname && sameFirst(x.nickname, src.first_name)));
      if (m.length === 1) target = m[0]; else if (same.length === 1 && !src.first_name) target = same[0]; }
    if (!target) { out.warnings.push(`${src.first_name} ${src.last_name} (${label}${src.class_code ? ', class ' + src.class_code : ''}) isn't on a picked class roster — not imported.`); return; }
    const a = src.address_raw && /[a-z0-9]{2}/i.test(src.address_raw) ? splitAddress(src.address_raw) : {};
    for (const [k, v] of Object.entries({ dob: src.dob, phone: src.phone, email: src.email, high_school: src.high_school, parent_phone: src.parent_phone, address: a.address, city: a.city, state: a.state, zip: a.zip,
      glasses: src.glasses, birth_cert: src.birth_cert, contract_signed: src.contract_signed, sign_test: src.sign_test, family_10h: src.family_10h, obs_minutes: src.obs_minutes, cert_no: src.cert_no }))
      if (v === true && typeof target[k] === 'boolean') target[k] = true;
      else if (v !== null && v !== undefined && v !== '' && (target[k] === null || target[k] === undefined || target[k] === '' || k === 'obs_minutes')) target[k] = v;
    if (src.lessons) target.lessons = src.lessons;
    if (src.info) target.comment = [target.comment, src.info].filter(Boolean).join(' · ');
  };
  res.form_students.forEach(s => merge(s, 'student form'));
  res.drive_students.forEach(s => merge(s, 'drive sheet'));
  out.students = Object.values(stuMap).map(s => ({ ...s, key: undefined }));
  out.used = res.used;
  return out;
}

// Summary numbers for the preview screen.
function summarize(p) {
  const st = p.students; const lessons = st.reduce((t, s) => t + (s.lessons || []).length, 0);
  return { classes: p.classes.length, sessions: p.classes.reduce((t, c) => t + c.sessions.length, 0), students: st.length,
    marks: st.reduce((t, s) => t + s.marks.length, 0), grades: st.reduce((t, s) => t + s.grades.length, 0), lessons,
    with_dob: st.filter(s => s.dob).length, with_address: st.filter(s => s.address).length, with_drives: st.filter(s => (s.lessons || []).length).length,
    unpaid: st.filter(s => s.paid === false).length, vehicles: p.vehicles.length };
}

const api = { detect, parseGradebook, parseDriveSheet, parseStudentForm, splitAddress, build, toPayload, summarize, hm, ymd, timesFrom, OUTLINE };
if (typeof module === 'object' && module.exports) module.exports = api; else root.Importers = api;
})(typeof window !== 'undefined' ? window : globalThis);
