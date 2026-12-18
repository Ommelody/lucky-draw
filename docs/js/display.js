/* จอโปรเจกเตอร์: ฟังสถานะ stage/current แบบ real-time
 *   idle      หน้าต้อนรับ
 *   ready     พิธีกรเลือกรางวัล -> รูปและชื่อรางวัลขนาดใหญ่
 *   spinning  พิธีกรกดหมุน     -> ช่องรายชื่อตามจำนวนที่สุ่ม วนชื่อทันที
 *   revealed  ได้ผลแล้ว         -> วนอย่างน้อย MIN_SPIN แล้วช้าลงและเฉลยทุกคน (+ อัปเดตสถานะรับสิทธิ์/สละสิทธิ์)
 */
import { P, withOrg } from './org.js';
import { db, requireConfig } from './fb.js';
import { doc, getDoc, onSnapshot } from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js';
import { $, esc, isImageData, confetti, DEFAULT_SETTINGS } from './ui.js';
import { liveTheme } from './live-theme.js';
liveTheme('display');

const MIN_SPIN = 4000, SLOW = 1500;
let first = true, view = { mode: 'idle', roundId: null, pending: null };
let rollTimer = null, slowTimer = null, revealTimer = null, rollStart = 0, pool = ['...'];
let prizeUnsub = null, watchedPrize = null, claimMode = 'desk', lastStage = null;
const imgCache = {};

if (requireConfig()) {
  onSnapshot(doc(db, P('settings'), 'event'), s => {
    const d = { ...DEFAULT_SETTINGS, ...(s.data() || {}) };
    $('evName').textContent = d.eventName; $('evSub').textContent = d.subtitle;
    claimMode = d.claimMode; updateClaimQr();
  }, () => {});
  onSnapshot(doc(db, P('stage'), 'current'), s => { lastStage = s.data() || { phase: 'idle' }; handle(lastStage); first = false; updateClaimQr(); }, () => {});
}

const SCREENS = ['vWelcome', 'vCheckin', 'vSummary', 'vPrize'];
function showScreen(id) { SCREENS.forEach(x => $(x).classList.toggle('hidden', x !== id)); if (id !== 'vPrize') $('vClaim').classList.add('hidden'); }
const siteBase = () => location.href.replace(/[^/]*([?#].*)?$/, '');

function showCheckin() {
  if (window.qrcode && !$('checkinQr').src) {
    const q = window.qrcode(0, 'M'); q.addData(withOrg(siteBase() + 'checkin.html')); q.make();
    $('checkinQr').src = q.createDataURL(10, 2);
  }
  showScreen('vCheckin');
}
function showSummary(s) {
  const list = (s.summary || []).filter(b => (b.names || []).length);
  const total = list.reduce((n, b) => n + b.names.length + 1.5, 0);
  const box = $('sumBody');
  box.style.setProperty('--scol', total > 60 ? 4 : total > 30 ? 3 : list.length > 1 ? 2 : 1);
  box.style.setProperty('--ssize', total > 90 ? '1.05vw' : total > 60 ? '1.25vw' : total > 30 ? '1.5vw' : '2vw');
  box.innerHTML = list.length ? list.map(b => `<div class="sblock"><h4>${esc(b.prize)} <span class="note">(${b.names.length})</span></h4>
    ${b.names.map(n => `<div class="n">${esc(n.name)} <span>${esc(n.department || '')}</span></div>`).join('')}</div>`).join('')
    : '<p class="pmeta" style="text-align:center">ยังไม่มีผู้ได้รับรางวัล</p>';
  showScreen('vSummary');
}

function handle(s) {
  if (s.phase === 'checkin' || s.phase === 'summary' || !s.phase || s.phase === 'idle' || !s.prizeId) {
    stopRoll(); view = { mode: 'idle', roundId: null, pending: null }; watchPrize(null);
    if (s.phase === 'checkin') showCheckin();
    else if (s.phase === 'summary') showSummary(s);
    else showScreen('vWelcome');
    return;
  }
  showScreen('vPrize');
  $('pName').textContent = s.prizeName || '';
  watchPrize(s.prizeId); setImage(s);

  if (s.phase === 'ready') {
    stopRoll(); view = { mode: 'ready', roundId: null, pending: null };
    $('vPrize').className = 'vprize big'; $('pLabel').textContent = s.kind === 'game' ? '🎲 เกมถัดไป' : 'รางวัลถัดไป';
    $('wGrid').classList.add('hidden'); $('vPrev').classList.add('hidden'); $('vClaim').classList.add('hidden');
    return;
  }
  $('vPrize').className = 'vprize compact';
  if (s.phase === 'spinning') {
    if (view.mode === 'rolling' && view.roundId === s.roundId) return;
    startRoll(s); return;
  }
  if (s.phase === 'revealed') {
    if (view.roundId === s.roundId && view.mode === 'rolling') { view.pending = s; scheduleReveal(); return; }
    if (view.roundId === s.roundId && view.mode === 'revealed') { renderWinners(s, false); return; }
    if (first) { view = { mode: 'revealed', roundId: s.roundId, pending: null }; renderWinners(s, false); return; }
    startRoll(s); view.pending = s; scheduleReveal();   // พลาดช่วง spinning: หมุนสั้น ๆ แล้วเฉลย
  }
}

/* แสดง QR ยืนยันสิทธิ์ เมื่อเป็นโหมดกดเองและมีผู้โชคดีที่รอยืนยันบนจอ */
let qrMade = false;
function updateClaimQr() {
  const box = $('vClaim');
  const show = claimMode === 'self' && view.mode === 'revealed' && lastStage && lastStage.kind !== 'game' && (lastStage.winners || []).some(w => !w.status || w.status === 'pending');
  if (show && !qrMade && window.qrcode) {
    const q = window.qrcode(0, 'M'); q.addData(withOrg(location.href.replace(/[^/]*([?#].*)?$/, '') + 'result.html')); q.make();
    $('claimQr').src = q.createDataURL(8, 2); qrMade = true;
  }
  box.classList.toggle('hidden', !(show && qrMade));
}

function watchPrize(id) {
  if (id === watchedPrize) return;
  watchedPrize = id; if (prizeUnsub) prizeUnsub(); prizeUnsub = null; $('pMeta').textContent = '';
  if (!id) return;
  prizeUnsub = onSnapshot(doc(db, P('prizes'), id), s => {
    const d = s.data() || {};
    $('pMeta').textContent = (d.kind === 'game' ? `ผู้เล่น ${d.quantity || 0} คน` + (d.claimed ? ` • เลือกแล้ว ${d.claimed}` : '') : `จำนวน ${d.quantity || 0} รางวัล` + (d.claimed ? ` • มอบแล้ว ${d.claimed}` : '')) + (lastStage && lastStage.groupNames && lastStage.groupNames !== 'ทุกกลุ่ม' ? ` • สิทธิ์ลุ้น: ${lastStage.groupNames}` : '');
  }, () => {});
}

async function setImage(s) {
  const img = $('pImg');
  if (!s.hasImage) { img.classList.add('hidden'); return; }
  const key = s.prizeId + ':' + (s.imageVer || 0);
  if (!(key in imgCache)) {
    try { const d = await getDoc(doc(db, P('prizeImages'), s.prizeId)); imgCache[key] = d.exists() ? d.data().data : ''; } catch (e) { imgCache[key] = ''; }
  }
  if (watchedPrize !== s.prizeId) return;
  if (isImageData(imgCache[key])) { if (img.src !== imgCache[key]) img.src = imgCache[key]; img.classList.remove('hidden'); }
  else img.classList.add('hidden');
}

function sizeGrid(n) {
  const g = $('wGrid');
  const cols = n <= 1 ? 1 : n <= 2 ? 2 : n <= 4 ? 2 : n <= 6 ? 3 : n <= 12 ? 4 : n <= 20 ? 5 : 6;
  const size = n <= 1 ? 'clamp(40px,7.5vw,128px)' : n <= 4 ? 'clamp(28px,4.4vw,76px)' : n <= 12 ? 'clamp(20px,2.8vw,48px)' : 'clamp(16px,1.9vw,32px)';
  g.style.setProperty('--cols', cols); g.style.setProperty('--wsize', size);
}

function startRoll(s) {
  stopRoll();
  $('vClaim').classList.add('hidden');
  view = { mode: 'rolling', roundId: s.roundId, pending: null };
  pool = (s.pool && s.pool.length) ? s.pool : ['...'];
  const n = Math.max(1, s.count || 1);
  sizeGrid(n);
  const g = $('wGrid');
  g.className = 'wgrid rolling';
  g.innerHTML = Array.from({ length: n }, () => '<div class="wcard"><div class="wname">...</div><div class="wdept">&nbsp;</div></div>').join('');
  $('pLabel').textContent = s.kind === 'game' ? 'กำลังสุ่มผู้เล่น...' : 'กำลังหมุน...';
  $('vPrev').classList.add('hidden');
  rollStart = Date.now();
  const names = g.querySelectorAll('.wname');
  rollTimer = setInterval(() => names.forEach(e => { e.textContent = pool[Math.floor(Math.random() * pool.length)]; }), 75);
}
function stopRoll() {
  clearInterval(rollTimer); clearTimeout(slowTimer); clearTimeout(revealTimer);
  rollTimer = slowTimer = revealTimer = null;
}
function scheduleReveal() {
  if (revealTimer || slowTimer) return;
  revealTimer = setTimeout(slowThenReveal, Math.max(0, rollStart + MIN_SPIN - Date.now()));
}
function slowThenReveal() {
  revealTimer = null; clearInterval(rollTimer); rollTimer = null;
  const names = $('wGrid').querySelectorAll('.wname'), end = Date.now() + SLOW;
  (function step() {
    const left = end - Date.now();
    if (left <= 0) { slowTimer = null; view.mode = 'revealed'; renderWinners(view.pending, true); return; }
    names.forEach(e => { e.textContent = pool[Math.floor(Math.random() * pool.length)]; });
    const t = 1 - left / SLOW;
    slowTimer = setTimeout(step, 80 + t * t * 420);
  })();
}

function renderWinners(s, fx) {
  if (!s) return;
  const list = s.winners || [];
  sizeGrid(list.length);
  const g = $('wGrid');
  g.className = 'wgrid' + (fx ? ' reveal' : '');
  g.innerHTML = list.map(w => {
    const st = w.status === 'claimed' ? 'claimed' : (w.status === 'forfeited' || w.status === 'absent') ? 'forfeited' : '';
    const badge = st === 'claimed' ? '✓ รับรางวัลแล้ว' : w.status === 'absent' ? 'ไม่อยู่' : st === 'forfeited' ? 'สละสิทธิ์' : '';
    return `<div class="wcard ${st}"><div class="wname">${esc(w.name)}</div><div class="wdept">${esc(w.department || '')}</div>
      <div class="wcode">${esc(w.code)}</div>${badge ? `<div class="wbadge">${badge}</div>` : ''}</div>`;
  }).join('');
  $('pLabel').textContent = s.kind === 'game'
    ? (list.length > 1 ? `🎲 ขอเชิญผู้เล่นทั้ง ${list.length} ท่าน` : '🎲 ขอเชิญผู้เล่น')
    : (list.length > 1 ? `ขอแสดงความยินดีกับผู้โชคดีทั้ง ${list.length} ท่าน` : 'ขอแสดงความยินดี');
  const prev = (s.prevNames || []).filter(Boolean);
  $('vPrev').classList.toggle('hidden', !prev.length);
  $('vPrev').textContent = prev.length ? (s.kind === 'game' ? 'ผู้เล่นที่เลือกไปก่อนหน้า: ' : 'ผู้ได้รับรางวัลนี้ก่อนหน้า: ') + prev.join(' • ') : '';
  if (fx) confetti($('confetti'));
  updateClaimQr();
}
