/* จุดรับรางวัล: เจ้าหน้าที่ค้นหา/สแกนรหัสพนักงาน แล้วกดรับสิทธิ์ หรือสละสิทธิ์ */
import { P } from './org.js';
import { db } from './fb.js';
import { collection, doc, getDoc, onSnapshot, query, where } from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js';
import { gate } from './gate.js';
import { liveTheme } from './live-theme.js';
import { decide, watchSelfClaims } from './ops.js';
import { $, esc, toast, showErr, fmtTime, normCode, validCode, toDate, seqLabel } from './ui.js';

let me = '', pend = [], scanner = null, lastCode = '';
const STATUS_TH = { pending: 'รอยืนยัน', claimed: 'รับสิทธิ์แล้ว', forfeited: 'สละสิทธิ์', cancelled: 'ยกเลิก' };

liveTheme('desk');
gate(['admin', 'controller'], 'จุดรับรางวัล (เจ้าหน้าที่)', ({ email }) => {
  me = email;
  watchSelfClaims(c => { toast('รหัส ' + c.code + ' ยืนยันรับสิทธิ์จากมือถือแล้ว'); if (c.code === lastCode) lookup(lastCode); });
  onSnapshot(query(collection(db, P('winners')), where('status', '==', 'pending')), snap => {
    pend = snap.docs.map(d => ({ id: d.id, ...d.data() }))
      .sort((a, b) => (toDate(a.drawnAt) || 0) - (toDate(b.drawnAt) || 0) || String(a.seqCat || '').localeCompare(String(b.seqCat || '')) || (Number(a.seq) || 0) - (Number(b.seq) || 0));
    renderPend();
  }, showErr);
  $('form').onsubmit = (e) => { e.preventDefault(); lookup($('code').value); };
  $('scanBtn').onclick = toggleScan;
  $('code').focus();
});

function renderPend() {
  $('pendCount').textContent = pend.length + ' คน';
  $('pendList').innerHTML = pend.length ? pend.map(w => `<div class="wrow">
      <div><b>${esc(w.name)}</b> <span class="note">${esc(w.code)} • ${esc(w.department || '')}</span><br><span style="color:var(--gold2)">${esc(w.prizeName)}</span>${seqLabel(w) ? ` <span class="seqtag">${esc(seqLabel(w))}</span>` : ''} <span class="note">${esc(fmtTime(w.drawnAt))}</span></div>
      <div class="row"><button class="okbtn small" data-claim="${esc(w.id)}">รับสิทธิ์</button><button class="danger small" data-forfeit="${esc(w.id)}">สละสิทธิ์</button></div></div>`).join('')
    : '<p class="muted">ไม่มีผู้รอยืนยัน</p>';
  bindButtons($('pendList'));
}

function bindButtons(root) {
  root.querySelectorAll('[data-claim]').forEach(b => b.onclick = () => act(b.dataset.claim, 'claimed', b));
  root.querySelectorAll('[data-forfeit]').forEach(b => b.onclick = () => {
    if (confirm('ยืนยันให้สละสิทธิ์? (จะไม่ได้ลุ้นรางวัลอื่นอีก)')) act(b.dataset.forfeit, 'forfeited', b);
  });
}
async function act(id, status, btn) {
  btn.disabled = true;
  try {
    const ok = await decide(id, status, me);
    toast(ok ? (status === 'claimed' ? 'บันทึกรับสิทธิ์แล้ว' : 'บันทึกสละสิทธิ์แล้ว') : 'รายการนี้ถูกบันทึกไปแล้ว');
    if (lastCode) lookup(lastCode);
  } catch (e) { showErr(e); btn.disabled = false; }
}

async function lookup(raw) {
  const code = normCode(raw); if (!code) return;
  if (!validCode(code)) return toast('รูปแบบรหัสไม่ถูกต้อง');
  lastCode = code;
  const out = $('result');
  try {
    const s = await getDoc(doc(db, P('people'), code));
    if (!s.exists()) { out.innerHTML = `<div class="panel" style="text-align:center"><p class="bad" style="font-size:18px">ไม่พบรหัสพนักงาน ${esc(code)}</p></div>`; return; }
    const p = s.data(), w = p.win;
    let body;
    if (!w) body = '<p class="muted" style="font-size:18px">ไม่ได้รับรางวัล</p>';
    else {
      const wid = w.roundId + '_' + code;
      body = `<div class="muted">รางวัล</div><div class="big">${esc(w.prizeName)}</div>${seqLabel(w) ? `<div class="seqbig">${esc(seqLabel(w))}</div><br>` : ''}
        <span class="status ${w.status === 'claimed' ? 'ok' : w.status === 'pending' ? 'warn' : 'bad'}">${STATUS_TH[w.status] || esc(w.status)}</span>
        ${w.status === 'pending' ? `<div class="row" style="justify-content:center;margin-top:16px"><button class="okbtn" data-claim="${esc(wid)}" style="font-size:18px;padding:14px 28px">รับสิทธิ์</button><button class="danger" data-forfeit="${esc(wid)}">สละสิทธิ์</button></div>` : ''}`;
    }
    out.innerHTML = `<div class="card"><div class="muted">${esc(code)} • ${esc(p.department || '')}</div><div class="big" style="font-size:26px">${esc(p.name)}</div>
      <div class="note">${p.checkedIn ? 'เช็คอินแล้ว' : 'ยังไม่เช็คอิน'}${p.note ? ' • ' + esc(p.note) : ''}</div><div style="margin-top:12px">${body}</div></div>`;
    bindButtons(out);
  } catch (e) { showErr(e); }
}

function loadScanner() {
  if (window.Html5Qrcode) return Promise.resolve();
  return new Promise((res, rej) => {
    const s = document.createElement('script');
    s.src = 'https://cdn.jsdelivr.net/npm/html5-qrcode@2.3.8/html5-qrcode.min.js';
    s.onload = res; s.onerror = () => rej(new Error('load')); document.head.appendChild(s);
  });
}
function closeScan() { $('reader').classList.add('hidden'); $('scanBtn').textContent = 'สแกน QR บัตร'; }
async function toggleScan() {
  if (scanner) { await scanner.stop().catch(() => {}); scanner = null; closeScan(); return; }
  try { await loadScanner(); } catch (e) { return toast('โหลดตัวสแกนไม่สำเร็จ'); }
  $('reader').classList.remove('hidden'); $('scanBtn').textContent = 'ปิดกล้อง';
  scanner = new window.Html5Qrcode('reader');
  try {
    await scanner.start({ facingMode: 'environment' }, { fps: 10, qrbox: 230 }, async (text) => {
      let code = text; try { const u = new URL(text); code = u.searchParams.get('code') || text; } catch (e) { /* รหัสล้วน */ }
      await scanner.stop().catch(() => {}); scanner = null; closeScan();
      $('code').value = code; lookup(code);
    }, () => {});
  } catch (e) { scanner = null; closeScan(); toast('เปิดกล้องไม่ได้ กรุณากรอกรหัสแทน'); }
}
