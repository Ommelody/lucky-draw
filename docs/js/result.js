import { db, requireConfig } from './fb.js';
import { doc, getDoc, onSnapshot } from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js';
import { $, esc, showErr, normCode, validCode, isImageData, confetti, DEFAULT_SETTINGS } from './ui.js';

let settings = { ...DEFAULT_SETTINGS };

if (requireConfig()) {
  onSnapshot(doc(db, 'settings', 'event'), s => {
    settings = { ...DEFAULT_SETTINGS, ...(s.data() || {}) };
    $('evName').textContent = settings.eventName;
  }, () => {});
  $('form').onsubmit = (e) => { e.preventDefault(); check($('code').value); };
  const q = new URLSearchParams(location.search).get('code');
  if (q) { $('code').value = q; check(q); }
}

const box = (inner) => `<div class="card" style="margin-top:14px">${inner}</div>`;

async function check(raw) {
  const code = normCode(raw);
  if (!code) return;
  const out = $('result');
  if (!settings.resultsOpen) { out.innerHTML = box('<div class="big" style="font-size:24px">ยังไม่เปิดให้ตรวจสอบผล</div><p class="muted">กรุณาตรวจสอบอีกครั้งหลังจบการจับรางวัล</p>'); return; }
  if (!validCode(code)) { out.innerHTML = box('<p class="bad">รูปแบบรหัสไม่ถูกต้อง</p>'); return; }
  $('btn').disabled = true;
  try {
    const s = await getDoc(doc(db, 'people', code));
    if (!s.exists()) { out.innerHTML = box(`<p class="bad" style="font-size:18px">ไม่พบรหัสพนักงาน ${esc(code)}</p>`); return; }
    const p = s.data(), w = p.win;
    if (w && w.status === 'claimed') {
      let img = '';
      try {
        const pr = await getDoc(doc(db, 'prizeImages', w.prizeId));
        if (pr.exists() && isImageData(pr.data().data)) img = `<img src="${pr.data().data}" alt="" style="max-width:100%;max-height:240px;border-radius:14px;margin:10px auto;display:block">`;
      } catch (e) { /* ไม่มีรูป */ }
      out.innerHTML = box(`<div class="muted">ยินดีด้วย คุณ${esc(p.name)}</div><div style="margin-top:6px">ได้รับรางวัล</div>${img}<div class="big">${esc(w.prizeName)}</div>`);
      confetti($('confetti'));
    } else if (w && w.status === 'pending') {
      out.innerHTML = box(`<div class="big" style="font-size:24px">${esc(p.name)}</div><p class="muted">${esc(settings.pendingMessage)}</p>`);
    } else {
      out.innerHTML = box(`<div class="muted">คุณ${esc(p.name)}</div><div class="big" style="font-size:clamp(22px,5vw,32px)">${esc(settings.notWonMessage)}</div>`);
    }
  } catch (e) { showErr(e); } finally { $('btn').disabled = false; }
}
