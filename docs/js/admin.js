import { db, firebaseConfig } from './fb.js';
import {
  collection, deleteDoc, doc, getDoc, getDocs, onSnapshot, orderBy, query, runTransaction, serverTimestamp, setDoc, updateDoc, writeBatch
} from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js';
import { initializeApp, getApps } from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js';
import { getAuth, createUserWithEmailAndPassword, signOut } from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js';
import { gate } from './gate.js';
import { watchSelfClaims } from './ops.js';
import {
  $, esc, toast, showErr, fmtTime, maskPhone, validCode, normCode, parseCsv, toCsv, download, resizeImage, isImageData, uid, siteBase, DEFAULT_SETTINGS
} from './ui.js';

let me = '', settings = { ...DEFAULT_SETTINGS }, people = [], privates = {}, prizes = [], winners = [], roles = [];
const imgs = {};
const STATUS_TH = { pending: 'รอยืนยัน', claimed: 'รับสิทธิ์แล้ว', forfeited: 'สละสิทธิ์', cancelled: 'ยกเลิกโดย Admin' };
const STATUS_CLS = { pending: 'warn', claimed: 'ok', forfeited: 'bad', cancelled: '' };

gate(['admin'], 'สำหรับผู้ดูแลระบบ', ({ email }) => {
  me = email;
  $('tabs').querySelectorAll('button').forEach(b => b.onclick = () => {
    $('tabs').querySelectorAll('button').forEach(x => x.classList.toggle('on', x === b));
    ['tSettings', 'tPeople', 'tPrizes', 'tWinners', 'tUsers', 'tTools'].forEach(id => $(id).classList.toggle('hidden', id !== b.dataset.tab));
  });
  onSnapshot(doc(db, 'settings', 'event'), s => { settings = { ...DEFAULT_SETTINGS, ...(s.data() || {}) }; fillSettings(); }, showErr);
  onSnapshot(collection(db, 'people'), s => { people = s.docs.map(d => ({ code: d.id, ...d.data() })); renderStats(); renderPeople(); }, showErr);
  onSnapshot(collection(db, 'people_private'), s => { privates = {}; s.docs.forEach(d => privates[d.id] = d.data()); renderPeople(); }, showErr);
  onSnapshot(query(collection(db, 'prizes'), orderBy('order')), s => { prizes = s.docs.map(d => ({ id: d.id, ...d.data() })); renderStats(); renderPrizes(); }, showErr);
  onSnapshot(query(collection(db, 'winners'), orderBy('drawnAt', 'desc')), s => { winners = s.docs.map(d => ({ id: d.id, ...d.data() })); renderWinners(); }, showErr);
  onSnapshot(collection(db, 'roles'), s => { roles = s.docs.map(d => ({ email: d.id, ...d.data() })); renderUsers(); }, showErr);

  watchSelfClaims();
  $('saveSettings').onclick = saveSettings;
  $('importBtn').onclick = importCsv;
  $('pSearch').oninput = renderPeople; $('pFilter').onchange = renderPeople;
  $('exportPeople').onclick = exportPeople;
  $('addPrize').onclick = addPrize;
  $('wFilter').onchange = renderWinners;
  $('exportWinners').onclick = exportWinners;
  $('addUser').onclick = addUser;
  $('resetDraws').onclick = resetDraws;
  $('resetCheckins').onclick = resetCheckins;
  $('deletePeople').onclick = deleteAllPeople;
  renderLinks();
});

/* ---------------- สถิติ ---------------- */
function renderStats() {
  const checked = people.filter(p => p.checkedIn).length;
  const won = people.filter(p => p.win && p.win.status === 'claimed').length;
  const pend = people.filter(p => p.win && p.win.status === 'pending').length;
  const eligible = people.filter(p => !p.win && (!settings.requireCheckin || p.checkedIn)).length;
  const totalPrize = prizes.reduce((s, p) => s + (Number(p.quantity) || 0), 0);
  $('stats').innerHTML = `<div class="stat">รายชื่อทั้งหมด<b>${people.length}</b></div><div class="stat">เช็คอินแล้ว<b>${checked}</b></div>
    <div class="stat">ยังมีสิทธิ์ลุ้น<b>${eligible}</b></div><div class="stat">รับรางวัลแล้ว<b>${won}</b>${pend ? `<span class="note">รอยืนยัน ${pend}</span>` : ''}</div>
    <div class="stat">รางวัลทั้งหมด<b>${totalPrize}</b></div>`;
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
  try { await setDoc(doc(db, 'settings', 'event'), d, { merge: true }); toast('บันทึกการตั้งค่าแล้ว'); } catch (e) { showErr(e); }
}

function qrImg(text) {
  if (!window.qrcode) return '<p class="note">โหลดตัวสร้าง QR ไม่สำเร็จ</p>';
  const q = window.qrcode(0, 'M'); q.addData(text); q.make();
  return q.createDataURL(8, 2);
}
function renderLinks() {
  const base = siteBase();
  const items = [
    ['QR เช็คอินหน้างาน', base + 'checkin.html', true],
    ['ลิงก์ตรวจสอบผลรางวัล', base + 'result.html', true],
    ['จอ Display (โปรเจกเตอร์)', base + 'display.html', false],
    ['หน้ากดสุ่ม (พิธีกร)', base + 'draw.html', false],
    ['จุดรับรางวัล (เจ้าหน้าที่)', base + 'desk.html', false]
  ];
  $('links').innerHTML = items.map(([t, u, qr], i) => `<div class="stat" style="text-align:center">
    <div style="color:var(--gold2);font-weight:700">${esc(t)}</div>
    ${qr ? `<div class="qr" style="margin:10px auto"><img src="${qrImg(u)}" alt="QR"></div>
      <div><a class="btnlink darkbtn small" download="qr-${i ? 'result' : 'checkin'}.gif" href="${qrImg(u)}">ดาวน์โหลด QR</a></div>` : ''}
    <div class="note" style="word-break:break-all;margin-top:8px"><a href="${esc(u)}" target="_blank">${esc(u)}</a></div></div>`).join('');
}

/* ---------------- รายชื่อ ---------------- */
const HEAD = {
  code: ['employee_code', 'participant_code', 'code', 'รหัสพนักงาน', 'รหัส'],
  name: ['full_name', 'name', 'ชื่อ', 'ชื่อ-สกุล', 'ชื่อ-นามสกุล'],
  dept: ['department', 'dept', 'หน่วยงาน', 'แผนก'],
  phone: ['phone', 'tel', 'mobile', 'เบอร์โทร', 'โทรศัพท์'],
  note: ['note', 'remark', 'หมายเหตุ']
};
async function importCsv() {
  const f = $('csvFile').files[0]; if (!f) return toast('เลือกไฟล์ CSV ก่อน');
  const rows = parseCsv(await f.text());
  if (rows.length < 2) return toast('ไฟล์ไม่มีข้อมูล');
  const hdr = rows.shift().map(h => h.trim().toLowerCase());
  const col = (k) => hdr.findIndex(h => HEAD[k].includes(h));
  const ix = { code: col('code'), name: col('name'), dept: col('dept'), phone: col('phone'), note: col('note') };
  if (ix.code < 0 || ix.name < 0) return toast('ไม่พบคอลัมน์ employee_code หรือ full_name (ใช้เทมเพลต)');
  const seen = new Set(), bad = [], items = [];
  rows.forEach((r, i) => {
    const get = (k) => ix[k] >= 0 ? String(r[ix[k]] || '').trim() : '';
    const code = normCode(get('code')), name = get('name');
    if (!code && !name) return;
    if (!validCode(code) || !name || seen.has(code)) { bad.push(i + 2); return; }
    seen.add(code);
    items.push({ code, name, department: get('dept'), phone: get('phone'), note: get('note') });
  });
  if (!items.length) return toast('ไม่มีแถวที่ถูกต้อง');
  const existing = new Set(people.map(p => p.code));
  const btn = $('importBtn'); btn.disabled = true;
  let added = 0, updated = 0;
  try {
    for (let i = 0; i < items.length; i += 200) {
      const b = writeBatch(db);
      items.slice(i, i + 200).forEach(it => {
        const pub = { name: it.name, department: it.department, phoneMasked: maskPhone(it.phone), note: it.note, updatedAt: serverTimestamp() };
        if (existing.has(it.code)) { b.update(doc(db, 'people', it.code), pub); updated++; }
        else { b.set(doc(db, 'people', it.code), { ...pub, checkedIn: false, checkedInAt: null, win: null, createdAt: serverTimestamp() }); added++; }
        b.set(doc(db, 'people_private', it.code), { phone: it.phone });
      });
      await b.commit();
      $('importMsg').textContent = `กำลังบันทึก ${Math.min(i + 200, items.length)}/${items.length}...`;
    }
    $('importMsg').textContent = `เพิ่มใหม่ ${added} • อัปเดต ${updated}` + (bad.length ? ` • ข้าม ${bad.length} แถว (บรรทัด ${bad.slice(0, 15).join(', ')}${bad.length > 15 ? '...' : ''}: รหัสว่าง/ซ้ำ/มีช่องว่างหรือ /, หรือไม่มีชื่อ)` : '');
    toast('อัปโหลดรายชื่อสำเร็จ'); $('csvFile').value = '';
  } catch (e) { showErr(e); } finally { btn.disabled = false; }
}

function filteredPeople() {
  const q = $('pSearch').value.trim().toLowerCase(), f = $('pFilter').value;
  return people.filter(p => {
    if (f === 'in' && !p.checkedIn) return false;
    if (f === 'out' && p.checkedIn) return false;
    if (f === 'won' && !(p.win && ['pending', 'claimed'].includes(p.win.status))) return false;
    if (!q) return true;
    return [p.code, p.name, p.department, (privates[p.code] || {}).phone].join(' ').toLowerCase().includes(q);
  }).sort((a, b) => String(a.code).localeCompare(String(b.code), 'th', { numeric: true }));
}
function renderPeople() {
  const list = filteredPeople(), shown = list.slice(0, 300);
  $('pInfo').textContent = `แสดง ${shown.length} จาก ${list.length} รายชื่อ` + (list.length > 300 ? ' (ค้นหาเพื่อกรอง)' : '');
  $('pRows').innerHTML = shown.map(p => {
    const w = p.win;
    const win = w ? `<span class="status ${STATUS_CLS[w.status] || ''}">${esc(w.prizeName)} • ${STATUS_TH[w.status] || esc(w.status)}</span>` : '<span class="note">-</span>';
    return `<tr><td>${esc(p.code)}</td><td>${esc(p.name)}<br><span class="note">${esc(p.department || '')}</span></td>
      <td>${esc((privates[p.code] || {}).phone || '')}</td><td>${esc(p.note || '')}</td>
      <td>${p.checkedIn ? `<span class="status ok">เช็คอินแล้ว</span><br><span class="note">${esc(fmtTime(p.checkedInAt))}</span>` : '<span class="status">ยังไม่มา</span>'}</td>
      <td>${win}</td>
      <td class="row" style="flex-wrap:nowrap"><button class="${p.checkedIn ? 'darkbtn' : 'gold'} small" data-ci="${esc(p.code)}">${p.checkedIn ? 'ยกเลิกเช็คอิน' : 'เช็คอิน'}</button>
        <button class="danger small" data-del="${esc(p.code)}" ${w && w.status !== 'cancelled' ? 'disabled title="มีผลรางวัลอยู่"' : ''}>ลบ</button></td></tr>`;
  }).join('') || '<tr><td colspan="7" class="muted">ยังไม่มีรายชื่อ</td></tr>';
  $('pRows').querySelectorAll('[data-ci]').forEach(b => b.onclick = () => toggleCheckin(b.dataset.ci));
  $('pRows').querySelectorAll('[data-del]').forEach(b => b.onclick = () => deletePerson(b.dataset.del));
}
async function toggleCheckin(code) {
  const p = people.find(x => x.code === code); if (!p) return;
  try { await updateDoc(doc(db, 'people', code), p.checkedIn ? { checkedIn: false, checkedInAt: null } : { checkedIn: true, checkedInAt: serverTimestamp() }); }
  catch (e) { showErr(e); }
}
async function deletePerson(code) {
  if (!confirm('ลบรายชื่อ ' + code + ' ?')) return;
  try { const b = writeBatch(db); b.delete(doc(db, 'people', code)); b.delete(doc(db, 'people_private', code)); await b.commit(); toast('ลบแล้ว'); }
  catch (e) { showErr(e); }
}
function exportPeople() {
  const rows = [['employee_code', 'full_name', 'department', 'phone', 'note', 'checked_in', 'checked_in_at', 'prize', 'prize_status']];
  filteredPeople().forEach(p => rows.push([p.code, p.name, p.department, (privates[p.code] || {}).phone || '', p.note, p.checkedIn ? 'yes' : 'no', fmtTime(p.checkedInAt), p.win ? p.win.prizeName : '', p.win ? (STATUS_TH[p.win.status] || p.win.status) : '']));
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
    b.set(doc(db, 'prizes', id), { name, quantity: qty, order, claimed: 0, pending: 0, hasImage: !!data, imageVer: data ? Date.now() : 0, createdAt: serverTimestamp() });
    if (data) b.set(doc(db, 'prizeImages', id), { data });
    await b.commit();
    $('nName').value = ''; $('nQty').value = 1; $('nOrder').value = order + 1; $('nImg').value = '';
    toast('เพิ่มรางวัลแล้ว');
  } catch (e) { showErr(e); } finally { btn.disabled = false; }
}
async function prizeThumb(p) {
  const key = p.id + ':' + (p.imageVer || 0);
  if (!p.hasImage) return '';
  if (!(key in imgs)) {
    imgs[key] = '';
    try { const s = await getDoc(doc(db, 'prizeImages', p.id)); imgs[key] = s.exists() ? s.data().data : ''; }
    catch (e) { /* ignore */ }
    renderPrizes();
  }
  return imgs[key];
}
function renderPrizes() {
  $('prRows').innerHTML = prizes.map(p => {
    const key = p.id + ':' + (p.imageVer || 0);
    if (p.hasImage && !(key in imgs)) prizeThumb(p);
    const src = imgs[key];
    const used = (Number(p.claimed) || 0) + (Number(p.pending) || 0);
    return `<tr data-id="${esc(p.id)}">
      <td>${isImageData(src) ? `<img class="thumb" src="${src}" alt="">` : '<div class="thumb"></div>'}</td>
      <td><input data-f="name" value="${esc(p.name)}"></td>
      <td style="width:95px"><input data-f="quantity" type="number" min="${Math.max(1, used)}" value="${p.quantity || 1}"></td>
      <td style="width:85px"><input data-f="order" type="number" value="${p.order || 0}"></td>
      <td class="note">รับแล้ว ${p.claimed || 0}<br>รอยืนยัน ${p.pending || 0}</td>
      <td style="min-width:170px"><input data-f="img" type="file" accept="image/*">${p.hasImage ? '<button class="darkbtn small" data-noimg style="margin-top:4px">ลบรูป</button>' : ''}</td>
      <td class="row" style="flex-wrap:nowrap"><button class="gold small" data-save>บันทึก</button><button class="danger small" data-delp ${used ? 'disabled title="มีผู้ได้รับแล้ว"' : ''}>ลบ</button></td></tr>`;
  }).join('') || '<tr><td colspan="7" class="muted">ยังไม่มีรางวัล</td></tr>';
  $('prRows').querySelectorAll('tr[data-id]').forEach(tr => {
    const id = tr.dataset.id, f = (n) => tr.querySelector(`[data-f="${n}"]`);
    tr.querySelector('[data-save]').onclick = () => savePrize(id, f('name').value, f('quantity').value, f('order').value, f('img').files[0]);
    const d = tr.querySelector('[data-delp]'); if (d) d.onclick = () => deletePrize(id);
    const n = tr.querySelector('[data-noimg]'); if (n) n.onclick = () => removeImage(id);
  });
}
async function savePrize(id, name, qty, order, file) {
  const p = prizes.find(x => x.id === id); if (!p) return;
  name = String(name).trim(); qty = parseInt(qty, 10);
  const used = (Number(p.claimed) || 0) + (Number(p.pending) || 0);
  if (!name || !(qty >= 1)) return toast('ชื่อและจำนวนไม่ถูกต้อง');
  if (qty < used) return toast(`จำนวนต้องไม่น้อยกว่า ${used} (มอบ/รอยืนยันไปแล้ว)`);
  try {
    const b = writeBatch(db);
    const upd = { name, quantity: qty, order: Number(order) || 0 };
    if (file) { const data = await resizeImage(file); b.set(doc(db, 'prizeImages', id), { data }); upd.hasImage = true; upd.imageVer = Date.now(); }
    b.update(doc(db, 'prizes', id), upd);
    await b.commit(); toast('บันทึกรางวัลแล้ว');
  } catch (e) { showErr(e); }
}
async function removeImage(id) {
  try { const b = writeBatch(db); b.delete(doc(db, 'prizeImages', id)); b.update(doc(db, 'prizes', id), { hasImage: false, imageVer: Date.now() }); await b.commit(); }
  catch (e) { showErr(e); }
}
async function deletePrize(id) {
  const p = prizes.find(x => x.id === id);
  if (!p || !confirm('ลบรางวัล "' + p.name + '" ?')) return;
  try { const b = writeBatch(db); b.delete(doc(db, 'prizes', id)); b.delete(doc(db, 'prizeImages', id)); await b.commit(); toast('ลบรางวัลแล้ว'); }
  catch (e) { showErr(e); }
}

/* ---------------- ผู้ได้รับรางวัล ---------------- */
function renderWinners() {
  const f = $('wFilter').value;
  const list = winners.filter(w => !f || w.status === f);
  $('wRows').innerHTML = list.map(w => `<tr><td class="note">${esc(fmtTime(w.drawnAt))}</td><td>${esc(w.prizeName)}</td><td>${esc(w.code)}</td>
    <td>${esc(w.name)}<br><span class="note">${esc(w.department || '')}</span></td>
    <td><span class="status ${STATUS_CLS[w.status] || ''}">${STATUS_TH[w.status] || esc(w.status)}</span>${w.decidedBy ? `<br><span class="note">${esc(w.decidedBy)}</span>` : ''}</td>
    <td>${w.status !== 'cancelled' ? `<button class="darkbtn small" data-restore="${esc(w.id)}">คืนสิทธิ์</button>` : ''}</td></tr>`).join('')
    || '<tr><td colspan="6" class="muted">ยังไม่มีผลการจับรางวัล</td></tr>';
  $('wRows').querySelectorAll('[data-restore]').forEach(b => b.onclick = () => restoreWinner(b.dataset.restore));
}
async function restoreWinner(id) {
  const w = winners.find(x => x.id === id);
  if (!w || !confirm(`ยกเลิกผล "${w.prizeName}" ของ ${w.name} และคืนสิทธิ์ให้ลุ้นใหม่?`)) return;
  try {
    await runTransaction(db, async (tx) => {
      const wr = doc(db, 'winners', id), ws = await tx.get(wr);
      if (!ws.exists()) throw new Error('ไม่พบรายการ');
      const d = ws.data(); if (d.status === 'cancelled') return;
      const pr = doc(db, 'prizes', d.prizeId), pe = doc(db, 'people', d.code), sr = doc(db, 'stage', 'current');
      const ps = await tx.get(pr), pes = await tx.get(pe), st = await tx.get(sr);
      tx.update(wr, { status: 'cancelled', decidedAt: serverTimestamp(), decidedBy: me });
      if (pes.exists() && pes.data().win && pes.data().win.roundId === d.roundId) tx.update(pe, { win: null });
      if (ps.exists()) {
        const pd = ps.data();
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
function exportWinners() {
  const rows = [['drawn_at', 'prize', 'employee_code', 'full_name', 'department', 'phone', 'status', 'decided_at', 'decided_by']];
  winners.filter(w => !$('wFilter').value || w.status === $('wFilter').value)
    .forEach(w => rows.push([fmtTime(w.drawnAt), w.prizeName, w.code, w.name, w.department, (privates[w.code] || {}).phone || '', STATUS_TH[w.status] || w.status, fmtTime(w.decidedAt), w.decidedBy || '']));
  download('winners.csv', toCsv(rows));
}

/* ---------------- ผู้ใช้งาน ---------------- */
function renderUsers() {
  $('uRows').innerHTML = roles.map(r => `<tr><td>${esc(r.email)}</td><td><span class="status ${r.role === 'admin' ? 'ok' : ''}">${esc(r.role)}</span></td>
    <td>${r.email === me ? '<span class="note">บัญชีของคุณ</span>' : `<button class="danger small" data-rm="${esc(r.email)}">ถอนสิทธิ์</button>`}</td></tr>`).join('');
  $('uRows').querySelectorAll('[data-rm]').forEach(b => b.onclick = async () => {
    if (!confirm('ถอนสิทธิ์ ' + b.dataset.rm + ' ?')) return;
    try { await deleteDoc(doc(db, 'roles', b.dataset.rm)); toast('ถอนสิทธิ์แล้ว'); } catch (e) { showErr(e); }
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
    await setDoc(doc(db, 'roles', email), { role, addedBy: me, addedAt: serverTimestamp() });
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
  if (!confirmWord('RESET', 'ล้างผลการจับรางวัลทั้งหมด (ทุกคนกลับมามีสิทธิ์ลุ้น และจำนวนรางวัลกลับเป็นเต็ม)')) return;
  try {
    const ws = await getDocs(collection(db, 'winners'));
    const ops = [];
    ws.docs.forEach(d => ops.push(b => b.delete(d.ref)));
    people.filter(p => p.win).forEach(p => ops.push(b => b.update(doc(db, 'people', p.code), { win: null })));
    prizes.forEach(p => ops.push(b => b.update(doc(db, 'prizes', p.id), { claimed: 0, pending: 0 })));
    ops.push(b => b.set(doc(db, 'stage', 'current'), { phase: 'idle', updatedAt: serverTimestamp(), by: me }));
    await commitChunks(ops);
    $('toolMsg').textContent = 'ล้างผลการจับรางวัลเรียบร้อย'; toast('ล้างผลแล้ว');
  } catch (e) { showErr(e); }
}
async function resetCheckins() {
  if (!confirmWord('RESET', 'ล้างสถานะเช็คอินของทุกคน')) return;
  try {
    await commitChunks(people.filter(p => p.checkedIn).map(p => b => b.update(doc(db, 'people', p.code), { checkedIn: false, checkedInAt: null })));
    $('toolMsg').textContent = 'ล้างสถานะเช็คอินเรียบร้อย'; toast('ล้างเช็คอินแล้ว');
  } catch (e) { showErr(e); }
}
async function deleteAllPeople() {
  if (people.some(p => p.win && p.win.status !== 'cancelled')) return toast('ยังมีผลรางวัลอยู่ กรุณาล้างผลการจับรางวัลก่อน');
  if (!confirmWord('DELETE', `ลบรายชื่อทั้งหมด ${people.length} คน`)) return;
  try {
    const ops = [];
    people.forEach(p => { ops.push(b => b.delete(doc(db, 'people', p.code))); ops.push(b => b.delete(doc(db, 'people_private', p.code))); });
    await commitChunks(ops);
    $('toolMsg').textContent = 'ลบรายชื่อทั้งหมดแล้ว'; toast('ลบรายชื่อแล้ว');
  } catch (e) { showErr(e); }
}
