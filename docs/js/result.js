/* ตรวจสอบผลรางวัลด้วยรหัสพนักงาน (Firestore REST: ค้นหาเร็ว) */
import { restConfigured, restGet } from './rest.js';
import { $, esc, errMsg, normCode, validCode, isImageData, confetti, DEFAULT_SETTINGS } from './ui.js';

let settings = { ...DEFAULT_SETTINGS }, ready = null;

if (!restConfigured) {
  document.body.insertAdjacentHTML('afterbegin', '<div class="cfgwarn">ยังไม่ได้ตั้งค่า Firebase ในไฟล์ docs/js/firebase-config.js</div>');
} else {
  ready = restGet('settings/event').then(d => {
    settings = { ...DEFAULT_SETTINGS, ...(d || {}) };
    $('evName').textContent = settings.eventName;
  }).catch(() => {});
  $('form').onsubmit = (e) => { e.preventDefault(); check($('code').value); };
  const q = new URLSearchParams(location.search).get('code');
  if (q) { $('code').value = q; check(q); }
}

const box = (inner) => `<div class="card" style="margin-top:14px">${inner}</div>`;

async function check(raw) {
  const code = normCode(raw);
  if (!code) return;
  const out = $('result'), btn = $('btn');
  if (!validCode(code)) { out.innerHTML = box('<p class="bad">รูปแบบรหัสไม่ถูกต้อง</p>'); return; }
  btn.disabled = true; btn.textContent = 'กำลังตรวจสอบ...';
  try {
    if (ready) await ready;
    if (!settings.resultsOpen) { out.innerHTML = box('<div class="big" style="font-size:24px">ยังไม่เปิดให้ตรวจสอบผล</div><p class="muted">กรุณาตรวจสอบอีกครั้งหลังจบการจับรางวัล</p>'); return; }
    const p = await restGet('people/' + code);
    if (!p) { out.innerHTML = box(`<p class="bad" style="font-size:18px">ไม่พบรหัสพนักงาน ${esc(code)}</p>`); return; }
    const w = p.win;
    if (w && w.status === 'claimed') {
      out.innerHTML = box(`<div class="muted">ยินดีด้วย คุณ${esc(p.name)}</div><div style="margin-top:6px">ได้รับรางวัล</div><div id="rImg"></div><div class="big">${esc(w.prizeName)}</div>`);
      confetti($('confetti'));
      restGet('prizeImages/' + w.prizeId).then(img => {
        if (img && isImageData(img.data) && $('rImg')) $('rImg').innerHTML = `<img src="${img.data}" alt="" style="max-width:100%;max-height:240px;border-radius:14px;margin:10px auto;display:block">`;
      }).catch(() => {});
    } else if (w && w.status === 'pending') {
      out.innerHTML = box(`<div class="big" style="font-size:24px">${esc(p.name)}</div><p class="muted">${esc(settings.pendingMessage)}</p>`);
    } else {
      out.innerHTML = box(`<div class="muted">คุณ${esc(p.name)}</div><div class="big" style="font-size:clamp(22px,5vw,32px)">${esc(settings.notWonMessage)}</div>`);
    }
  } catch (e) {
    out.innerHTML = box(`<p class="bad">${esc(errMsg(e))}</p>`);
  } finally { btn.disabled = false; btn.textContent = 'ตรวจสอบ'; }
}
