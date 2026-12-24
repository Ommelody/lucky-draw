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

const SCREENS = ['vWelcome', 'vCheckin', 'vSummary', 'vRules', 'vPrize'];
function showScreen(id) { SCREENS.forEach(x => $(x).classList.toggle('hidden', x !== id)); if (id !== 'vPrize') $('vClaim').classList.add('hidden'); }
const siteBase = () => location.href.replace(/[^/]*([?#].*)?$/, '');

function showCheckin() {
  if (window.qrcode && !$('checkinQr').src) {
    const q = window.qrcode(0, 'M'); q.addData(withOrg(siteBase() + 'checkin.html')); q.make();
    $('checkinQr').src = q.createDataURL(10, 2);
  }
  showScreen('vCheckin');
}
function showRules() {
  if (window.qrcode && !$('rulesQr').src) {
    const q = window.qrcode(0, 'M'); q.addData(withOrg(siteBase() + 'result.html')); q.make();
    $('rulesQr').src = q.createDataURL(8, 2);
  }
  showScreen('vRules');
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
  if (s.phase === 'checkin' || s.phase === 'summary' || s.phase === 'rules' || !s.phase || s.phase === 'idle' || !s.prizeId) {
    stopRoll(); view = { mode: 'idle', roundId: null, pending: null }; watchPrize(null);
    if (s.phase === 'checkin') showCheckin();
    else if (s.phase === 'summary') showSummary(s);
    else if (s.phase === 'rules') showRules();
    else showScreen('vWelcome');
    return;
  }
  showScreen('vPrize');
  const multi = s.kind === 'multi';
  $('pName').textContent = s.prizeName || '';
  $('pSponsor').textContent = s.kind !== 'multi' && s.sponsor ? 'สนับสนุนโดย ' + s.sponsor : '';
  $('pSponsor').classList.toggle('hidden', !(s.kind !== 'multi' && s.sponsor));
  $('mReady').classList.add('hidden');
  if (multi) { watchPrize(null); $('pImg').classList.add('hidden'); loadItemImages(s); $('pMeta').textContent = multiMeta(s); }
  else { watchPrize(s.prizeId); setImage(s); }

  if (s.phase === 'ready' && multi) {
    stopRoll(); view = { mode: 'ready', roundId: null, pending: null };
    $('vPrize').className = 'vprize compact'; $('pLabel').textContent = 'รางวัลที่จะสุ่มรอบนี้';
    $('wGrid').classList.add('hidden'); $('vPrev').classList.add('hidden'); $('vClaim').classList.add('hidden');
    renderReadyTiles(s);
    return;
  }
  if (s.phase === 'ready') {
    stopRoll(); view = { mode: 'ready', roundId: null, pending: null };
    $('vPrize').className = 'vprize big'; $('pLabel').textContent = s.kind === 'game' ? '🎲 เกมถัดไป' : 'รางวัลถัดไป';
    $('wGrid').classList.add('hidden'); $('vPrev').classList.add('hidden'); $('vClaim').classList.add('hidden');
    return;
  }
  $('vPrize').className = 'vprize compact' + (multi ? ' multi' : '');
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

/* ---------- โหมดสุ่มหลายรางวัล ---------- */
const imgKey = (it) => it.prizeId + ':' + (it.imageVer || 0);
function itemImg(it) { const v = imgCache[imgKey(it)]; return it.hasImage && isImageData(v) ? v : ''; }
async function loadItemImages(s) {
  const need = (s.items || []).filter(it => it.hasImage && !(imgKey(it) in imgCache));
  if (!need.length) return;
  await Promise.all(need.map(async it => {
    try { const d = await getDoc(doc(db, P('prizeImages'), it.prizeId)); imgCache[imgKey(it)] = d.exists() ? d.data().data : ''; } catch (e) { imgCache[imgKey(it)] = ''; }
  }));
  // ใส่รูปให้การ์ด/ไทล์ที่แสดงอยู่แล้ว
  document.querySelectorAll('[data-img]').forEach(el => { const src = imgCache[el.dataset.img]; if (isImageData(src) && !el.querySelector('img')) el.innerHTML = `<img src="${src}" alt="">`; });
}
function multiMeta(s) {
  const items = s.items || [], total = items.reduce((n, it) => n + (it.count || 0), 0);
  return `${items.length} รายการ • รวม ${total} รางวัล`;
}
function imgBox(it) { const src = itemImg(it); return `<div class="mimg" data-img="${esc(imgKey(it))}">${src ? `<img src="${src}" alt="">` : '<span class="mph">🎁</span>'}</div>`; }
function multiCard(it, w) {
  const st = w.status === 'claimed' ? 'claimed' : w.status === 'forfeited' ? 'forfeited' : '';
  const badge = st === 'claimed' ? '✓ รับรางวัลแล้ว' : st === 'forfeited' ? 'สละสิทธิ์' : '';
  return `<div class="wcard ${st}">${imgBox(it)}<div class="mprize">${w.seq != null ? `<span class="mseq">#${esc(w.seq)}</span>` : ''}${esc(it.prizeName || w.prizeName || '')}</div>${it.sponsor ? `<div class="msp">สนับสนุนโดย ${esc(it.sponsor)}</div>` : ''}
    <div class="mwho"><div class="wname">${esc(w.name)}</div><div class="wdept">${esc(w.department || '') || '&nbsp;'}</div>${w.code ? `<div class="wcode">${esc(w.code)}</div>` : ''}${badge ? `<div class="wbadge">${badge}</div>` : ''}</div></div>`;
}
function renderReadyTiles(s) {
  const items = s.items || [], box = $('mReady');
  const n = items.length;
  const rc = n <= 1 ? 1 : n <= 2 ? 2 : n <= 3 ? 3 : n <= 4 ? 4 : n <= 6 ? 3 : n <= 8 ? 4 : 5, rows = Math.max(1, Math.ceil(n / rc));
  box.style.setProperty('--cols', rc);
  // รูปไม่สูงเกินจอ: แบ่งความสูงที่เหลือ (หลังหัวข้อ) ตามจำนวนแถว
  box.style.setProperty('--mimgmax', `max(70px, calc((100vh - 470px) / ${rows} - 7vw))`);
  box.style.setProperty('--msize', n <= 2 ? 'clamp(24px,3vw,52px)' : n <= 4 ? 'clamp(20px,2.3vw,40px)' : 'clamp(16px,1.7vw,30px)');
  box.style.maxWidth = n <= 1 ? '40vw' : n <= 2 ? '64vw' : '';
  box.style.margin = n <= 2 ? '2vw auto 0' : '';
  box.innerHTML = items.map(it => `<div class="mtile">${imgBox(it)}<div class="mname">${esc(it.prizeName)}</div>${it.sponsor ? `<div class="msp">สนับสนุนโดย ${esc(it.sponsor)}</div>` : ''}<div class="mqty">จำนวน ${it.count || 0} รางวัล</div></div>`).join('')
    || '<p class="pmeta">ยังไม่ได้เลือกรางวัล</p>';
  box.classList.remove('hidden');
}

function sizeGrid(n, multi = false) {
  const g = $('wGrid');
  if (multi) {
    // จัดให้พอดีจอ: ไม่เกิน 5 ใบเรียงแถวเดียว, มากกว่า 16 ใบ = ไม่แสดงรูป (เหลือแถบชื่อรางวัล + ชื่อผู้โชคดี)
    const dense = n > 40;   // มากกว่า 40 คน = แบบแถว "รางวัล | ชื่อ" ให้พอดีจอ
    const cols = dense ? (n <= 60 ? 3 : n <= 100 ? 5 : n <= 150 ? 6 : 7) : n <= 5 ? n : n <= 10 ? 5 : n <= 24 ? 6 : 8;
    const size = dense ? (n <= 60 ? 'clamp(12px,1.25vw,22px)' : n <= 100 ? 'clamp(11px,1vw,18px)' : 'clamp(10px,.85vw,15px)')
      : n <= 1 ? 'clamp(28px,3.4vw,64px)' : n <= 3 ? 'clamp(22px,2.5vw,46px)' : n <= 5 ? 'clamp(18px,2.1vw,38px)' : n <= 10 ? 'clamp(16px,1.8vw,32px)' : n <= 24 ? 'clamp(14px,1.5vw,26px)' : 'clamp(12px,1.15vw,20px)';
    g.classList.toggle('dense', dense); $('vPrize').classList.toggle('dense', dense);
    g.style.setProperty('--cols', cols); g.style.setProperty('--wsize', size);
    g.style.setProperty('--mimgmax', `max(60px, calc((100vh - 400px) / ${Math.max(1, Math.ceil(n / cols))} - 12vw))`);
    g.style.setProperty('--mratio', n <= 5 ? '4/3' : n <= 10 ? '16/10' : '2/1');
    g.style.maxWidth = n <= 1 ? '42vw' : n <= 2 ? '64vw' : n <= 3 ? '82vw' : '';
    g.style.marginLeft = g.style.marginRight = n <= 3 ? 'auto' : '';
    return n > 16;
  }
  $('vPrize').classList.remove('dense');
  g.style.maxWidth = ''; g.style.marginLeft = g.style.marginRight = '';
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
  if (s.kind === 'multi') {
    const slots = []; (s.items || []).forEach(it => { for (let i = 0; i < (it.count || 0); i++) slots.push(it); });
    const compact = sizeGrid(slots.length || n, true);
    g.className = 'wgrid multi rolling' + (compact || !slots.some(it => it.hasImage) ? ' noimg' : '') + (slots.length > 40 ? ' dense' : '');
    g.innerHTML = slots.map(it => multiCard(it, { name: '...', department: '' })).join('');
  } else {
    g.className = 'wgrid rolling';
    g.innerHTML = Array.from({ length: n }, () => '<div class="wcard"><div class="wname">...</div><div class="wdept">&nbsp;</div></div>').join('');
  }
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
  const g = $('wGrid');
  if (s.kind === 'multi') {
    const compact = sizeGrid(list.length, true);
    const byId = Object.fromEntries((s.items || []).map(it => [it.prizeId, it]));
    g.className = 'wgrid multi' + (fx ? ' reveal' : '') + (compact || !(s.items || []).some(it => it.hasImage) ? ' noimg' : '') + (list.length > 40 ? ' dense' : '');
    g.innerHTML = list.map(w => multiCard(byId[w.prizeId] || { prizeId: w.prizeId, prizeName: w.prizeName }, w)).join('');
    $('pLabel').textContent = list.length > 1 ? `ขอแสดงความยินดีกับผู้โชคดีทั้ง ${list.length} ท่าน` : 'ขอแสดงความยินดี';
    $('vPrev').classList.add('hidden');
    if (fx) confetti($('confetti'));
    updateClaimQr();
    return;
  }
  sizeGrid(list.length);
  g.className = 'wgrid' + (fx ? ' reveal' : '');
  g.innerHTML = list.map(w => {
    const st = w.status === 'claimed' ? 'claimed' : (w.status === 'forfeited' || w.status === 'absent') ? 'forfeited' : '';
    const badge = st === 'claimed' ? '✓ รับรางวัลแล้ว' : w.status === 'absent' ? 'ไม่อยู่' : st === 'forfeited' ? 'สละสิทธิ์' : '';
    return `<div class="wcard ${st}">${w.seq != null ? `<div class="wseq">ลำดับที่ ${esc(w.seq)}</div>` : ''}<div class="wname">${esc(w.name)}</div><div class="wdept">${esc(w.department || '')}</div>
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
