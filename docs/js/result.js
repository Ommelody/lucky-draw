/* ตรวจสอบผลรางวัลด้วยรหัสพนักงาน (Firestore REST: ค้นหาเร็ว) */
import { restConfigured, restGet, restSelfClaim } from './rest.js';
import { setupOrg, orgName, orgs } from './public-org.js';
import { initTheme, restTheme } from './rest-theme.js';
import { $, esc, toast, errMsg, normCode, validCode, isImageData, confetti, DEFAULT_SETTINGS, seqLabel } from './ui.js';

let settings = { ...DEFAULT_SETTINGS }, ready = null;
initTheme('result');

if (!restConfigured) {
  document.body.insertAdjacentHTML('afterbegin', '<div class="cfgwarn">ยังไม่ได้ตั้งค่า Firebase ในไฟล์ docs/js/firebase-config.js</div>');
} else {
  ready = restGet('settings/event').then(d => {
    settings = { ...DEFAULT_SETTINGS, ...(d || {}) };
    $('evName').textContent = settings.eventName;
    restTheme(settings, 'result');
  }).catch(() => {});
  setupOrg('form');
  $('form').onsubmit = (e) => { e.preventDefault(); check($('code').value); };
  const q = new URLSearchParams(location.search).get('code');
  if (q) { $('code').value = q; check(q); }
}

const box = (inner) => `<div class="card" style="margin-top:14px">${inner}</div>`;
const closedMsg = () => box('<div class="big" style="font-size:24px">ยังไม่เปิดให้ตรวจสอบผล</div><p class="muted">กรุณาตรวจสอบอีกครั้งหลังจบการจับรางวัล</p>');

function loadPrizeImg(prizeId) {
  restGet('prizeImages/' + prizeId).then(img => {
    if (img && isImageData(img.data) && $('rImg')) $('rImg').innerHTML = `<img src="${img.data}" alt="" style="max-width:100%;max-height:240px;border-radius:14px;margin:10px auto;display:block">`;
  }).catch(() => {});
}

async function renderSelfClaim(code, p, w) {
  const out = $('result');
  const sent = await restGet('claims/' + w.roundId + '_' + code).catch(() => null);
  out.innerHTML = box(`<div class="muted">ยินดีด้วย คุณ${esc(p.name)}</div><div style="margin-top:6px">คุณได้รับรางวัล</div><div id="rImg"></div>
    <div class="big">${esc(w.prizeName)}</div>${seqLabel(w) ? `<div class="seqbig">${esc(seqLabel(w))}</div>` : ''}
    ${sent ? '<p class="ok" style="font-size:18px">✓ ส่งคำยืนยันแล้ว ระบบกำลังบันทึก</p>'
           : '<button class="gold" id="claimBtn" style="width:100%;margin-top:14px;font-size:18px">ยืนยันรับสิทธิ์</button><p class="note">กดยืนยันเพื่อรับสิทธิ์ หากไม่ยืนยันตามเวลาที่กำหนด อาจถูกสละสิทธิ์</p>'}`);
  loadPrizeImg(w.prizeId);
  const b = $('claimBtn');
  if (b) b.onclick = async () => {
    b.disabled = true; b.textContent = 'กำลังยืนยัน...';
    try {
      await restSelfClaim(code, w.roundId);
    } catch (e) {
      const again = await restGet('claims/' + w.roundId + '_' + code).catch(() => null);
      if (!again) {
        b.disabled = false; b.textContent = 'ยืนยันรับสิทธิ์';
        return toast(e.code === 'permission-denied' ? 'ยืนยันไม่ได้: สิทธิ์นี้อาจถูกยืนยันหรือสละไปแล้ว กรุณาติดต่อจุดรับรางวัล' : errMsg(e));
      }
    }
    confetti($('confetti'));
    b.outerHTML = '<p class="ok" style="font-size:18px">✓ ยืนยันรับสิทธิ์เรียบร้อย</p>';
  };
}

async function check(raw) {
  const code = normCode(raw);
  if (!code) return;
  const out = $('result'), btn = $('btn');
  if (!validCode(code)) { out.innerHTML = box('<p class="bad">รูปแบบรหัสไม่ถูกต้อง</p>'); return; }
  btn.disabled = true; btn.textContent = 'กำลังตรวจสอบ...';
  try {
    if (ready) await ready;
    const selfMode = settings.claimMode === 'self';
    if (!settings.resultsOpen && !selfMode) { out.innerHTML = closedMsg(); return; }
    const p = await restGet('people/' + code);
    if (!p) { out.innerHTML = box(`<p class="bad" style="font-size:18px">ไม่พบรหัสพนักงาน ${esc(code)}${orgs.length > 1 ? ' ในหน่วยงาน ' + esc(orgName()) : ''}</p>${orgs.length > 1 ? '<p class="note">ตรวจสอบหน่วยงานด้านบนว่าถูกต้อง</p>' : ''}`); return; }
    const w = p.win;
    // โหมดกดยืนยันเอง: ผู้ที่ "รอยืนยัน" เห็นรางวัลและปุ่มยืนยันได้ แม้ยังไม่เปิดตรวจผล
    if (w && w.status === 'pending' && selfMode) { await renderSelfClaim(code, p, w); return; }
    if (!settings.resultsOpen) { out.innerHTML = closedMsg(); return; }
    if (w && w.status === 'claimed') {
      out.innerHTML = box(`<div class="muted">ยินดีด้วย คุณ${esc(p.name)}</div><div style="margin-top:6px">ได้รับรางวัล</div><div id="rImg"></div><div class="big">${esc(w.prizeName)}</div>${seqLabel(w) ? `<div class="seqbig">${esc(seqLabel(w))}</div>` : ''}`);
      confetti($('confetti'));
      loadPrizeImg(w.prizeId);
    } else if (w && w.status === 'pending') {
      out.innerHTML = box(`<div class="big" style="font-size:24px">${esc(p.name)}</div><p class="muted">${esc(settings.pendingMessage)}</p>`);
    } else {
      out.innerHTML = box(`<div class="muted">คุณ${esc(p.name)}</div><div class="big" style="font-size:clamp(22px,5vw,32px)">${esc(settings.notWonMessage)}</div>`);
    }
  } catch (e) {
    out.innerHTML = box(`<p class="bad">${esc(errMsg(e))}</p>`);
  } finally { btn.disabled = false; btn.textContent = 'ตรวจสอบ'; }
}
