import { P, ORG, MAIN, withOrg, validOrgId, switchOrg } from './org.js';
import { db, firebaseConfig } from './fb.js';
import {
  collection, deleteDoc, doc, getCountFromServer, getDoc, getDocs, onSnapshot, orderBy, query, runTransaction, serverTimestamp, setDoc, updateDoc, where, writeBatch
} from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js';
import { initializeApp, getApps } from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js';
import { getAuth, createUserWithEmailAndPassword, signOut } from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js';
import { gate } from './gate.js';
import { liveTheme } from './live-theme.js';
import { watchSelfClaims } from './ops.js';
import {
  $, esc, toast, showErr, fmtTime, maskPhone, validCode, normCode, parseCsv, toCsv, download, resizeImage, isImageData, uid, siteBase, groupLabel, DEFAULT_SETTINGS,
  parseSeq, seqText, seqLabel,
} from './ui.js';
import { PRESETS, DEFAULT_THEME } from './theme.js';

let me = '', settings = { ...DEFAULT_SETTINGS }, people = [], privates = {}, prizes = [], winners = [], roles = [];
const imgs = {};
const STATUS_TH = { pending: 'รอยืนยัน', claimed: 'รับสิทธิ์แล้ว', forfeited: 'สละสิทธิ์', cancelled: 'ยกเลิกโดย Admin', picked: 'ถูกเลือกเล่นเกม', absent: 'ไม่อยู่ (สุ่มแทน)' };
const STATUS_CLS = { pending: 'warn', claimed: 'ok', forfeited: 'bad', cancelled: '', picked: 'ok', absent: 'bad' };

liveTheme('admin');
gate(['admin'], 'สำหรับผู้ดูแลระบบ', ({ email, isSuper, orgs }) => {
  me = email;
  initOrgAdmin(isSuper, orgs);
  const TABS = [...$('tabs').querySelectorAll('button')].map(b => b.dataset.tab);
  const openTab = (id) => {
    $('tabs').querySelectorAll('button').forEach(x => x.classList.toggle('on', x.dataset.tab === id));
    TABS.forEach(t => $(t).classList.toggle('hidden', t !== id));
    $(id).querySelectorAll('iframe[data-src]').forEach(f => { if (!f.getAttribute('src')) f.src = withOrg(f.dataset.src); });
    // โหลดข้อมูลชุดใหญ่เฉพาะแท็บที่ต้องใช้ (ประหยัดโควตาการอ่าน)
    if (id === 'tPeople' || id === 'tTools') ensurePeople();
    if (id === 'tWinners') { ensureWinners(); ensurePeople(); }
    if (id === 'tScreen') ensureWinners();
    if (id === 'tUsers') ensureRoles();
  };
  $('tabs').querySelectorAll('button').forEach(b => b.onclick = () => openTab(b.dataset.tab));
  openTab('tSettings');
  onSnapshot(doc(db, P('stage'), 'current'), s => { const d = s.data() || {}; $('screenNow').textContent = 'ตอนนี้แสดง: ' + screenName(d); }, () => {});
  onSnapshot(doc(db, P('settings'), 'event'), s => { const prevReq = settings.requireCheckin; settings = { ...DEFAULT_SETTINGS, ...(s.data() || {}) }; if (prevReq !== settings.requireCheckin) refreshCounts(); fillSettings(); renderGroups(); renderPeople(); renderPrizes(); fillTheme(); }, showErr);
  onSnapshot(query(collection(db, P('prizes')), orderBy('order')), s => { prizes = s.docs.map(d => ({ id: d.id, ...d.data() })); renderStats(); renderPrizes(); renderScreenPrizes(); }, showErr);
  refreshCounts();
  setInterval(() => { if (!peopleLoaded && document.visibilityState === 'visible') refreshCounts(); }, 60000);

  watchSelfClaims();
  $('saveSettings').onclick = saveSettings;
  $('addGroup').onclick = addGroup;
  $('pGroup').onchange = renderPeople;
  document.querySelectorAll('[data-screen]').forEach(b => b.onclick = () => setScreen(b.dataset.screen));
  $('saveTheme').onclick = saveTheme;
  $('resetTheme').onclick = () => applyPreset('golden');
  $('presets').innerHTML = Object.entries(PRESETS).map(([k, p]) => `<button class="preset" data-preset="${k}">${p.backdrop ? `<img src="${esc(p.backdrop.file)}" alt="" style="width:100%;aspect-ratio:16/9;object-fit:cover;border-radius:8px;margin-bottom:6px;display:block">` : ''}${['accent', 'accentLight', 'bg', 'panel', 'text'].map(c => `<span class="swatch" style="background:${p.colors[c]}"></span>`).join(' ')}<div style="margin-top:6px">${esc(p.name)}</div>${p.backdrop ? '<div class="note">มีภาพพื้นหลังในตัว</div>' : ''}</button>`).join('');
  $('presets').querySelectorAll('[data-preset]').forEach(b => b.onclick = () => applyPreset(b.dataset.preset));
  $('bdDim').oninput = () => { $('bdDimV').textContent = Math.round($('bdDim').value * 100) + '%'; };
  $('saveBd').onclick = saveBackdrop;
  $('removeBd').onclick = removeBackdrop;
  $('csvFile').onchange = previewCsv;
  $('impFilter').onchange = renderImp; $('impSearch').oninput = renderImp;
  const closeImp = () => { imp = null; $('impModal').classList.add('hidden'); document.body.classList.remove('modal-open'); };
  $('impCancel').onclick = closeImp;
  $('impModal').addEventListener('mousedown', (e) => { if (e.target === $('impModal')) closeImp(); });   // คลิกนอกกรอบ = ปิด
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !$('impModal').classList.contains('hidden')) closeImp(); });
  $('impConfirm').onclick = confirmImport;
  $('addOne').onclick = addOne;
  $('aCode').oninput = hintOne;
  ['aCode', 'aName', 'aDept', 'aPhone', 'aNote'].forEach(id => $(id).addEventListener('keydown', (e) => { if (e.key === 'Enter') addOne(); }));
  $('pSearch').oninput = renderPeople; $('pFilter').onchange = renderPeople;
  $('exportPeople').onclick = exportPeople;
  $('checkinAll').onclick = checkinAll;
  $('addPrize').onclick = addPrize;
  $('prFile').onchange = previewPrizes;
  $('prImpCancel').onclick = () => { $('prModal').classList.add('hidden'); prImp = null; };
  $('prImpConfirm').onclick = confirmPrizes;
  $('dedupe').onclick = dedupePrizes;
  $('imgBulk').onchange = bulkImages;
  $('prModal').addEventListener('click', (e) => { if (e.target === $('prModal')) { $('prModal').classList.add('hidden'); prImp = null; } });
  bindSeg($('nKindSeg'), (k) => { $('nKind').value = k; $('nQtyLbl').textContent = k === 'game' ? 'จำนวนผู้เล่น' : 'จำนวนรางวัล'; });
  $('nImg').onchange = () => { const f = $('nImg').files[0]; if (!f) return; $('nImgPrev').src = URL.createObjectURL(f); $('nImgPrev').classList.remove('hidden'); };
  $('wFilter').onchange = renderWinners;
  $('exportWinners').onclick = exportWinners;
  $('addUser').onclick = addUser;
  $('resetDraws').onclick = resetDraws;
  $('resetCheckins').onclick = resetCheckins;
  $('deletePeople').onclick = deleteAllPeople;
  $('fixCodes').onclick = fixCodes;
  renderLinks();
});

/* ---------------- โหลดข้อมูลชุดใหญ่เมื่อจำเป็น ----------------
 * รายชื่อ/เบอร์โทร/ผลรางวัล/ผู้ใช้ จะเริ่มฟังเมื่อเปิดแท็บที่ใช้ หรือเมื่อคำสั่งต้องใช้ (เช่น นำเข้า ล้างข้อมูล)
 * เปิดแล้วฟังต่อเนื่อง: ครั้งต่อไปคิดเฉพาะเอกสารที่เปลี่ยน */
let peopleLoaded = false, peopleReady = null, winnersReady = null, rolesReady = null;
function listenOnce(ref, onData) {
  return new Promise((res) => {
    let first = true;
    onSnapshot(ref, (s) => { onData(s); if (first) { first = false; res(); } }, (e) => { showErr(e); if (first) { first = false; res(); } });
  });
}
function ensurePeople() {
  if (!peopleReady) peopleReady = Promise.all([
    listenOnce(collection(db, P('people')), s => { people = s.docs.map(d => ({ code: d.id, ...d.data() })); peopleLoaded = true; renderStats(); renderPeople(); renderGroups(); }),
    listenOnce(collection(db, P('people_private')), s => { privates = {}; s.docs.forEach(d => privates[d.id] = d.data()); renderPeople(); })
  ]);
  return peopleReady;
}
function ensureWinners() {
  if (!winnersReady) winnersReady = listenOnce(query(collection(db, P('winners')), orderBy('drawnAt', 'desc')), s => { winners = s.docs.map(d => ({ id: d.id, ...d.data() })); renderWinners(); });
  return winnersReady;
}
function ensureRoles() {
  if (!rolesReady) rolesReady = listenOnce(collection(db, P('roles')), s => { roles = s.docs.map(d => ({ email: d.id, ...d.data() })); renderUsers(); });
  return rolesReady;
}

/* ตัวเลขสรุปก่อนโหลดรายชื่อ: ใช้การนับฝั่งเซิร์ฟเวอร์ (1 การอ่านต่อ 1,000 รายการ) */
let counts = null;
async function refreshCounts() {
  if (peopleLoaded) return;
  const c = (...w) => getCountFromServer(query(collection(db, P('people')), ...w)).then(r => r.data().count).catch(() => null);
  const [total, checked, won, pend, eligible] = await Promise.all([
    c(), c(where('checkedIn', '==', true)), c(where('win.status', '==', 'claimed')), c(where('win.status', '==', 'pending')),
    settings.requireCheckin ? c(where('win', '==', null), where('checkedIn', '==', true)) : c(where('win', '==', null))
  ]);
  counts = { total, checked, won, pend, eligible };
  renderStats();
}

/* ---------------- สถิติ ---------------- */
function renderStats() {
  if (!peopleLoaded) {
    const k = counts || {}, v = (x) => x == null ? '…' : x;
      $('stats').innerHTML = `<div class="stat">รายชื่อทั้งหมด<b>${v(k.total)}</b></div><div class="stat">เช็คอินแล้ว<b>${v(k.checked)}</b></div>
      <div class="stat">ยังมีสิทธิ์ลุ้น<b>${v(k.eligible)}</b></div><div class="stat">รับรางวัลแล้ว<b>${v(k.won)}</b>${k.pend ? `<span class="note">รอยืนยัน ${k.pend}</span>` : ''}</div>
      ${prizeStatsHtml()}`;
    return;
  }
  const checked = people.filter(p => p.checkedIn).length;
  const won = people.filter(p => p.win && p.win.status === 'claimed').length;
  const pend = people.filter(p => p.win && p.win.status === 'pending').length;
  const eligible = people.filter(p => !p.win && (!settings.requireCheckin || p.checkedIn)).length;
  $('stats').innerHTML = `<div class="stat">รายชื่อทั้งหมด<b>${people.length}</b></div><div class="stat">เช็คอินแล้ว<b>${checked}</b></div>
    <div class="stat">ยังมีสิทธิ์ลุ้น<b>${eligible}</b></div><div class="stat">รับรางวัลแล้ว<b>${won}</b>${pend ? `<span class="note">รอยืนยัน ${pend}</span>` : ''}</div>
    ${prizeStatsHtml()}`;
}
/** การ์ดรางวัลทั้งหมด + รางวัลคงเหลือ (ยังไม่ได้สุ่ม ไม่นับรอยืนยัน) แยกตามรอบ/หมวด */
function prizeStatsHtml() {
  const items = prizes.filter(p => p.kind !== 'game');
  const q = (p) => Number(p.quantity) || 0, left = (p) => Math.max(0, q(p) - (Number(p.claimed) || 0) - (Number(p.pending) || 0));
  const total = items.reduce((s, p) => s + q(p), 0), remain = items.reduce((s, p) => s + left(p), 0);
  const pct = total ? Math.round(((total - remain) / total) * 100) : 0;
  const cats = [...new Set(items.map(p => p.category || ''))];
  const byCat = (cats.some(Boolean) ? cats : []).map(c => { const l = items.filter(p => (p.category || '') === c); return `${esc(c || 'อื่น ๆ')} ${l.reduce((s, p) => s + left(p), 0)}/${l.reduce((s, p) => s + q(p), 0)}`; }).join(' • ');
  return `<div class="stat">รางวัลทั้งหมด<b>${total}</b></div>
    <div class="stat stat-left">รางวัลคงเหลือ<b>${remain}</b><div class="sbar" title="สุ่มไปแล้ว ${pct}%"><i style="width:${pct}%"></i></div><span class="note">${byCat || `สุ่มไปแล้ว ${total - remain} (${pct}%)`}</span></div>`;
}

/* ---------------- ตั้งค่า ---------------- */
let settingsFilled = false;
function fillSettings() {
  if (settingsFilled && document.activeElement && document.activeElement.closest('#tSettings')) return; // ไม่ทับขณะกำลังพิมพ์
  $('sName').value = settings.eventName; $('sSub').value = settings.subtitle;
  $('sNotWon').value = settings.notWonMessage; $('sPending').value = settings.pendingMessage;
  $('sClaim').value = settings.claimMode === 'self' ? 'self' : 'desk';
  $('sReq').checked = !!settings.requireCheckin; $('sCheckin').checked = !!settings.checkinOpen; $('sResults').checked = !!settings.resultsOpen;
  settingsFilled = true; renderStats();
}
async function saveSettings() {
  const d = {
    eventName: $('sName').value.trim() || DEFAULT_SETTINGS.eventName,
    subtitle: $('sSub').value.trim(),
    notWonMessage: $('sNotWon').value.trim() || DEFAULT_SETTINGS.notWonMessage,
    pendingMessage: $('sPending').value.trim() || DEFAULT_SETTINGS.pendingMessage,
    claimMode: $('sClaim').value === 'self' ? 'self' : 'desk',
    requireCheckin: $('sReq').checked, checkinOpen: $('sCheckin').checked, resultsOpen: $('sResults').checked,
    updatedAt: serverTimestamp(), updatedBy: me
  };
  try { await setDoc(doc(db, P('settings'), 'event'), d, { merge: true }); toast('บันทึกการตั้งค่าแล้ว'); } catch (e) { showErr(e); }
}

function qrImg(text) {
  if (!window.qrcode) return '<p class="note">โหลดตัวสร้าง QR ไม่สำเร็จ</p>';
  const q = window.qrcode(0, 'M'); q.addData(text); q.make();
  return q.createDataURL(8, 2);
}
function renderLinks() {
  const base = siteBase();
  const items = [
    ['QR เช็คอินหน้างาน', withOrg(base + 'checkin.html'), true],
    ['ลิงก์ตรวจสอบผลรางวัล', withOrg(base + 'result.html'), true],
    ['จอ Display (โปรเจกเตอร์)', withOrg(base + 'display.html'), false],
    ['หน้ากดสุ่ม (พิธีกร)', withOrg(base + 'draw.html'), false],
    ['จุดรับรางวัล (เจ้าหน้าที่)', withOrg(base + 'desk.html'), false]
  ];
  $('links').innerHTML = items.map(([t, u, qr], i) => `<div class="stat" style="text-align:center">
    <div style="color:var(--gold2);font-weight:700">${esc(t)}</div>
    ${qr ? `<div class="qr" style="margin:10px auto"><img src="${qrImg(u)}" alt="QR"></div>
      <div><a class="btnlink darkbtn small" download="qr-${i ? 'result' : 'checkin'}.gif" href="${qrImg(u)}">ดาวน์โหลด QR</a></div>` : ''}
    <div class="note" style="word-break:break-all;margin-top:8px"><a href="${esc(u)}" target="_blank">${esc(u)}</a></div></div>`).join('');
}

/* ---------------- รายชื่อ ---------------- */
const HEAD = {
  code: ['employee_code', 'participant_code', 'code', 'id', 'emp_code', 'employee id', 'รหัสพนักงาน', 'รหัส', 'รหัสนักศึกษา', 'รหัสบุคลากร', 'เลขประจำตัว'],
  name: ['full_name', 'fullname', 'name', 'ชื่อ', 'ชื่อ-สกุล', 'ชื่อ-นามสกุล', 'ชื่อ - สกุล', 'ชื่อ - นามสกุล', 'ชื่อสกุล', 'ชื่อนามสกุล'],
  dept: ['department', 'dept', 'หน่วยงาน', 'แผนก', 'ฝ่าย', 'สังกัด'],
  phone: ['phone', 'tel', 'mobile', 'telephone', 'เบอร์โทร', 'เบอร์โทรศัพท์', 'โทรศัพท์', 'เบอร์'],
  note: ['note', 'remark', 'หมายเหตุ'],
  group: ['group', 'กลุ่ม', 'ประเภท']
};
const normHead = (h) => String(h ?? '').replace(/[\u200B-\u200D\uFEFF]/g, '').trim().toLowerCase().replace(/\s+/g, ' ');
const headCol = (hdr, k) => hdr.findIndex(h => HEAD[k].includes(h));

/* อ่านไฟล์เป็นตาราง (แถว x คอลัมน์ เป็นข้อความ): รองรับ .xlsx/.xls และ CSV (UTF-8 / Windows-874) */
const XLSX_URL = 'https://cdn.sheetjs.com/xlsx-0.20.3/package/xlsx.mjs';
let xlsxLib = null;
async function readTable(f) {
  const name = f.name.toLowerCase(), buf = await f.arrayBuffer(), head = new Uint8Array(buf.slice(0, 4));
  const isZip = head[0] === 0x50 && head[1] === 0x4B;                 // .xlsx
  const isOle = head[0] === 0xD0 && head[1] === 0xCF;                 // .xls เก่า
  if (isZip || isOle || /\.xlsx?$/.test(name)) {
    if (!xlsxLib) { try { xlsxLib = await import(XLSX_URL); } catch (e) { throw new Error('โหลดตัวอ่านไฟล์ Excel ไม่สำเร็จ (ตรวจอินเทอร์เน็ต) หรือบันทึกไฟล์เป็น CSV แทน'); } }
    const wb = xlsxLib.read(buf, { type: 'array', cellDates: true });
    const sheets = wb.SheetNames.map(n => xlsxLib.utils.sheet_to_json(wb.Sheets[n], { header: 1, raw: true, defval: '', blankrows: false }));
    const cellText = (v) => {
      if (v == null) return '';
      if (typeof v === 'number') return Number.isInteger(v) ? v.toLocaleString('en-US', { useGrouping: false, maximumFractionDigits: 0 }) : String(v);
      if (v instanceof Date) return v.toISOString().slice(0, 10);
      return String(v);
    };
    const tables = sheets.map(rows => rows.map(r => r.map(cellText)));
    return { rows: tables.find(t => findHeader(t) >= 0) || tables[0] || [], excel: true, tables, names: wb.SheetNames };
  }
  let text = new TextDecoder('utf-8').decode(buf);
  if (text.includes('\uFFFD')) { try { text = new TextDecoder('windows-874').decode(buf); } catch (e) { /* ใช้ UTF-8 */ } }   // CSV ภาษาไทยจาก Excel รุ่นเก่า
  const first = text.split(/\r?\n/, 1)[0] || '';
  const delim = [',', ';', '\t'].sort((a, b) => first.split(b).length - first.split(a).length)[0];   // คั่นด้วย , ; หรือแท็บ
  return { rows: parseCsv(text, delim), excel: false };
}
/** หาแถวหัวตาราง (ใน 20 แถวแรก) ที่มีคอลัมน์รหัสและชื่อ */
function findHeader(rows) {
  for (let i = 0; i < Math.min(20, rows.length); i++) {
    const h = rows[i].map(normHead);
    if (headCol(h, 'code') >= 0 && headCol(h, 'name') >= 0) return i;
  }
  return -1;
}
/** Excel ตัดเลข 0 หน้าเบอร์มือถือเมื่อเก็บเป็นตัวเลข: 812345678 -> 0812345678 */
const fixPhone = (s) => { s = String(s || '').trim(); return /^[1-9]\d{8}$/.test(s) ? '0' + s : s; };

/* อัปโหลดรายชื่อ: เลือกไฟล์ -> หน้าต่างตรวจสอบ -> ยืนยันนำเข้า */
let imp = null;   // { all, ix, fileName, newGroupNames }
async function previewCsv() {
  const f = $('csvFile').files[0]; if (!f) return;
  await ensurePeople();                          // ต้องรู้รายชื่อเดิมเพื่อเทียบ
  if (people.some(p => normCode(p.code) !== p.code)) {
    $('csvFile').value = '';
    return toast('พบรหัสเดิมที่มีอักขระซ่อน กรุณากด "ตรวจและซ่อมรหัส" ที่แท็บ ล้างข้อมูล ก่อนนำเข้า (กันรายชื่อซ้ำ)');
  }
  let rows, excel = false;
  try { ({ rows, excel } = await readTable(f)); } catch (e) { $('csvFile').value = ''; return toast(e.message || 'อ่านไฟล์ไม่ได้'); }
  $('csvFile').value = '';                       // เลือกไฟล์เดิมซ้ำได้
  const hi = findHeader(rows);
  if (hi < 0) return toast('ไม่พบคอลัมน์รหัสพนักงานและชื่อ (เช่น employee_code / รหัสพนักงาน และ full_name / ชื่อ-สกุล) ลองใช้เทมเพลต');
  const hdr = rows[hi].map(normHead), headLine = hi + 1;
  rows = rows.slice(hi + 1);
  if (!rows.length) return toast('ไฟล์ไม่มีข้อมูล');
  const col = (k) => headCol(hdr, k);
  const ix = { code: col('code'), name: col('name'), dept: col('dept'), phone: col('phone'), note: col('note'), group: col('group') };
  const seen = new Set(), all = [];
  const byCode = Object.fromEntries(people.map(p => [p.code, p]));
  const gByName = Object.fromEntries((settings.groups || []).map(g => [g.name.trim().toLowerCase(), g]));
  const gName = Object.fromEntries((settings.groups || []).map(g => [g.id, g.name]));
  const newGroupNames = new Set();
  rows.forEach((r, i) => {
    const get = (k) => ix[k] >= 0 ? String(r[ix[k]] || '').trim() : '';
    const it = { line: headLine + i + 1, code: normCode(get('code')), name: get('name').replace(/\s+/g, ' '), department: get('dept'), phone: excel ? fixPhone(get('phone')) : get('phone'), note: get('note'), groupName: get('group') };
    if (!it.code && !it.name && !it.department) return;          // แถวว่าง
    if (!it.code) it.reason = 'ไม่มีรหัส';
    else if (!validCode(it.code)) it.reason = 'รหัสมีช่องว่างหรือ /';
    else if (!it.name) it.reason = 'ไม่มีชื่อ';
    else if (seen.has(it.code)) it.reason = 'รหัสซ้ำในไฟล์';
    if (it.reason) { it.status = 'skip'; all.push(it); return; }
    seen.add(it.code);
    if (it.groupName && !gByName[it.groupName.toLowerCase()]) newGroupNames.add(it.groupName);
    const old = byCode[it.code];
    if (!old) { it.status = 'new'; all.push(it); return; }
    const oldPhone = (privates[it.code] || {}).phone || '';
    const oldGroup = gName[old.group] || '';
    it.changed = {
      name: it.name !== (old.name || ''), department: it.department !== (old.department || ''),
      phone: it.phone !== oldPhone, note: it.note !== (old.note || ''),
      group: ix.group >= 0 && it.groupName.toLowerCase() !== oldGroup.toLowerCase()
    };
    it.status = Object.values(it.changed).some(Boolean) ? 'update' : 'same';
    all.push(it);
  });
  if (!all.length) return toast('ไฟล์ไม่มีข้อมูล');
  imp = { all, ix, fileName: f.name, newGroupNames: [...newGroupNames] };
  const n = (s) => all.filter(x => x.status === s).length;
  $('impFile').textContent = f.name + ' • ' + all.length + ' แถว';
  $('impStats').innerHTML = `<div class="stat">เพิ่มใหม่<b>${n('new')}</b></div><div class="stat">อัปเดต<b>${n('update')}</b></div>
    <div class="stat">ข้อมูลเดิม<b>${n('same')}</b></div><div class="stat">ข้าม (ไม่ถูกต้อง)<b style="color:${n('skip') ? 'var(--red)' : 'inherit'}">${n('skip')}</b></div>`;
  $('impGroups').innerHTML = imp.newGroupNames.length ? 'จะสร้างกลุ่มใหม่: ' + imp.newGroupNames.map(g => `<span class="gtag">${esc(g)}</span>`).join('') : '';
  const ok = n('new') + n('update');
  $('impConfirm').disabled = !ok;
  $('impConfirm').textContent = ok ? `ยืนยันนำเข้า ${ok} รายการ` : 'ไม่มีรายการที่ต้องนำเข้า';
  $('impFilter').value = n('skip') ? 'skip' : ''; $('impSearch').value = '';
  renderImp();
  $('impModal').classList.remove('hidden'); document.body.classList.add('modal-open');
}
function renderImp() {
  if (!imp) return;
  const f = $('impFilter').value, q = $('impSearch').value.trim().toLowerCase();
  const list = imp.all.filter(x => (!f || x.status === f) && (!q || [x.code, x.name, x.department, x.phone, x.note, x.groupName].join(' ').toLowerCase().includes(q)));
  const shown = list.slice(0, 500);
  const ST = { new: '<span class="status ok">ใหม่</span>', update: '<span class="status warn">อัปเดต</span>', same: '<span class="status">เดิม</span>' };
  const cell = (it, k, v) => `<td${it.changed && it.changed[k] ? ' style="background:color-mix(in srgb,var(--gold) 22%,transparent)"' : ''}>${esc(v)}</td>`;
  $('impRows').innerHTML = shown.map(it => `<tr>
    <td class="note">${it.line}</td>
    <td>${it.status === 'skip' ? `<span class="status bad">ข้าม</span><br><span class="note bad">${esc(it.reason)}</span>` : ST[it.status]}</td>
    <td>${esc(it.code)}</td>${cell(it, 'name', it.name)}${cell(it, 'department', it.department)}${cell(it, 'phone', it.phone)}${cell(it, 'note', it.note)}${cell(it, 'group', it.groupName)}</tr>`).join('')
    || '<tr><td colspan="8" class="muted">ไม่มีรายการ</td></tr>';
  $('impInfo').textContent = `แสดง ${shown.length} จาก ${list.length} รายการ` + (list.length > 500 ? ' (ค้นหาเพื่อกรอง)' : '');
}
async function confirmImport() {
  if (!imp) return;
  const items = imp.all.filter(x => x.status === 'new' || x.status === 'update');
  if (!items.length) return;
  const ix = imp.ix, btn = $('impConfirm'); btn.disabled = true; btn.textContent = 'กำลังนำเข้า...';
  // ชื่อกลุ่มใน CSV -> id (สร้างกลุ่มใหม่ให้อัตโนมัติ)
  const groups = [...(settings.groups || [])];
  const byName = Object.fromEntries(groups.map(g => [g.name.trim().toLowerCase(), g.id]));
  let newGroups = 0;
  items.forEach(it => {
    const n = (it.groupName || '').trim();
    if (!n) { it.group = ''; return; }
    let id = byName[n.toLowerCase()];
    if (!id) { id = 'g' + uid().slice(0, 10); groups.push({ id, name: n }); byName[n.toLowerCase()] = id; newGroups++; }
    it.group = id;
  });
  try {
    if (newGroups) await setDoc(doc(db, P('settings'), 'event'), { groups }, { merge: true });
    let added = 0, updated = 0;
    for (let i = 0; i < items.length; i += 200) {
      const b = writeBatch(db);
      items.slice(i, i + 200).forEach(it => {
        const pub = { name: it.name, department: it.department, phoneMasked: maskPhone(it.phone), note: it.note, updatedAt: serverTimestamp() };
        if (ix.group >= 0) pub.group = it.group;          // มีคอลัมน์กลุ่ม = ตั้งตามไฟล์
        if (it.status === 'update') { b.update(doc(db, P('people'), it.code), pub); updated++; }
        else { b.set(doc(db, P('people'), it.code), { group: '', ...pub, checkedIn: false, checkedInAt: null, win: null, createdAt: serverTimestamp() }); added++; }
        b.set(doc(db, P('people_private'), it.code), { phone: it.phone });
      });
      await b.commit();
      btn.textContent = `กำลังนำเข้า ${Math.min(i + 200, items.length)}/${items.length}...`;
    }
    const skipped = imp.all.filter(x => x.status === 'skip').length;
    $('importMsg').textContent = `นำเข้าจาก ${imp.fileName}: เพิ่มใหม่ ${added} • อัปเดต ${updated}` + (newGroups ? ` • สร้างกลุ่มใหม่ ${newGroups}` : '') + (skipped ? ` • ข้าม ${skipped} แถว` : '');
    toast('นำเข้ารายชื่อสำเร็จ');
    imp = null; $('impModal').classList.add('hidden'); document.body.classList.remove('modal-open');
  } catch (e) { showErr(e); btn.disabled = false; btn.textContent = `ยืนยันนำเข้า ${items.length} รายการ`; }
}

/* ---------- เพิ่มรายชื่อทีละคน ---------- */
function hintOne() {
  const code = normCode($('aCode').value), p = people.find(x => x.code === code);
  $('aHint').textContent = !code ? '' : !validCode(code) ? 'รหัสห้ามมีช่องว่างหรือ /' : p ? `มีรหัสนี้แล้ว: ${p.name}${p.department ? ' • ' + p.department : ''} (กดเพิ่ม = แก้ไขข้อมูล)` : '';
  $('addOne').textContent = p ? 'บันทึกการแก้ไข' : 'เพิ่มรายชื่อ';
}
async function addOne() {
  await ensurePeople();
  const code = normCode($('aCode').value), name = $('aName').value.trim().replace(/\s+/g, ' ');
  const department = $('aDept').value.trim(), phone = $('aPhone').value.trim(), note = $('aNote').value.trim(), group = $('aGroup').value;
  if (!code) { $('aCode').focus(); return toast('กรอกรหัสพนักงาน'); }
  if (!validCode(code)) { $('aCode').focus(); return toast('รหัสห้ามมีช่องว่างหรือ /'); }
  if (!name) { $('aName').focus(); return toast('กรอกชื่อ-สกุล'); }
  const old = people.find(x => x.code === code);
  if (old && !confirm(`รหัส ${code} มีอยู่แล้ว (${old.name})\nต้องการแก้ไขข้อมูลเป็น "${name}" ใช่ไหม?\n(สถานะเช็คอินและรางวัลคงเดิม)`)) return;
  const btn = $('addOne'); btn.disabled = true;
  try {
    const b = writeBatch(db), ref = doc(db, P('people'), code);
    const pub = { name, department, phoneMasked: maskPhone(phone), note, group, updatedAt: serverTimestamp() };
    if (old) {
      if ($('aCheckin').checked && !old.checkedIn) Object.assign(pub, { checkedIn: true, checkedInAt: serverTimestamp() });
      b.update(ref, pub);
    } else {
      const ci = $('aCheckin').checked;
      b.set(ref, { ...pub, checkedIn: ci, checkedInAt: ci ? serverTimestamp() : null, win: null, createdAt: serverTimestamp() });
    }
    b.set(doc(db, P('people_private'), code), { phone });
    await b.commit();
    toast(old ? `แก้ไขข้อมูล ${name} แล้ว` : `เพิ่ม ${name} แล้ว` + ($('aCheckin').checked ? ' (เช็คอินแล้ว)' : ''));
    ['aCode', 'aName', 'aDept', 'aPhone', 'aNote'].forEach(id => $(id).value = '');   // กลุ่มและติ๊กเช็คอินคงไว้ เพิ่มคนถัดไปได้เร็ว
    hintOne(); $('aCode').focus();
    if (!peopleLoaded) refreshCounts();
  } catch (e) { showErr(e); } finally { btn.disabled = false; }
}

function filteredPeople() {
  const q = $('pSearch').value.trim().toLowerCase(), f = $('pFilter').value, g = $('pGroup').value;
  return people.filter(p => {
    if (g === '__none' && p.group) return false;
    if (g && g !== '__none' && p.group !== g) return false;
    if (f === 'in' && !p.checkedIn) return false;
    if (f === 'out' && p.checkedIn) return false;
    if (f === 'won' && !(p.win && ['pending', 'claimed'].includes(p.win.status))) return false;
    if (!q) return true;
    return [p.code, p.name, p.department, (privates[p.code] || {}).phone].join(' ').toLowerCase().includes(q);
  }).sort((a, b) => String(a.code).localeCompare(String(b.code), 'th', { numeric: true }));
}
/** เช็คอินทุกคนที่ยังไม่เช็คอิน (ถ้ามีการค้นหา/กรองอยู่ = เฉพาะรายชื่อที่แสดง) */
async function checkinAll() {
  await ensurePeople();
  const filtered = !!($('pSearch').value.trim() || $('pGroup').value || $('pFilter').value);
  const list = (filtered ? filteredPeople() : people).filter(p => !p.checkedIn);
  if (!list.length) return toast(filtered ? 'รายชื่อที่แสดงเช็คอินครบแล้ว' : 'ทุกคนเช็คอินแล้ว');
  if (!confirm(`เช็คอินให้ ${list.length} คน${filtered ? ' (เฉพาะรายชื่อที่ค้นหา/กรองอยู่)' : ' (ทุกคนที่ยังไม่เช็คอิน)'} ?\nทุกคนจะมีสิทธิ์ลุ้นรางวัลทันที`)) return;
  const btn = $('checkinAll'); btn.disabled = true;
  try {
    for (let i = 0; i < list.length; i += 400) {
      const b = writeBatch(db);
      list.slice(i, i + 400).forEach(p => b.update(doc(db, P('people'), p.code), { checkedIn: true, checkedInAt: serverTimestamp() }));
      await b.commit();
      btn.textContent = `กำลังเช็คอิน ${Math.min(i + 400, list.length)}/${list.length}...`;
    }
    toast(`เช็คอินแล้ว ${list.length} คน`);
    if (!peopleLoaded) refreshCounts();
  } catch (e) { showErr(e); } finally { btn.disabled = false; renderCheckinAllLabel(); }
}
function renderCheckinAllLabel() {
  const filtered = !!($('pSearch').value.trim() || $('pGroup').value || $('pFilter').value);
  const n = (filtered ? filteredPeople() : people).filter(p => !p.checkedIn).length;
  $('checkinAll').textContent = filtered ? `เช็คอินรายชื่อที่แสดง (${n})` : `เช็คอินทั้งหมด (${n})`;
  $('checkinAll').disabled = !n;
}
function renderPeople() {
  renderCheckinAllLabel();
  const list = filteredPeople(), shown = list.slice(0, 300);
  const dirty = people.filter(p => normCode(p.code) !== p.code).length;
  $('pInfo').innerHTML = esc(`แสดง ${shown.length} จาก ${list.length} รายชื่อ` + (list.length > 300 ? ' (ค้นหาเพื่อกรอง)' : ''))
    + (dirty ? ` • <b class="bad">พบรหัสที่มีอักขระซ่อน ${dirty} รายการ (ค้นจากมือถือไม่เจอ) ซ่อมได้ที่แท็บ "ล้างข้อมูล" > ซ่อมรหัส</b>` : '');
  $('pRows').innerHTML = shown.map(p => {
    const w = p.win;
    const win = (p.game ? `<span class="gtag">🎲 ${esc(p.game.itemName)}</span> ` : '') + (w ? `<span class="status ${STATUS_CLS[w.status] || ''}">${esc(w.prizeName)} • ${STATUS_TH[w.status] || esc(w.status)}</span>` : (p.game ? '' : '<span class="note">-</span>'));
    return `<tr><td>${esc(p.code)}</td><td>${esc(p.name)}<br><span class="note">${esc(p.department || '')}</span></td>
      <td><select data-grp="${esc(p.code)}" style="min-width:120px;padding:6px">${groupOptions(p.group)}</select></td>
      <td>${esc((privates[p.code] || {}).phone || '')}</td><td>${esc(p.note || '')}</td>
      <td>${p.checkedIn ? `<span class="status ok">เช็คอินแล้ว</span><br><span class="note">${esc(fmtTime(p.checkedInAt))}</span>` : '<span class="status">ยังไม่มา</span>'}</td>
      <td>${win}</td>
      <td class="row" style="flex-wrap:nowrap"><button class="${p.checkedIn ? 'darkbtn' : 'gold'} small" data-ci="${esc(p.code)}">${p.checkedIn ? 'ยกเลิกเช็คอิน' : 'เช็คอิน'}</button>
        <button class="danger small" data-del="${esc(p.code)}" ${w && w.status !== 'cancelled' ? 'disabled title="มีผลรางวัลอยู่"' : ''}>ลบ</button></td></tr>`;
  }).join('') || '<tr><td colspan="8" class="muted">ยังไม่มีรายชื่อ</td></tr>';
  $('pRows').querySelectorAll('[data-grp]').forEach(s => s.onchange = () => updateDoc(doc(db, P('people'), s.dataset.grp), { group: s.value }).then(() => toast('เปลี่ยนกลุ่มแล้ว')).catch(showErr));
  $('pRows').querySelectorAll('[data-ci]').forEach(b => b.onclick = () => toggleCheckin(b.dataset.ci));
  $('pRows').querySelectorAll('[data-del]').forEach(b => b.onclick = () => deletePerson(b.dataset.del));
}
async function toggleCheckin(code) {
  const p = people.find(x => x.code === code); if (!p) return;
  try { await updateDoc(doc(db, P('people'), code), p.checkedIn ? { checkedIn: false, checkedInAt: null } : { checkedIn: true, checkedInAt: serverTimestamp() }); }
  catch (e) { showErr(e); }
}
async function deletePerson(code) {
  if (!confirm('ลบรายชื่อ ' + code + ' ?')) return;
  try { const b = writeBatch(db); b.delete(doc(db, P('people'), code)); b.delete(doc(db, P('people_private'), code)); await b.commit(); toast('ลบแล้ว'); }
  catch (e) { showErr(e); }
}
async function exportPeople() {
  await ensurePeople();
  const gmap = Object.fromEntries((settings.groups || []).map(g => [g.id, g.name]));
  const rows = [['employee_code', 'full_name', 'department', 'phone', 'note', 'group', 'checked_in', 'checked_in_at', 'prize', 'prize_status']];
  filteredPeople().forEach(p => rows.push([p.code, p.name, p.department, (privates[p.code] || {}).phone || '', p.note, gmap[p.group] || '', p.checkedIn ? 'yes' : 'no', fmtTime(p.checkedInAt), p.win ? p.win.prizeName : '', p.win ? (STATUS_TH[p.win.status] || p.win.status) : '']));
  download('participants.csv', toCsv(rows));
}

/* ---------------- ของรางวัล ---------------- */
async function addPrize() {
  const name = $('nName').value.trim(), qty = parseInt($('nQty').value, 10), order = Number($('nOrder').value) || 0;
  if (!name || !(qty >= 1)) return toast('กรุณาระบุชื่อรางวัลและจำนวน (≥ 1)');
  const btn = $('addPrize'); btn.disabled = true;
  try {
    const id = uid(), file = $('nImg').files[0];
    const data = file ? await resizeImage(file) : '';
    const b = writeBatch(db);
    const groups = pillValues($('nGroups'));
    const kind = $('nKind').value === 'game' ? 'game' : 'prize';
    const category = $('nCat').value.trim(), sponsor = $('nSponsor').value.trim();
    b.set(doc(db, P('prizes'), id), { name, kind, quantity: qty, order, groups, category, sponsor, claimed: 0, pending: 0, hasImage: !!data, imageVer: data ? Date.now() : 0, createdAt: serverTimestamp() });
    if (data) b.set(doc(db, P('prizeImages'), id), { data });
    await b.commit();
    $('nName').value = ''; $('nSponsor').value = ''; $('nQty').value = 1; $('nOrder').value = order + 1; $('nImg').value = '';
    $('nImgPrev').classList.add('hidden'); $('nImgPrev').removeAttribute('src');
    $('nGroups').innerHTML = groupPills([]); bindPills($('nGroups'));
    toast('เพิ่มรายการแล้ว');
  } catch (e) { showErr(e); } finally { btn.disabled = false; }
}
async function prizeThumb(p) {
  const key = p.id + ':' + (p.imageVer || 0);
  if (!p.hasImage) return '';
  if (!(key in imgs)) {
    imgs[key] = '';
    try { const s = await getDoc(doc(db, P('prizeImages'), p.id)); imgs[key] = s.exists() ? s.data().data : ''; }
    catch (e) { /* ignore */ }
    renderPrizes();
  }
  return imgs[key];
}
const drafts = {};   // ค่าที่แก้ในการ์ดแต่ยังไม่บันทึก (ไม่หายเมื่อข้อมูลอัปเดตจากเซิร์ฟเวอร์)
function groupPills(selected) {
  const set = new Set(selected || []), gs = settings.groups || [];
  if (!gs.length) return '<span class="note">ยังไม่มีกลุ่ม: ทุกคนมีสิทธิ์</span>';
  return `<button type="button" class="pill ${set.size ? '' : 'on'}" data-all>ทุกกลุ่ม</button>`
    + gs.map(g => `<button type="button" class="pill ${set.has(g.id) ? 'on' : ''}" data-g="${esc(g.id)}">${esc(g.name)}</button>`).join('');
}
function bindPills(box, onChange) {
  box.querySelectorAll('.pill').forEach(b => b.onclick = () => {
    if (b.hasAttribute('data-all')) box.querySelectorAll('[data-g]').forEach(x => x.classList.remove('on'));
    else b.classList.toggle('on');
    const any = box.querySelector('[data-g].on');
    const all = box.querySelector('[data-all]'); if (all) all.classList.toggle('on', !any);
    onChange && onChange();
  });
}
const pillValues = (box) => [...box.querySelectorAll('[data-g].on')].map(x => x.dataset.g);
function bindSeg(seg, onChange) {
  seg.querySelectorAll('button').forEach(b => b.onclick = () => {
    if (b.disabled) return;
    seg.querySelectorAll('button').forEach(x => x.classList.toggle('on', x === b));
    onChange && onChange(b.dataset.k);
  });
}
function prizeCard(p) {
  const d = drafts[p.id] || {};
  const v = { name: d.name ?? p.name, quantity: d.quantity ?? p.quantity ?? 1, order: d.order ?? p.order ?? 0, kind: d.kind ?? (p.kind === 'game' ? 'game' : 'prize'), groups: d.groups ?? (p.groups || []), category: d.category ?? (p.category || ''), sponsor: d.sponsor ?? (p.sponsor || ''), seq: d.seq ?? seqText(p.seqNos) };
  const key = p.id + ':' + (p.imageVer || 0);
  if (p.hasImage && !(key in imgs)) prizeThumb(p);
  const src = d.preview || imgs[key];
  const used = (Number(p.claimed) || 0) + (Number(p.pending) || 0), game = v.kind === 'game';
  const lock = used ? 'disabled title="มีผลการสุ่มแล้ว เปลี่ยนประเภทไม่ได้"' : '';
  return `<div class="pcard ${drafts[p.id] ? 'dirty' : ''}" data-id="${esc(p.id)}">
    <label class="imgtile" title="คลิกเพื่อเปลี่ยนรูป">
      <input type="file" accept="image/*" hidden data-f="img">
      ${isImageData(src) ? `<img src="${src}" alt="">` : ''}<span class="tilehint">${isImageData(src) ? 'เปลี่ยนรูป' : '＋ รูป'}</span>
    </label>
    <div class="pbody">
      <div class="seg" data-f="kind"><button type="button" data-k="prize" class="${game ? '' : 'on'}" ${lock}>🏆 รางวัล</button><button type="button" data-k="game" class="${game ? 'on' : ''}" ${lock}>🎲 เกม</button></div>
      <input class="pname-in" data-f="name" value="${esc(v.name)}" placeholder="ชื่อ">
      <div class="mini">
        <label><span>${game ? 'จำนวนผู้เล่น' : 'จำนวนรางวัล'}</span><input data-f="quantity" type="number" min="${Math.max(1, used)}" value="${esc(v.quantity)}"></label>
        <label><span>ลำดับแสดง</span><input data-f="order" type="number" value="${esc(v.order)}"></label>
      </div>
      <div class="mini">
        <label><span>รอบ / หมวด</span><input data-f="category" value="${esc(v.category)}" list="catList" placeholder="-"></label>
        <label><span>ผู้สนับสนุน</span><input data-f="sponsor" value="${esc(v.sponsor)}" placeholder="-"></label>
      </div>
      ${game ? '' : `<div class="mini"><label style="grid-column:1/-1"><span>ลำดับรางวัลในไฟล์ (เช่น 1-30, 45)</span><input data-f="seq" value="${esc(v.seq)}" placeholder="-"></label></div>`}
      <div><div class="flabel">ผู้มีสิทธิ์ลุ้น</div><div class="pills" data-f="groups">${groupPills(v.groups)}</div></div>
    </div>
    <div class="pfoot">
      <div class="pstat">${game ? `<span>เลือกแล้ว <b>${p.claimed || 0}</b>/${p.quantity || 0}</span>`
        : `<span>รับแล้ว <b>${p.claimed || 0}</b></span><span>รอยืนยัน <b>${p.pending || 0}</b></span><span>เหลือ <b>${Math.max(0, (p.quantity || 0) - used)}</b></span>`}</div>
      <div class="acts">
        ${p.hasImage ? '<button class="iconbtn" data-noimg title="ลบรูป">ลบรูป</button>' : ''}
        <button class="iconbtn" data-delp ${used ? 'disabled title="มีผลการสุ่มแล้ว ลบไม่ได้"' : ''}>ลบ</button>
        <button class="gold small" data-save>${drafts[p.id] ? 'บันทึกการแก้ไข' : 'บันทึก'}</button>
      </div>
    </div>
  </div>`;
}
function renderPrizes() {
  const games = prizes.filter(p => p.kind === 'game'), items = prizes.filter(p => p.kind !== 'game');
  const sec = (title, list) => list.length ? `<div class="prsec">${title}<span class="cnt">${list.length} รายการ • ${list.reduce((n, p) => n + (Number(p.quantity) || 0), 0)} รางวัล</span></div><div class="prgrid">${list.map(prizeCard).join('')}</div>` : '';
  const cats = [...new Set(items.map(p => p.category || ''))];
  const itemSecs = cats.length > 1 || cats[0]
    ? cats.map(c => sec('🏆 ' + esc(c || 'ไม่ระบุรอบ/หมวด'), items.filter(p => (p.category || '') === c))).join('')
    : sec('🏆 ของรางวัล', items);
  $('prRows').innerHTML = (itemSecs + sec('🎲 เกม (สุ่มผู้เล่น)', games)) || '<p class="muted" style="margin-top:14px">ยังไม่มีรายการ เพิ่มรายการแรกด้านบน หรือนำเข้าจากไฟล์</p>';
  const nd = dupPrizes().length;
  $('dupNote').classList.toggle('hidden', !nd);
  $('dupNote').textContent = nd ? `⚠ มีของรางวัลซ้ำ ${nd} รายการ (น่าจะนำเข้าไฟล์ซ้ำ) กด "ลบรายการซ้ำ" เพื่อเก็บไว้รายการละ 1 ชุด` : '';
  $('catList').innerHTML = [...new Set(prizes.map(p => p.category).filter(Boolean))].map(c => `<option value="${esc(c)}">`).join('');
  // ฟอร์มเพิ่ม
  const keep = pillValues($('nGroups'));
  $('nGroups').innerHTML = groupPills(keep); bindPills($('nGroups'));
  $('prRows').querySelectorAll('.pcard[data-id]').forEach(card => {
    const id = card.dataset.id, f = (n) => card.querySelector(`[data-f="${n}"]`);
    const markDirty = () => {
      const kindBtn = f('kind').querySelector('.on');
      drafts[id] = { ...(drafts[id] || {}), name: f('name').value, quantity: f('quantity').value, order: f('order').value, category: f('category').value, sponsor: f('sponsor').value, seq: f('seq') ? f('seq').value : '', kind: kindBtn ? kindBtn.dataset.k : 'prize', groups: pillValues(f('groups')) };
      card.classList.add('dirty'); card.querySelector('[data-save]').textContent = 'บันทึกการแก้ไข';
    };
    ['name', 'quantity', 'order', 'category', 'sponsor', 'seq'].forEach(n => { if (f(n)) f(n).oninput = markDirty; });
    bindSeg(f('kind'), (k) => { markDirty(); card.querySelector('.mini span').textContent = k === 'game' ? 'จำนวนผู้เล่น' : 'จำนวนรางวัล'; });
    bindPills(f('groups'), markDirty);
    f('img').onchange = () => {
      const file = f('img').files[0]; if (!file) return;
      markDirty(); drafts[id].file = file; drafts[id].preview = URL.createObjectURL(file);
      const tile = card.querySelector('.imgtile'); tile.querySelector('img')?.remove();
      tile.insertAdjacentHTML('afterbegin', `<img src="${drafts[id].preview}" alt="">`);
    };
    card.querySelector('[data-save]').onclick = async () => {
      const d = drafts[id] || {};
      const ok = await savePrize(id, f('name').value, f('quantity').value, f('order').value, d.file, pillValues(f('groups')), (f('kind').querySelector('.on') || {}).dataset?.k, f('category').value, f('sponsor').value, f('seq') ? f('seq').value : null);
      if (ok) { delete drafts[id]; renderPrizes(); }
    };
    const del = card.querySelector('[data-delp]'); if (del) del.onclick = () => deletePrize(id);
    const n = card.querySelector('[data-noimg]'); if (n) n.onclick = () => removeImage(id);
  });
}
const isImagePreview = (s) => /^blob:/.test(String(s || ''));
async function savePrize(id, name, qty, order, file, groups, kind, category = '', sponsor = '', seq = null) {
  const p = prizes.find(x => x.id === id); if (!p) return;
  name = String(name).trim(); qty = parseInt(qty, 10);
  const used = (Number(p.claimed) || 0) + (Number(p.pending) || 0);
  if (!name || !(qty >= 1)) return toast('ชื่อและจำนวนไม่ถูกต้อง');
  if (qty < used) return toast(`จำนวนต้องไม่น้อยกว่า ${used} (มอบ/รอยืนยันไปแล้ว)`);
  try {
    const b = writeBatch(db);
    const upd = { name, quantity: qty, order: Number(order) || 0, groups: groups || [], category: String(category || '').trim(), sponsor: String(sponsor || '').trim() };
    if (seq != null) {
      const nums = parseSeq(seq);
      if (nums.length && nums.length !== qty && !confirm(`เลขลำดับมี ${nums.length} เลข แต่จำนวนรางวัลคือ ${qty} ต้องการบันทึกต่อหรือไม่?`)) return false;
      upd.seqNos = nums;
    }
    if (!used) upd.kind = kind === 'game' ? 'game' : 'prize';
    if (file) { const data = await resizeImage(file); b.set(doc(db, P('prizeImages'), id), { data }); upd.hasImage = true; upd.imageVer = Date.now(); }
    b.update(doc(db, P('prizes'), id), upd);
    await b.commit(); toast('บันทึกแล้ว'); return true;
  } catch (e) { showErr(e); return false; }
}
async function removeImage(id) {
  try { const b = writeBatch(db); b.delete(doc(db, P('prizeImages'), id)); b.update(doc(db, P('prizes'), id), { hasImage: false, imageVer: Date.now() }); await b.commit(); }
  catch (e) { showErr(e); }
}
async function deletePrize(id) {
  const p = prizes.find(x => x.id === id);
  if (!p || !confirm('ลบรางวัล "' + p.name + '" ?')) return;
  try { const b = writeBatch(db); b.delete(doc(db, P('prizes'), id)); b.delete(doc(db, P('prizeImages'), id)); await b.commit(); toast('ลบรางวัลแล้ว'); }
  catch (e) { showErr(e); }
}

/* ---------- นำเข้าของรางวัลจากไฟล์ ---------- */
// คอลัมน์: รอบ/หมวด, ชื่อรางวัล, จำนวน (ไม่มี = นับ 1 ต่อแถว แล้วรวมแถวที่ซ้ำ), ผู้สนับสนุน, ลำดับ, ประเภท (prize/game), กลุ่มผู้มีสิทธิ์
const PHEAD = {
  category: ['category', 'round', 'รอบ', 'รอบที่', 'หมวด', 'รอบ/หมวด', 'หมวดหมู่'],
  name: ['name', 'prize', 'prize_name', 'item', 'รายการ', 'ชื่อรางวัล', 'รางวัล', 'ของรางวัล', 'ชื่อ'],
  quantity: ['quantity', 'qty', 'count', 'จำนวน', 'จำนวนรางวัล'],
  sponsor: ['sponsor', 'ผู้สนับสนุน', 'สนับสนุนโดย', 'ผู้มอบ'],
  order: ['order', 'ลำดับ', 'ลำดับแสดง'],
  kind: ['kind', 'type', 'ประเภท'],
  groups: ['groups', 'group', 'กลุ่ม', 'ผู้มีสิทธิ์', 'กลุ่มผู้มีสิทธิ์'],
  seq: ['seq', 'seq_no', 'ลำดับในชีท 2569', 'ลำดับในชีท', 'ลำดับในไฟล์', 'ลำดับใน excel', 'ลำดับรางวัล', 'เลขลำดับ', 'เลขที่รางวัล'],
};
let prImp = null;
const cashAmt = (s) => { const m = String(s || '').replace(/,/g, '').match(/(?:เงินสด|เงินรางวัล|เงิน)\s*(\d+)\s*บาท/); return m ? m[1] : ''; };
const nameKey = (s) => String(s || '').replace(/\s+/g, '').toLowerCase();
async function previewPrizes() {
  const f = $('prFile').files[0]; if (!f) return;
  let rows, tables, names;
  try { ({ rows, tables, names } = await readTable(f)); } catch (e) { $('prFile').value = ''; return toast(e.message || 'อ่านไฟล์ไม่ได้'); }
  $('prFile').value = '';
  // หัวตาราง = แถว (ใน 20 แถวแรก) ที่มีคอลัมน์ชื่อรางวัล และตรงกับชื่อคอลัมน์ที่รู้จักมากที่สุด
  const headAt = (t) => {
    let best = -1, score = 0;
    for (let i = 0; i < Math.min(20, t.length); i++) {
      const h = t[i].map(normHead);
      if (!h.some(x => PHEAD.name.includes(x))) continue;
      const s = Object.values(PHEAD).filter(list => h.some(x => list.includes(x))).length;
      if (s > score) { score = s; best = i; }
    }
    return best;
  };
  if (tables) {   // Excel: เลือกชีตที่มีคอลัมน์ชื่อรางวัล (หลายชีต = ให้เลือก)
    const ok = tables.map((t, i) => headAt(t) >= 0 ? i : -1).filter(i => i >= 0);
    if (!ok.length) return toast('ไม่พบคอลัมน์ชื่อรางวัล (name / ชื่อรางวัล / รายการ) ลองใช้เทมเพลต');
    let pick = ok[0];
    if (ok.length > 1) {
      const ans = prompt('ไฟล์นี้มีหลายชีตที่เป็นรายการรางวัล พิมพ์ชื่อชีตที่ต้องการ:\n' + ok.map(i => '• ' + names[i]).join('\n'), names[ok[ok.length - 1]]);
      if (ans == null) return;
      const j = names.findIndex(n => n.trim() === ans.trim());
      if (j < 0 || !ok.includes(j)) return toast('ไม่พบชีต "' + ans + '"');
      pick = j;
    }
    rows = tables[pick];
  }
  const hi = headAt(rows);
  if (hi < 0) return toast('ไม่พบคอลัมน์ชื่อรางวัล (name / ชื่อรางวัล / รายการ) ลองใช้เทมเพลต');
  const hdr = rows[hi].map(normHead), col = (k) => hdr.findIndex(h => PHEAD[k].includes(h));
  const ix = Object.fromEntries(Object.keys(PHEAD).map(k => [k, col(k)]));
  const gByName = Object.fromEntries((settings.groups || []).map(g => [String(g.name).trim(), g.id]));
  const map = new Map(); const bad = [];
  const catName = (s) => String(s || '').trim().replace(/^รอบ\s*(ที่)?\s*/, 'รอบที่ ');
  let curCat = /^รอบ/.test(String(rows[hi][0] || '').trim()) ? catName(rows[hi][0]) : '';   // ไฟล์แบบแบ่งหัวข้อ "รอบที่ 1 / รอบ 2"
  rows.slice(hi + 1).forEach((r, i) => {
    const get = (k) => ix[k] >= 0 ? String(r[ix[k]] ?? '').trim() : '';
    const name = get('name').replace(/\s+/g, ' ');
    const first = String(r[0] ?? '').trim();
    if (/^รอบ/.test(first) && (!name || PHEAD.name.includes(normHead(name)))) { curCat = catName(first); return; }
    if (!name || PHEAD.name.includes(normHead(name))) return;
    let category = get('category');
    if (!category || /^\d+$/.test(category)) category = curCat;   // คอลัมน์ลำดับเลข ไม่ใช่ชื่อรอบ
    const qty = ix.quantity >= 0 ? parseInt(get('quantity').replace(/,/g, ''), 10) : 1;
    if (!(qty >= 1)) { bad.push(`บรรทัด ${hi + i + 2}: จำนวนไม่ถูกต้อง`); return; }
    const sponsor = get('sponsor').replace(/\s+/g, ' ');
    const kind = /game|เกม/i.test(get('kind')) ? 'game' : 'prize';
    const gnames = get('groups').split(/[,;|]/).map(s => s.trim()).filter(Boolean);
    const groups = gnames.map(n => gByName[n]).filter(Boolean);
    const unknownG = gnames.filter(n => !gByName[n] && !/ทุกกลุ่ม|ทั้งหมด|all/i.test(n));
    // เลขลำดับรางวัล: คอลัมน์ลำดับ (เช่น "1-30") หรือเลขในคอลัมน์แรกของไฟล์แบบหนึ่งแถวต่อหนึ่งรางวัล
    const seq = ix.seq >= 0 ? parseSeq(get('seq')) : (ix.quantity < 0 && /^\d+$/.test(first) ? [Number(first)] : []);
    const key = [category, name, sponsor, kind, groups.join(',')].join('\u0001');
    const o = map.get(key);
    if (o) { o.quantity += qty; o.seqNos.push(...seq); }
    else map.set(key, { category, name, sponsor, kind, groups, unknownG, quantity: qty, seqNos: seq, order: ix.order >= 0 ? Number(get('order')) || null : null });
  });
  const items = [...map.values()];
  if (!items.length) return toast('ไม่พบรายการของรางวัลในไฟล์');
  // รูปจากรางวัลเดิม: ชื่อเดียวกัน หรือยอดเงินสดเท่ากัน
  const withImg = prizes.filter(p => p.hasImage);
  items.forEach(it => {
    const src = withImg.find(p => nameKey(p.name) === nameKey(it.name)) || (cashAmt(it.name) && withImg.find(p => cashAmt(p.name) === cashAmt(it.name)));
    it.imgFrom = src ? src.id : ''; it.imgFromName = src ? src.name : '';
    const same = prizes.filter(p => nameKey(p.name) === nameKey(it.name) && (p.category || '') === it.category && (p.sponsor || '') === it.sponsor);
    it.dup = same.length > 0;
    it.seqNos = [...new Set(it.seqNos)].sort((a, b) => a - b);
    it.seqBad = it.seqNos.length > 0 && it.seqNos.length !== it.quantity;
    // รายการเดิมที่ยังไม่มีเลขลำดับ/ลำดับต่างไป = อัปเดตให้ (ไม่สร้างใหม่)
    it.updIds = same.filter(p => seqText(p.seqNos) !== seqText(it.seqNos) || (it.order != null && Number(p.order) !== Number(it.order))).map(p => p.id);
  });
  const maxOrder = prizes.reduce((m, p) => Math.max(m, Number(p.order) || 0), 0);
  items.forEach((it, i) => { if (it.order == null) it.order = maxOrder + i + 1; });
  prImp = items;
  const total = items.reduce((n, x) => n + x.quantity, 0), cats = [...new Set(items.map(x => x.category || '-'))];
  $('prImpFile').textContent = f.name;
  $('prImpStats').innerHTML = [['รายการ', items.length], ['รางวัลรวม', total], ['รอบ/หมวด', cats.length], ['มีรูปให้อัตโนมัติ', items.filter(x => x.imgFrom).length], ['ชื่อซ้ำกับที่มีอยู่', items.filter(x => x.dup).length]]
    .map(([k, v]) => `<div class="stat">${k}<b>${v}</b></div>`).join('');
  $('prImpRows').innerHTML = items.map((it, i) => `<tr><td class="note">${i + 1}</td><td>${esc(it.category || '-')}</td><td>${it.kind === 'game' ? '🎲 ' : ''}<b>${esc(it.name)}</b>${it.groups.length ? `<br><span class="note">สิทธิ์: ${esc(it.groups.map(g => (settings.groups.find(x => x.id === g) || {}).name).join(', '))}</span>` : ''}${it.unknownG.length ? `<br><span class="note bad">ไม่รู้จักกลุ่ม: ${esc(it.unknownG.join(', '))}</span>` : ''}</td>
    <td><b>${it.quantity}</b></td><td>${esc(it.sponsor || '-')}</td><td class="note">${esc(seqText(it.seqNos) || '-')}${it.seqBad ? '<br><span class="bad">จำนวนเลขไม่ตรงกับจำนวนรางวัล</span>' : ''}</td><td class="note">${it.imgFrom ? '✓ ' + esc(it.imgFromName) : '-'}</td><td>${it.dup ? (it.updIds.length ? '<span class="status warn">มีอยู่แล้ว • อัปเดตลำดับ</span>' : '<span class="status warn">มีอยู่แล้ว</span>') : '<span class="status ok">ใหม่</span>'}</td></tr>`).join('');
  $('prImpInfo').innerHTML = `${items.some(x => x.updIds.length) ? `รายการที่มีอยู่แล้ว ${items.filter(x => x.updIds.length).length} รายการ จะได้รับการอัปเดตเลขลำดับ (เมื่อติ๊ก "ข้ามรายการที่ซ้ำ") • ` : ''}ไฟล์มี <b>${items.length}</b> รายการ (รวม <b>${total}</b> รางวัล) ${prizes.length && !items.some(x => x.dup) ? `• รายการเดิม ${prizes.length} รายการยังอยู่ ลบเองได้ที่การ์ดรางวัล` : ''}${bad.length ? `<br><span class="bad">ข้าม ${bad.length} บรรทัด: ${esc(bad.slice(0, 5).join(' • '))}</span>` : ''}${items.some(x => x.dup) ? '<br><span class="bad">มีรายการที่ชื่อ/รอบ/ผู้สนับสนุนซ้ำกับที่มีอยู่ ถ้าไม่ติ๊ก "ข้ามรายการที่ซ้ำ" จะได้ 2 รายการ</span>' : ''}`;
  $('prImpConfirm').disabled = false;
  $('prSkipWrap').classList.toggle('hidden', !items.some(x => x.dup));
  $('prModal').classList.remove('hidden');
}
async function confirmPrizes() {
  if (!prImp) return;
  const skip = $('prImpSkip').checked;
  const items = skip ? prImp.filter(x => !x.dup) : prImp, useImg = $('prImpImg').checked, btn = $('prImpConfirm');
  const upds = skip ? prImp.filter(x => x.dup && x.updIds.length) : [];
  if (!items.length && !upds.length) { $('prModal').classList.add('hidden'); prImp = null; return toast('ทุกรายการมีอยู่แล้ว ไม่มีอะไรต้องเปลี่ยน'); }
  btn.disabled = true;
  try {
    const imgData = {};
    if (useImg) for (const id of new Set(items.map(x => x.imgFrom).filter(Boolean))) {
      try { const s = await getDoc(doc(db, P('prizeImages'), id)); if (s.exists()) imgData[id] = s.data().data; } catch (e) { /* ข้ามรูป */ }
    }
    const ops = [];
    upds.forEach(it => it.updIds.forEach(id => ops.push(b => b.update(doc(db, P('prizes'), id), { seqNos: it.seqNos, ...(it.order != null ? { order: it.order } : {}) }))));
    for (const it of items) {
      const id = uid(), img = useImg && imgData[it.imgFrom];
      ops.push(b => b.set(doc(db, P('prizes'), id), { name: it.name, kind: it.kind, quantity: it.quantity, order: it.order, groups: it.groups, category: it.category, sponsor: it.sponsor, seqNos: it.seqNos,
        claimed: 0, pending: 0, hasImage: !!img, imageVer: img ? Date.now() : 0, createdAt: serverTimestamp() }));
      if (img) ops.push(b => b.set(doc(db, P('prizeImages'), id), { data: img }));
    }
    // รูปเป็นข้อมูลขนาดใหญ่: แบ่ง batch ละไม่เกิน 40 รายการ กันเกินขนาด request
    for (let i = 0; i < ops.length; i += 40) {
      const b = writeBatch(db); ops.slice(i, i + 40).forEach(fn => fn(b)); await b.commit();
      $('prImpInfo').textContent = `กำลังบันทึก... ${Math.min(i + 40, ops.length)}/${ops.length}`;
    }
    $('prModal').classList.add('hidden'); prImp = null;
    toast(`นำเข้าของรางวัล ${items.length} รายการ` + (upds.length ? ` • อัปเดตลำดับ ${upds.length} รายการ` : '') + ' แล้ว');
  } catch (e) { showErr(e); btn.disabled = false; }
}

const prizeKey = (p) => [p.kind === 'game' ? 'game' : 'prize', p.category || '', nameKey(p.name), (p.sponsor || '').trim(), Number(p.quantity) || 0, (p.groups || []).slice().sort().join(',')].join('\u0001');
function dupPrizes() {
  const seen = new Map(), extra = [];
  [...prizes].sort((a, b) => (Number(a.order) || 0) - (Number(b.order) || 0) || String(a.id).localeCompare(String(b.id))).forEach(p => {
    const k = prizeKey(p);
    if (!seen.has(k)) { seen.set(k, p); return; }
    const keep = seen.get(k), used = (p) => (Number(p.claimed) || 0) + (Number(p.pending) || 0);
    if (used(p) && !used(keep)) { seen.set(k, p); extra.push(keep); } else if (!used(p)) extra.push(p);
  });
  return extra.filter(p => !((Number(p.claimed) || 0) + (Number(p.pending) || 0)));
}
async function dedupePrizes() {
  const extra = dupPrizes();
  if (!extra.length) return toast('ไม่พบรายการซ้ำ');
  if (!confirm(`พบรายการซ้ำ ${extra.length} รายการ (ชื่อ รอบ ผู้สนับสนุน และจำนวนเหมือนกัน และยังไม่มีผลการสุ่ม)\nลบรายการซ้ำเหล่านี้ เก็บไว้รายการละ 1 ชุด?\n\nการลบย้อนกลับไม่ได้`)) return;
  try {
    for (let i = 0; i < extra.length; i += 200) {
      const b = writeBatch(db);
      extra.slice(i, i + 200).forEach(p => { b.delete(doc(db, P('prizes'), p.id)); if (p.hasImage) b.delete(doc(db, P('prizeImages'), p.id)); });
      await b.commit();
    }
    toast(`ลบรายการซ้ำ ${extra.length} รายการแล้ว`);
  } catch (e) { showErr(e); }
}

/** อัปโหลดรูปหลายรูป: จับคู่ชื่อไฟล์ (ไม่รวมนามสกุล) กับชื่อรางวัล */
async function bulkImages() {
  const files = [...$('imgBulk').files]; $('imgBulk').value = '';
  if (!files.length) return;
  const onlyMissing = $('imgBulkMissing').checked;
  const plan = [], miss = [];
  files.forEach(f => {
    const key = nameKey(f.name.replace(/\.[^.]+$/, '').normalize('NFC'));
    const ps = prizes.filter(p => nameKey(String(p.name).normalize('NFC')) === key && (!onlyMissing || !p.hasImage));
    if (ps.length) plan.push({ f, ps }); else if (!prizes.some(p => nameKey(String(p.name).normalize('NFC')) === key)) miss.push(f.name);
  });
  const nP = plan.reduce((n, x) => n + x.ps.length, 0);
  if (!nP) return toast(miss.length ? 'ไม่พบรางวัลที่ชื่อตรงกับชื่อไฟล์' : 'ทุกรางวัลที่ตรงกันมีรูปแล้ว');
  if (!confirm(`ใส่รูป ${plan.length} ไฟล์ ให้รางวัล ${nP} รายการ${onlyMissing ? ' (เฉพาะที่ยังไม่มีรูป)' : ' (รูปเดิมจะถูกแทนที่)'}` +
    (miss.length ? `\n\nไฟล์ที่ไม่ตรงกับชื่อรางวัลใด (${miss.length}): ${miss.slice(0, 8).join(', ')}${miss.length > 8 ? ' …' : ''}` : '') + '\n\nดำเนินการต่อ?')) return;
  let done = 0;
  try {
    for (const x of plan) {
      const data = await resizeImage(x.f);
      const b = writeBatch(db), ver = Date.now();
      x.ps.forEach(p => { b.set(doc(db, P('prizeImages'), p.id), { data }); b.update(doc(db, P('prizes'), p.id), { hasImage: true, imageVer: ver }); });
      await b.commit();
      done += x.ps.length;
      toast(`กำลังใส่รูป ${done}/${nP}...`);
    }
    toast(`ใส่รูปให้รางวัล ${done} รายการแล้ว`);
  } catch (e) { showErr(e); }
}

/* ---------------- ผู้ได้รับรางวัล ---------------- */
function renderWinners() {
  const f = $('wFilter').value;
  const list = winners.filter(w => !f || w.status === f);
  $('wRows').innerHTML = list.map(w => `<tr><td class="note">${esc(fmtTime(w.drawnAt))}</td><td>${w.type === 'game' ? '🎲 ' : ''}${esc(w.prizeName)}${seqLabel(w) ? `<br><span class="seqtag">${esc(seqLabel(w))}</span>` : ''}</td><td>${esc(w.code)}</td>
    <td>${esc(w.name)}<br><span class="note">${esc(w.department || '')}</span></td>
    <td><span class="status ${STATUS_CLS[w.status] || ''}">${STATUS_TH[w.status] || esc(w.status)}</span>${w.decidedBy ? `<br><span class="note">${esc(w.decidedBy)}</span>` : ''}</td>
    <td>${w.status !== 'cancelled' ? `<button class="darkbtn small" data-restore="${esc(w.id)}">${w.type === 'game' ? 'ยกเลิก (ให้สุ่มเกมได้อีก)' : 'คืนสิทธิ์'}</button>` : ''}</td></tr>`).join('')
    || '<tr><td colspan="6" class="muted">ยังไม่มีผลการจับรางวัล</td></tr>';
  $('wRows').querySelectorAll('[data-restore]').forEach(b => b.onclick = () => restoreWinner(b.dataset.restore));
}
async function restoreWinner(id) {
  const w = winners.find(x => x.id === id);
  if (!w || !confirm(`ยกเลิกผล "${w.prizeName}" ของ ${w.name} และคืนสิทธิ์ให้ลุ้นใหม่?`)) return;
  try {
    await runTransaction(db, async (tx) => {
      const wr = doc(db, P('winners'), id), ws = await tx.get(wr);
      if (!ws.exists()) throw new Error('ไม่พบรายการ');
      const d = ws.data(); if (d.status === 'cancelled') return;
      const pr = doc(db, P('prizes'), d.prizeId), pe = doc(db, P('people'), d.code), sr = doc(db, P('stage'), 'current');
      const ps = await tx.get(pr), pes = await tx.get(pe), st = await tx.get(sr);
      tx.update(wr, { status: 'cancelled', decidedAt: serverTimestamp(), decidedBy: me });
      if (d.type === 'game') { if (pes.exists() && pes.data().game && pes.data().game.roundId === d.roundId) tx.update(pe, { game: null }); }
      else if (pes.exists() && pes.data().win && pes.data().win.roundId === d.roundId) tx.update(pe, { win: null });
      if (ps.exists()) {
        const pd = ps.data();
        if (d.status === 'picked') tx.update(pr, { claimed: Math.max(0, (Number(pd.claimed) || 0) - 1) });
        if (d.status === 'pending') tx.update(pr, { pending: Math.max(0, (Number(pd.pending) || 0) - 1) });
        if (d.status === 'claimed') tx.update(pr, { claimed: Math.max(0, (Number(pd.claimed) || 0) - 1) });
      }
      if (st.exists() && st.data().roundId === d.roundId) {
        tx.update(sr, { winners: (st.data().winners || []).map(x => x.code === d.code ? { ...x, status: 'forfeited' } : x) });
      }
    });
    toast('คืนสิทธิ์แล้ว');
  } catch (e) { showErr(e); }
}
async function exportWinners() {
  await Promise.all([ensureWinners(), ensurePeople()]);
  const rows = [['drawn_at', 'type', 'prize', 'round', 'seq_no', 'employee_code', 'full_name', 'department', 'phone', 'status', 'decided_at', 'decided_by']];
  winners.filter(w => !$('wFilter').value || w.status === $('wFilter').value)
    .forEach(w => rows.push([fmtTime(w.drawnAt), w.type === 'game' ? 'game' : 'prize', w.prizeName, w.seqCat || '', w.seq ?? '', w.code, w.name, w.department, (privates[w.code] || {}).phone || '', STATUS_TH[w.status] || w.status, fmtTime(w.decidedAt), w.decidedBy || '']));
  download('winners.csv', toCsv(rows));
}

/* ---------------- ผู้ใช้งาน ---------------- */
function renderUsers() {
  $('uRows').innerHTML = roles.map(r => `<tr><td>${esc(r.email)}</td><td><span class="status ${r.role === 'admin' ? 'ok' : ''}">${esc(r.role)}</span></td>
    <td>${r.email === me ? '<span class="note">บัญชีของคุณ</span>' : `<button class="danger small" data-rm="${esc(r.email)}">ถอนสิทธิ์</button>`}</td></tr>`).join('');
  $('uRows').querySelectorAll('[data-rm]').forEach(b => b.onclick = async () => {
    if (!confirm('ถอนสิทธิ์ ' + b.dataset.rm + ' ?')) return;
    try { await deleteDoc(doc(db, P('roles'), b.dataset.rm)); toast('ถอนสิทธิ์แล้ว'); } catch (e) { showErr(e); }
  });
}
async function addUser() {
  const email = $('uEmail').value.trim().toLowerCase(), pass = $('uPass').value, role = $('uRole').value;
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return toast('อีเมลไม่ถูกต้อง');
  const btn = $('addUser'); btn.disabled = true;
  try {
    if (pass) {
      // ใช้ Firebase app แยก เพื่อสร้างบัญชีโดยไม่ทำให้ Admin หลุดจากระบบ
      const sec = getApps().find(a => a.name === 'secondary') || initializeApp(firebaseConfig, 'secondary');
      const a2 = getAuth(sec);
      try { await createUserWithEmailAndPassword(a2, email, pass); }
      catch (e) { if (e.code !== 'auth/email-already-in-use') throw e; toast('บัญชีมีอยู่แล้ว จะเพิ่มเฉพาะสิทธิ์'); }
      await signOut(a2).catch(() => {});
    }
    await setDoc(doc(db, P('roles'), email), { role, addedBy: me, addedAt: serverTimestamp() });
    $('uEmail').value = ''; $('uPass').value = '';
    toast('เพิ่มผู้ใช้ ' + email + ' (' + role + ') แล้ว');
  } catch (e) { showErr(e); } finally { btn.disabled = false; }
}

/* ---------------- ล้างข้อมูล ---------------- */
function confirmWord(word, what) {
  const v = prompt(`${what}\nพิมพ์ ${word} เพื่อยืนยัน`);
  return v !== null && v.trim().toUpperCase() === word;
}
async function commitChunks(ops) {
  for (let i = 0; i < ops.length; i += 400) {
    const b = writeBatch(db);
    ops.slice(i, i + 400).forEach(fn => fn(b));
    await b.commit();
    $('toolMsg').textContent = `กำลังดำเนินการ ${Math.min(i + 400, ops.length)}/${ops.length}...`;
  }
}
async function resetDraws() {
  await ensurePeople();
  if (!confirmWord('RESET', 'ล้างผลการจับรางวัลทั้งหมด (ทุกคนกลับมามีสิทธิ์ลุ้น และจำนวนรางวัลกลับเป็นเต็ม)')) return;
  try {
    const ws = await getDocs(collection(db, P('winners')));
    const ops = [];
    ws.docs.forEach(d => ops.push(b => b.delete(d.ref)));
    people.filter(p => p.win || p.game).forEach(p => ops.push(b => b.update(doc(db, P('people'), p.code), { win: null, game: null })));
    prizes.forEach(p => ops.push(b => b.update(doc(db, P('prizes'), p.id), { claimed: 0, pending: 0 })));
    ops.push(b => b.set(doc(db, P('stage'), 'current'), { phase: 'idle', updatedAt: serverTimestamp(), by: me }));
    await commitChunks(ops);
    $('toolMsg').textContent = 'ล้างผลการจับรางวัลเรียบร้อย'; toast('ล้างผลแล้ว');
  } catch (e) { showErr(e); }
}
async function resetCheckins() {
  await ensurePeople();
  if (!confirmWord('RESET', 'ล้างสถานะเช็คอินของทุกคน')) return;
  try {
    await commitChunks(people.filter(p => p.checkedIn).map(p => b => b.update(doc(db, P('people'), p.code), { checkedIn: false, checkedInAt: null })));
    $('toolMsg').textContent = 'ล้างสถานะเช็คอินเรียบร้อย'; toast('ล้างเช็คอินแล้ว');
  } catch (e) { showErr(e); }
}
async function deleteAllPeople() {
  await ensurePeople();
  if (people.some(p => p.win && p.win.status !== 'cancelled')) return toast('ยังมีผลรางวัลอยู่ กรุณาล้างผลการจับรางวัลก่อน');
  if (!confirmWord('DELETE', `ลบรายชื่อทั้งหมด ${people.length} คน`)) return;
  try {
    const ops = [];
    people.forEach(p => { ops.push(b => b.delete(doc(db, P('people'), p.code))); ops.push(b => b.delete(doc(db, P('people_private'), p.code))); });
    await commitChunks(ops);
    $('toolMsg').textContent = 'ลบรายชื่อทั้งหมดแล้ว'; toast('ลบรายชื่อแล้ว');
  } catch (e) { showErr(e); }
}

/* ---------------- กลุ่มผู้เข้าร่วม ---------------- */
function groupOptions(sel) {
  return '<option value="">- ไม่ระบุ -</option>' + (settings.groups || []).map(g => `<option value="${esc(g.id)}" ${g.id === sel ? 'selected' : ''}>${esc(g.name)}</option>`).join('');
}
function groupChecks(selected) {
  const set = new Set(selected || []);
  return (settings.groups || []).map(g => `<label><input type="checkbox" value="${esc(g.id)}" ${set.has(g.id) ? 'checked' : ''}> ${esc(g.name)}</label>`).join('');
}
function renderGroups() {
  const gs = settings.groups || [];
  const count = (id) => people.filter(p => (p.group || '') === id).length;
  $('groupList').innerHTML = gs.map(g => `<span class="status" style="margin:4px 6px 0 0;display:inline-flex;gap:8px;align-items:center">${esc(g.name)} <b>${count(g.id)}</b>
      <button class="darkbtn small" style="padding:3px 8px" data-gren="${esc(g.id)}">แก้ชื่อ</button><button class="danger small" style="padding:3px 8px" data-gdel="${esc(g.id)}">ลบ</button></span>`).join('')
    + `<span class="note" style="margin-left:6px">ไม่ระบุกลุ่ม ${count('')} คน</span>`;
  $('groupList').querySelectorAll('[data-gren]').forEach(b => b.onclick = () => renameGroup(b.dataset.gren));
  $('groupList').querySelectorAll('[data-gdel]').forEach(b => b.onclick = () => deleteGroup(b.dataset.gdel));
  const cur = $('pGroup').value;
  $('pGroup').innerHTML = '<option value="">ทุกกลุ่ม</option>' + gs.map(g => `<option value="${esc(g.id)}">${esc(g.name)}</option>`).join('') + '<option value="__none">ไม่ระบุกลุ่ม</option>';
  $('pGroup').value = [...$('pGroup').options].some(o => o.value === cur) ? cur : '';
  const aCur = $('aGroup').value;
  $('aGroup').innerHTML = groupOptions(aCur);
}
async function saveGroups(groups) { await setDoc(doc(db, P('settings'), 'event'), { groups }, { merge: true }); }
async function addGroup() {
  const name = $('gName').value.trim();
  if (!name) return toast('กรุณาระบุชื่อกลุ่ม');
  if ((settings.groups || []).some(g => g.name.toLowerCase() === name.toLowerCase())) return toast('มีกลุ่มชื่อนี้แล้ว');
  try { await saveGroups([...(settings.groups || []), { id: 'g' + uid().slice(0, 10), name }]); $('gName').value = ''; toast('เพิ่มกลุ่มแล้ว'); } catch (e) { showErr(e); }
}
async function renameGroup(id) {
  const g = (settings.groups || []).find(x => x.id === id); if (!g) return;
  const name = (prompt('ชื่อกลุ่มใหม่', g.name) || '').trim();
  if (!name || name === g.name) return;
  try { await saveGroups(settings.groups.map(x => x.id === id ? { ...x, name } : x)); toast('แก้ชื่อกลุ่มแล้ว'); } catch (e) { showErr(e); }
}
async function deleteGroup(id) {
  await ensurePeople();
  const g = (settings.groups || []).find(x => x.id === id); if (!g) return;
  const members = people.filter(p => p.group === id);
  if (!confirm(`ลบกลุ่ม "${g.name}"? สมาชิก ${members.length} คนจะกลายเป็น "ไม่ระบุกลุ่ม" และรางวัลที่จำกัดกลุ่มนี้จะไม่นับกลุ่มนี้อีก`)) return;
  try {
    await commitChunks([
      ...members.map(p => b => b.update(doc(db, P('people'), p.code), { group: '' })),
      ...prizes.filter(p => (p.groups || []).includes(id)).map(p => b => b.update(doc(db, P('prizes'), p.id), { groups: p.groups.filter(x => x !== id) }))
    ]);
    await saveGroups(settings.groups.filter(x => x.id !== id));
    toast('ลบกลุ่มแล้ว');
  } catch (e) { showErr(e); }
}

/* ---------------- เลือกจอ Display ---------------- */
function screenName(d) {
  return ({ idle: 'หน้าต้อนรับ', checkin: 'QR เช็คอิน', summary: 'สรุปผู้ได้รับรางวัล', rules: 'กติกาการรับรางวัล', ready: 'รางวัล ' + (d.prizeName || ''), spinning: 'กำลังหมุน ' + (d.prizeName || ''), revealed: 'ผลรางวัล ' + (d.prizeName || '') })[d.phase || 'idle'] || 'หน้าต้อนรับ';
}
function renderScreenPrizes() {
  $('screenPrizes').innerHTML = prizes.map(p => `<button class="darkbtn" data-sp="${esc(p.id)}">${p.kind === 'game' ? '🎲 ' : ''}${esc(p.name)}<br><span class="note">${p.claimed || 0}/${p.quantity || 0} • ${esc(groupLabel(p, settings))}</span></button>`).join('') || '<p class="muted">ยังไม่มีรางวัล</p>';
  $('screenPrizes').querySelectorAll('[data-sp]').forEach(b => b.onclick = () => {
    const p = prizes.find(x => x.id === b.dataset.sp); if (!p) return;
    setDoc(doc(db, P('stage'), 'current'), { phase: 'ready', kind: p.kind === 'game' ? 'game' : 'prize', prizeId: p.id, prizeName: p.name, hasImage: !!p.hasImage, imageVer: p.imageVer || 0, groupNames: groupLabel(p, settings),
      roundId: null, count: 0, winners: [], pool: [], prevNames: [], updatedAt: serverTimestamp(), by: me }).then(() => toast('จอแสดง: ' + p.name)).catch(showErr);
  });
}
async function setScreen(phase) {
  if (phase === 'summary') await ensureWinners();
  const data = { phase, updatedAt: serverTimestamp(), by: me };
  if (phase === 'summary') {
    const inc = $('sumPending').checked ? ['claimed', 'pending'] : ['claimed'];
    data.summary = prizes.filter(p => p.kind !== 'game').map(p => ({
      prize: p.name,
      names: winners.filter(w => w.prizeId === p.id && inc.includes(w.status)).map(w => ({ name: w.name, department: w.department || '' }))
    })).filter(b => b.names.length);
  }
  try { await setDoc(doc(db, P('stage'), 'current'), data); toast('เปลี่ยนจอแล้ว'); } catch (e) { showErr(e); }
}

/* ---------------- ธีม ---------------- */
/** กดธีมสำเร็จรูป = ใช้ทันที (สี + ภาพพื้นหลังของธีมนั้น)
 *  ธีมเริ่มต้น: ปิดภาพพื้นหลัง • ธีมสีอื่น: เลิกใช้ภาพของธีมสำเร็จรูป แล้วกลับไปใช้ภาพที่อัปโหลดเอง (ถ้ามี) */
async function applyPreset(key) {
  const p = PRESETS[key]; if (!p) return;
  const cur = settings.backdrop || {};
  let backdrop = { ...cur };
  if (p.backdrop) backdrop = { on: true, preset: key, dim: p.backdrop.dim, scope: 'all', ver: cur.ver || 0 };
  else if (p.clearBackdrop) backdrop = { ...cur, on: false, preset: null };
  else if (cur.preset) backdrop = { ...cur, preset: null, on: !!cur.ver };
  try {
    await setDoc(doc(db, P('settings'), 'event'), { theme: { ...p.colors }, themePreset: key, backdrop }, { merge: true });
    fillColors(p.colors);
    toast('ใช้ธีม ' + p.name + ' แล้ว');
  } catch (e) { showErr(e); }
}
const CKEYS = { accent: 'cAccent', accentLight: 'cAccentLight', bg: 'cBg', panel: 'cPanel', text: 'cText' };
function fillColors(c) { for (const k in CKEYS) $(CKEYS[k]).value = (c && c[k]) || DEFAULT_THEME[k]; }
let themeFilled = false;
function fillTheme() {
  if (!themeFilled) { fillColors(settings.theme); themeFilled = true; }
  const bd = settings.backdrop || {};
  if (document.activeElement && document.activeElement.closest('#tTheme')) return;
  $('bdOn').checked = !!bd.on; $('bdScope').value = bd.scope === 'display' ? 'display' : 'all';
  $('bdDim').value = bd.dim ?? 0.55; $('bdDimV').textContent = Math.round(($('bdDim').value) * 100) + '%';
  $('bdMsg').textContent = bd.preset ? 'ใช้ภาพพื้นหลังของธีม ' + ((PRESETS[bd.preset] || {}).name || bd.preset) + (bd.on ? ' (แสดงอยู่)' : ' (ซ่อนอยู่)') + ' • อัปโหลดรูปใหม่เพื่อใช้ภาพของคุณเอง'
    : bd.ver ? 'มีภาพพื้นหลังที่อัปโหลดไว้' + (bd.on ? ' (แสดงอยู่)' : ' (ซ่อนอยู่)') : 'ยังไม่มีภาพพื้นหลัง';
  $('presets').querySelectorAll('[data-preset]').forEach(b => { b.style.borderColor = b.dataset.preset === (settings.themePreset || 'golden') ? 'var(--gold)' : ''; b.style.borderWidth = b.dataset.preset === (settings.themePreset || 'golden') ? '2px' : ''; });
}
async function saveTheme() {
  const theme = {}; for (const k in CKEYS) theme[k] = $(CKEYS[k]).value;
  try { await setDoc(doc(db, P('settings'), 'event'), { theme }, { merge: true }); toast('บันทึกธีมแล้ว'); } catch (e) { showErr(e); }
}
async function saveBackdrop() {
  const f = $('bdFile').files[0], cur = settings.backdrop || {};
  const btn = $('saveBd'); btn.disabled = true;
  try {
    let ver = cur.ver || 0;
    if (f) { const data = await resizeImage(f, 1920); await setDoc(doc(db, P('assets'), 'backdrop'), { data }); ver = Date.now(); }
    if (!ver && !cur.preset) return toast('กรุณาเลือกรูปภาพ');
    await setDoc(doc(db, P('settings'), 'event'), { backdrop: { on: f ? true : $('bdOn').checked, ver, dim: Number($('bdDim').value), scope: $('bdScope').value, preset: f ? null : (cur.preset || null) } }, { merge: true });
    $('bdFile').value = ''; toast('บันทึกภาพพื้นหลังแล้ว');
  } catch (e) { showErr(e); } finally { btn.disabled = false; }
}
async function removeBackdrop() {
  if (!confirm('ลบภาพพื้นหลัง?')) return;
  try { await deleteDoc(doc(db, P('assets'), 'backdrop')); await setDoc(doc(db, P('settings'), 'event'), { backdrop: { on: false, ver: 0, dim: 0.55, scope: 'all', preset: null } }, { merge: true }); toast('ลบภาพพื้นหลังแล้ว'); }
  catch (e) { showErr(e); }
}

/* ---------------- หน่วยงาน (เฉพาะผู้ดูแลสูงสุด = admin ของหน่วยงานหลัก) ---------------- */
let orgList = [];
function initOrgAdmin(isSuper, orgs) {
  $('orgAdmin').classList.toggle('hidden', !isSuper);
  if (!isSuper) return;
  orgList = orgs;
  onSnapshot(doc(db, 'meta', 'orgs'), s => {
    const list = (s.exists() && Array.isArray(s.data().list)) ? s.data().list : [];
    orgList = list.some(o => o.id === MAIN) ? list : [{ id: MAIN, name: 'หน่วยงานหลัก' }, ...list];
    renderOrgs();
  }, showErr);
  $('addOrg').onclick = addOrg;
}
function renderOrgs() {
  $('orgRows').innerHTML = orgList.map(o => `<tr><td><code>${esc(o.id)}</code>${o.id === ORG ? ' <span class="status ok">กำลังจัดการ</span>' : ''}</td>
    <td>${esc(o.name)}</td><td class="note">${o.id === MAIN ? 'ข้อมูลเดิม (ราก)' : 'orgs/' + esc(o.id)}</td>
    <td class="row" style="flex-wrap:nowrap"><button class="darkbtn small" data-oren="${esc(o.id)}">แก้ชื่อ</button>
      ${o.id === ORG ? '' : `<button class="gold small" data-ogo="${esc(o.id)}">จัดการหน่วยงานนี้</button>`}</td></tr>`).join('');
  $('orgRows').querySelectorAll('[data-oren]').forEach(b => b.onclick = () => renameOrg(b.dataset.oren));
  $('orgRows').querySelectorAll('[data-ogo]').forEach(b => b.onclick = () => switchOrg(b.dataset.ogo));
}
async function saveOrgs(list) { await setDoc(doc(db, 'meta', 'orgs'), { list, updatedAt: serverTimestamp(), updatedBy: me }); }
async function addOrg() {
  const id = $('oId').value.trim().toLowerCase(), name = $('oName').value.trim();
  if (!validOrgId(id)) return toast('รหัสหน่วยงานใช้ a-z, 0-9 และ - เท่านั้น (ไม่เกิน 30 ตัว)');
  if (!name) return toast('กรุณาระบุชื่อหน่วยงาน');
  if (orgList.some(o => o.id === id)) return toast('มีรหัสหน่วยงานนี้แล้ว');
  if (orgList.some(o => o.name.trim().toLowerCase() === name.toLowerCase())) return toast('มีหน่วยงานชื่อนี้แล้ว (ใช้ชื่อไม่ซ้ำกัน เพื่อไม่ให้ผู้ใช้เลือกผิด)');
  try {
    await saveOrgs([...orgList, { id, name }]);
    // ตั้งค่าเริ่มต้นของหน่วยงานใหม่ (ชื่องาน)
    await setDoc(doc(db, 'orgs/' + id + '/settings', 'event'), { eventName: name + ' LUCKY DRAW', createdAt: serverTimestamp() }, { merge: true });
    $('oId').value = ''; $('oName').value = '';
    toast('เพิ่มหน่วยงาน ' + name + ' แล้ว');
  } catch (e) { showErr(e); }
}
async function renameOrg(id) {
  const o = orgList.find(x => x.id === id); if (!o) return;
  const name = (prompt('ชื่อหน่วยงาน', o.name) || '').trim();
  if (!name || name === o.name) return;
  try { await saveOrgs(orgList.map(x => x.id === id ? { ...x, name } : x)); toast('แก้ชื่อแล้ว'); } catch (e) { showErr(e); }
}

/* ---------------- ซ่อมรหัสที่มีอักขระซ่อน ---------------- */
async function fixCodes() {
  await ensurePeople();
  const dirty = people.filter(p => normCode(p.code) !== p.code);
  if (!dirty.length) { $('fixMsg').textContent = 'ไม่พบรหัสที่มีอักขระซ่อน ✓'; return; }
  const ids = new Set(people.map(p => p.code));
  const ok = [], skipped = [];
  dirty.forEach(p => {
    const clean = normCode(p.code);
    if (!clean || !validCode(clean)) skipped.push(`${JSON.stringify(p.code)} (รหัสว่าง/ไม่ถูกต้อง)`);
    else if (ids.has(clean)) skipped.push(`${clean} (มีรหัสที่สะอาดอยู่แล้ว ซ้ำกัน)`);
    else if (p.win && p.win.status !== 'cancelled') skipped.push(`${clean} (มีผลรางวัลอยู่ ให้คืนสิทธิ์ก่อน)`);
    else { ok.push({ p, clean }); ids.add(clean); }
  });
  if (!ok.length) { $('fixMsg').textContent = 'ซ่อมไม่ได้: ' + skipped.join(', '); return; }
  if (!confirm(`ซ่อมรหัส ${ok.length} รายการ?\n` + ok.slice(0, 10).map(x => `${x.p.name}: ${x.clean}`).join('\n') + (ok.length > 10 ? '\n...' : ''))) return;
  try {
    const ops = [];
    ok.forEach(({ p, clean }) => {
      const { code, ...data } = p;
      ops.push(b => b.set(doc(db, P('people'), clean), { ...data, win: null, updatedAt: serverTimestamp() }));
      ops.push(b => b.set(doc(db, P('people_private'), clean), privates[p.code] || { phone: '' }));
      ops.push(b => b.delete(doc(db, P('people'), p.code)));
      ops.push(b => b.delete(doc(db, P('people_private'), p.code)));
    });
    await commitChunks(ops);
    $('fixMsg').textContent = `ซ่อมแล้ว ${ok.length} รายการ` + (skipped.length ? ` • ข้าม: ${skipped.join(', ')}` : '');
    toast('ซ่อมรหัสเรียบร้อย');
  } catch (e) { showErr(e); }
}
