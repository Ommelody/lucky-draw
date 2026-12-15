/* เช็คอินด้วยตนเอง: สแกน QR หน้างาน (เปิดหน้านี้) แล้วกรอกรหัสพนักงาน หรือสแกน QR บัตรพนักงาน
 * ระบบดึงชื่อ หน่วยงาน เบอร์โทร (ปิดบัง) และหมายเหตุมาให้ตรวจสอบก่อนกดยืนยัน */
import { db, requireConfig } from './fb.js';
import { doc, getDoc, onSnapshot, serverTimestamp, updateDoc } from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js';
import { $, esc, showErr, toast, fmtTime, normCode, validCode, DEFAULT_SETTINGS } from './ui.js';

let settings = { ...DEFAULT_SETTINGS }, current = null, scanner = null;

if (requireConfig()) {
  onSnapshot(doc(db, 'settings', 'event'), s => {
    settings = { ...DEFAULT_SETTINGS, ...(s.data() || {}) };
    $('evName').textContent = settings.eventName;
    $('closedBox').style.display = settings.checkinOpen ? 'none' : 'block';
    if (current) render();
  }, () => {});
  $('form').onsubmit = (e) => { e.preventDefault(); lookup($('code').value); };
  $('scanBtn').onclick = toggleScan;
  const q = new URLSearchParams(location.search).get('code');
  if (q) { $('code').value = q; lookup(q); }
}

/** QR อาจเป็นรหัสล้วน หรือ URL ที่มี ?code= */
function codeFromQr(text) {
  try { const u = new URL(text); const c = u.searchParams.get('code'); if (c) return c; } catch (e) { /* ไม่ใช่ URL */ }
  return text;
}

async function lookup(raw) {
  const code = normCode(raw);
  if (!code) return;
  if (!validCode(code)) { current = null; $('result').innerHTML = msgCard('รูปแบบรหัสไม่ถูกต้อง', 'bad'); return; }
  $('findBtn').disabled = true;
  try {
    const s = await getDoc(doc(db, 'people', code));
    current = s.exists() ? { code: s.id, ...s.data() } : null;
    if (!current) $('result').innerHTML = msgCard('ไม่พบรหัสพนักงาน ' + esc(code) + '<br><span class="note">กรุณาตรวจสอบรหัส หรือติดต่อเจ้าหน้าที่</span>', 'bad');
    else render();
  } catch (e) { showErr(e); } finally { $('findBtn').disabled = false; }
}

function msgCard(html, cls) { return `<div class="panel" style="text-align:center"><div class="${cls || ''}" style="font-size:18px">${html}</div></div>`; }

function render() {
  const p = current;
  const done = p.checkedIn === true;
  $('result').innerHTML = `<div class="card">
    <div class="muted">${done ? 'เช็คอินเรียบร้อยแล้ว' : 'กรุณาตรวจสอบข้อมูลของท่าน'}</div>
    <div class="big">${esc(p.name)}</div>
    <div class="kv">
      <div>รหัสพนักงาน</div><div>${esc(p.code)}</div>
      <div>หน่วยงาน</div><div>${esc(p.department || '-')}</div>
      <div>เบอร์โทร</div><div>${esc(p.phoneMasked || '-')}</div>
      <div>หมายเหตุ</div><div>${esc(p.note || '-')}</div>
      ${done ? `<div>เวลาเช็คอิน</div><div>${esc(fmtTime(p.checkedInAt))}</div>` : ''}
    </div>
    ${done
      ? '<p class="ok" style="font-size:20px;margin:16px 0 0">✓ ท่านเช็คอินแล้ว ขอให้โชคดี</p>'
      : settings.checkinOpen
        ? '<button class="gold" id="confirmBtn" style="width:100%;margin-top:16px;font-size:18px">ยืนยันเช็คอิน</button><p class="note">หากข้อมูลไม่ถูกต้อง กรุณาติดต่อเจ้าหน้าที่</p>'
        : '<p class="bad" style="margin-top:14px">ปิดรับเช็คอินแล้ว</p>'}
    <button class="darkbtn small" id="nextBtn" style="margin-top:14px">เช็คอินคนถัดไป</button>
  </div>`;
  const c = $('confirmBtn'); if (c) c.onclick = confirmCheckin;
  $('nextBtn').onclick = () => { current = null; $('result').innerHTML = ''; $('code').value = ''; $('code').focus(); history.replaceState(null, '', location.pathname); };
}

async function confirmCheckin() {
  const b = $('confirmBtn'); b.disabled = true;
  try {
    await updateDoc(doc(db, 'people', current.code), { checkedIn: true, checkedInAt: serverTimestamp() });
    current.checkedIn = true; current.checkedInAt = new Date();
    toast('เช็คอินสำเร็จ'); render();
  } catch (e) {
    b.disabled = false;
    if ((e.code || '').includes('permission-denied')) toast('เช็คอินไม่สำเร็จ: อาจเช็คอินไปแล้ว หรือปิดรับเช็คอิน');
    else showErr(e);
  }
}

async function toggleScan() {
  const box = $('reader');
  if (scanner) { await scanner.stop().catch(() => {}); scanner = null; box.classList.add('hidden'); $('scanBtn').textContent = 'สแกน QR บัตร'; return; }
  if (!window.Html5Qrcode) return toast('โหลดตัวสแกนไม่สำเร็จ กรุณากรอกรหัสแทน');
  box.classList.remove('hidden'); $('scanBtn').textContent = 'ปิดกล้อง';
  scanner = new window.Html5Qrcode('reader');
  try {
    await scanner.start({ facingMode: 'environment' }, { fps: 10, qrbox: 230 }, async (text) => {
      const code = codeFromQr(text);
      await scanner.stop().catch(() => {}); scanner = null; box.classList.add('hidden'); $('scanBtn').textContent = 'สแกน QR บัตร';
      $('code').value = code; lookup(code);
    }, () => {});
  } catch (e) {
    scanner = null; box.classList.add('hidden'); $('scanBtn').textContent = 'สแกน QR บัตร';
    toast('เปิดกล้องไม่ได้ (ต้องอนุญาตการใช้กล้อง) กรุณากรอกรหัสแทน');
  }
}
