/* เช็คอินด้วยตนเอง: สแกน QR หน้างาน (เปิดหน้านี้) แล้วกรอกรหัสพนักงาน หรือสแกน QR บัตรพนักงาน
 * ระบบดึงชื่อ หน่วยงาน เบอร์โทร (ปิดบัง) และหมายเหตุมาให้ตรวจสอบก่อนกดยืนยัน
 * ใช้ Firestore REST (คำขอเดียว) เพื่อให้ค้นหาเร็ว */
import { restConfigured, restGet, restCheckin } from './rest.js';
import { setupOrg, orgName, orgs } from './public-org.js';
import { initTheme, restTheme } from './rest-theme.js';
import { $, esc, toast, errMsg, fmtTime, normCode, validCode, DEFAULT_SETTINGS } from './ui.js';

let settings = { ...DEFAULT_SETTINGS }, current = null, scanner = null, busy = false;
initTheme('checkin');

if (!restConfigured) {
  document.body.insertAdjacentHTML('afterbegin', '<div class="cfgwarn">ยังไม่ได้ตั้งค่า Firebase ในไฟล์ docs/js/firebase-config.js</div>');
} else {
  loadSettings();
  setupOrg('form');
  $('form').onsubmit = (e) => { e.preventDefault(); lookup($('code').value); };
  $('scanBtn').onclick = toggleScan;
  const q = new URLSearchParams(location.search).get('code');
  if (q) { $('code').value = q; lookup(q); }
}

async function loadSettings() {
  try {
    settings = { ...DEFAULT_SETTINGS, ...((await restGet('settings/event')) || {}) };
    $('evName').textContent = settings.eventName;
    restTheme(settings, 'checkin');
    $('closedBox').style.display = settings.checkinOpen ? 'none' : 'block';
    if (current) render();
  } catch (e) { /* ใช้ค่าเริ่มต้น */ }
}

/** QR อาจเป็นรหัสล้วน หรือ URL ที่มี ?code= */
function codeFromQr(text) {
  try { const u = new URL(text); const c = u.searchParams.get('code'); if (c) return c; } catch (e) { /* ไม่ใช่ URL */ }
  return text;
}

function msgCard(html, cls) { return `<div class="panel" style="text-align:center"><div class="${cls || ''}" style="font-size:18px">${html}</div></div>`; }

async function lookup(raw) {
  const code = normCode(raw);
  if (!code || busy) return;
  if (!validCode(code)) { current = null; $('result').innerHTML = msgCard('รูปแบบรหัสไม่ถูกต้อง', 'bad'); return; }
  busy = true; $('findBtn').disabled = true; $('findBtn').textContent = 'กำลังค้นหา...';
  $('result').innerHTML = msgCard('<span class="muted">กำลังค้นหา...</span>');
  try {
    const p = await restGet('people/' + code);
    current = p ? { code, ...p } : null;
    if (!current) $('result').innerHTML = msgCard('ไม่พบรหัสพนักงาน ' + esc(code) + (orgs.length > 1 ? ' ในหน่วยงาน ' + esc(orgName()) : '') + '<br><span class="note">กรุณาตรวจสอบรหัส' + (orgs.length > 1 ? ' และหน่วยงานด้านบน' : '') + ' หรือติดต่อเจ้าหน้าที่</span>', 'bad');
    else render();
  } catch (e) {
    $('result').innerHTML = msgCard(esc(errMsg(e)), 'bad');
  } finally { busy = false; $('findBtn').disabled = false; $('findBtn').textContent = 'ค้นหา'; }
}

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
      ${done && p.checkedInAt ? `<div>เวลาเช็คอิน</div><div>${esc(fmtTime(p.checkedInAt))}</div>` : ''}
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
  const b = $('confirmBtn'); b.disabled = true; b.textContent = 'กำลังบันทึก...';
  try {
    await restCheckin(current.code);
    current.checkedIn = true; current.checkedInAt = new Date();
    toast('เช็คอินสำเร็จ'); render();
  } catch (e) {
    b.disabled = false; b.textContent = 'ยืนยันเช็คอิน';
    toast(e.code === 'permission-denied' ? 'เช็คอินไม่สำเร็จ: อาจเช็คอินไปแล้ว หรือปิดรับเช็คอิน' : errMsg(e));
  }
}

/* ตัวสแกน QR โหลดเมื่อกดใช้เท่านั้น (ไม่ถ่วงการเปิดหน้า) */
function loadScanner() {
  if (window.Html5Qrcode) return Promise.resolve();
  return new Promise((res, rej) => {
    const s = document.createElement('script');
    s.src = 'https://cdn.jsdelivr.net/npm/html5-qrcode@2.3.8/html5-qrcode.min.js';
    s.onload = res; s.onerror = () => rej(new Error('load'));
    document.head.appendChild(s);
  });
}
function closeScanUi() { $('reader').classList.add('hidden'); $('scanBtn').textContent = 'สแกน QR บัตร'; }
async function toggleScan() {
  if (scanner) { await scanner.stop().catch(() => {}); scanner = null; closeScanUi(); return; }
  $('scanBtn').textContent = 'กำลังเปิดกล้อง...';
  try { await loadScanner(); } catch (e) { closeScanUi(); return toast('โหลดตัวสแกนไม่สำเร็จ กรุณากรอกรหัสแทน'); }
  $('reader').classList.remove('hidden'); $('scanBtn').textContent = 'ปิดกล้อง';
  scanner = new window.Html5Qrcode('reader');
  try {
    await scanner.start({ facingMode: 'environment' }, { fps: 10, qrbox: 230 }, async (text) => {
      const code = codeFromQr(text);
      await scanner.stop().catch(() => {}); scanner = null; closeScanUi();
      $('code').value = code; lookup(code);
    }, () => {});
  } catch (e) {
    scanner = null; closeScanUi();
    toast('เปิดกล้องไม่ได้ (ต้องอนุญาตการใช้กล้อง) กรุณากรอกรหัสแทน');
  }
}
