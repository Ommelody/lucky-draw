import { P } from './org.js';
import { db } from './fb.js';
import {
  collection, doc, getDoc, getDocs, getDocsFromServer, onSnapshot, orderBy, query, runTransaction, serverTimestamp, setDoc, where
} from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js';
import { gate } from './gate.js';
import { liveTheme } from './live-theme.js';
import { decide, watchSelfClaims } from './ops.js';
import { $, esc, toast, showErr, shuffle, uid, fmtTime, isImageData, groupLabel, DEFAULT_SETTINGS } from './ui.js';

const stageRef = () => doc(db, P('stage'), 'current');
let me = '', prizes = [], sel = null, settings = { ...DEFAULT_SETTINGS }, winners = [], unsubW = null, busy = false, lastRem = null;
const imgCache = {};
const remaining = (p) => Math.max(0, (Number(p.quantity) || 0) - (Number(p.claimed) || 0) - (Number(p.pending) || 0));

liveTheme('draw');
gate(['admin', 'controller'], 'หน้ากดสุ่ม (พิธีกร)', ({ email }) => {
  me = email;
  onSnapshot(doc(db, P('settings'), 'event'), s => { settings = { ...DEFAULT_SETTINGS, ...(s.data() || {}) }; renderPrizes(); renderSel(); if (poolUnsub) watchPool(); }, showErr);
  onSnapshot(query(collection(db, P('prizes')), orderBy('order')), snap => {
    prizes = snap.docs.map(d => ({ id: d.id, ...d.data() }));
    renderPrizes(); renderSel();
  }, showErr);
  watchSelfClaims(c => toast('ผู้โชคดีรหัส ' + c.code + ' ยืนยันรับสิทธิ์แล้ว'));
  $('drawBtn').onclick = draw;
  $('claimAll').onclick = claimAll;
  $('idleBtn').onclick = () => setDoc(stageRef(), { phase: 'idle', updatedAt: serverTimestamp(), by: me }).then(() => toast('จอ Display กลับหน้าต้อนรับแล้ว')).catch(showErr);
});

function renderPrizes() {
  const box = $('prizeList');
  if (!prizes.length) { box.innerHTML = '<p class="muted">ยังไม่มีของรางวัล (เพิ่มได้ที่หน้า Admin)</p>'; return; }
  box.innerHTML = '';
  prizes.forEach(p => {
    const r = remaining(p);
    const d = document.createElement('div');
    d.className = 'prize' + (sel === p.id ? ' sel' : '') + (r || p.pending ? '' : ' done');
    d.innerHTML = `<div class="grow"><b>${esc(p.name)}</b><br><span class="note">จำนวน ${p.quantity || 0} • รับแล้ว ${p.claimed || 0} • รอยืนยัน ${p.pending || 0} • เหลือ ${r}</span><br><span class="gtag">สิทธิ์: ${esc(groupLabel(p, settings))}</span></div>
      <span class="status ${r ? '' : (p.pending ? 'warn' : 'ok')}">${r ? 'พร้อมสุ่ม' : (p.pending ? 'รอยืนยัน' : 'ครบแล้ว')}</span>`;
    d.onclick = () => selectPrize(p.id);
    box.appendChild(d);
  });
}

async function selectPrize(id) {
  watchPool();                                   // เริ่มฟังรายชื่อผู้มีสิทธิ์ (ครั้งแรกเท่านั้น)
  if (busy) return toast('กำลังสุ่มอยู่ กรุณารอสักครู่');
  const p = prizes.find(x => x.id === id); if (!p) return;
  const changed = sel !== id;
  sel = id; lastRem = null;
  if (changed) {
    winners = [];
    if (unsubW) unsubW();
    unsubW = onSnapshot(query(collection(db, P('winners')), where('prizeId', '==', id)), snap => {
      winners = snap.docs.map(d => ({ id: d.id, ...d.data() }));
      renderSel();
    }, showErr);
  }
  renderPrizes(); renderSel(); loadImg(p);
  try {
    await setDoc(stageRef(), {
      phase: 'ready', prizeId: p.id, prizeName: p.name, hasImage: !!p.hasImage, imageVer: p.imageVer || 0, groupNames: groupLabel(p, settings),
      roundId: null, count: 0, winners: [], pool: [], prevNames: [], updatedAt: serverTimestamp(), by: me
    });
  } catch (e) { showErr(e); }
}

async function loadImg(p) {
  const img = $('selImg');
  if (!p.hasImage) { img.classList.add('hidden'); return; }
  const key = p.id + ':' + (p.imageVer || 0);
  if (!(key in imgCache)) {
    try { const s = await getDoc(doc(db, P('prizeImages'), p.id)); imgCache[key] = s.exists() ? s.data().data : ''; } catch (e) { imgCache[key] = ''; }
  }
  if (sel !== p.id) return;
  if (isImageData(imgCache[key])) { img.src = imgCache[key]; img.classList.remove('hidden'); } else img.classList.add('hidden');
}

function renderSel() {
  const p = prizes.find(x => x.id === sel);
  $('noSel').classList.toggle('hidden', !!p); $('selBox').classList.toggle('hidden', !p);
  if (!p) { $('pendPanel').classList.add('hidden'); $('doneTPanel').classList.add('hidden'); return; }
  const r = remaining(p);
  $('selName').textContent = p.name;
  $('selMeta').textContent = `จำนวน ${p.quantity || 0} • รับสิทธิ์แล้ว ${p.claimed || 0} • รอยืนยัน ${p.pending || 0} • ยังขาด ${r} • ผู้มีสิทธิ์ลุ้น: ${groupLabel(p, settings)}`;
  const cnt = $('drawCount'); cnt.max = Math.max(1, r);
  if (lastRem !== r) { cnt.value = Math.max(1, r); lastRem = r; }

  const pend = winners.filter(w => w.status === 'pending').sort((a, b) => String(a.name).localeCompare(String(b.name), 'th'));
  const done = winners.filter(w => w.status === 'claimed');
  let hint = '';
  if (pend.length) hint = `มีผู้รอยืนยัน ${pend.length} คน ` + (settings.claimMode === 'self' ? 'รอผู้โชคดีกดยืนยันจากมือถือ หรือกดแทนได้ ' : 'รอยืนยันที่จุดรับรางวัล หรือกดที่นี่ได้ ') + '(ไม่มารับ = สละสิทธิ์ แล้วจึงสุ่มรอบถัดไป)';
  else if (!r) hint = 'รางวัลนี้ครบจำนวนแล้ว';
  $('drawHint').textContent = hint;
  $('drawBtn').disabled = busy || !!hint;
  $('drawBtn').textContent = busy ? 'กำลังหมุน...' : (p.claimed ? `สุ่มใหม่ (ยังขาด ${r})` : 'เริ่มหมุน');

  $('pendPanel').classList.toggle('hidden', !pend.length);
  $('pendList').innerHTML = pend.map(w => `<div class="wrow"><div><b>${esc(w.name)}</b> <span class="note">${esc(w.code)}</span><br><span class="note">${esc(w.department || '')}</span></div>
    <div class="row"><button class="okbtn small" data-claim="${esc(w.id)}">รับสิทธิ์</button><button class="danger small" data-forfeit="${esc(w.id)}">สละสิทธิ์</button></div></div>`).join('');
  $('pendList').querySelectorAll('[data-claim]').forEach(b => b.onclick = () => decideBtn(b.dataset.claim, 'claimed', b));
  $('pendList').querySelectorAll('[data-forfeit]').forEach(b => b.onclick = () => {
    if (confirm('ยืนยันให้ผู้โชคดีคนนี้สละสิทธิ์? (จะไม่ได้ลุ้นรางวัลอื่นอีก)')) decideBtn(b.dataset.forfeit, 'forfeited', b);
  });

  $('doneTPanel').classList.toggle('hidden', !done.length);
  $('doneList').innerHTML = done.map(w => `<div class="wrow"><div><b>${esc(w.name)}</b> <span class="note">${esc(w.code)} • ${esc(w.department || '')}</span></div><span class="status ok">รับสิทธิ์แล้ว ${esc(fmtTime(w.decidedAt))}</span></div>`).join('');
}

async function draw() {
  const p = prizes.find(x => x.id === sel); if (!p || busy) return;
  const r = remaining(p);
  let n = parseInt($('drawCount').value, 10);
  if (!(n >= 1)) return toast('จำนวนที่จะสุ่มไม่ถูกต้อง');
  n = Math.min(n, r);
  if (!n) return toast('รางวัลนี้ครบจำนวนแล้ว');
  if (winners.some(w => w.status === 'pending')) return toast('กรุณายืนยันผู้ที่รอยืนยันก่อน');

  busy = true; renderSel();
  const roundId = uid();
  let spinning = false;
  try {
    const allowed = (p.groups || []).length ? new Set(p.groups) : null;   // กลุ่มที่มีสิทธิ์ลุ้นรางวัลนี้
    const pool = shuffle((await currentPool()).filter(x => !allowed || allowed.has(x.group || '')));
    if (!pool.length) throw new Error('ไม่มีผู้มีสิทธิ์ลุ้นรางวัลนี้' + (allowed ? ` ในกลุ่ม ${groupLabel(p, settings)}` : '') + (settings.requireCheckin ? ' ที่เช็คอินแล้ว' : ''));
    const sample = pool.slice(0, 80).map(x => String(x.name || ''));
    const count = Math.min(n, pool.length);
    const prevNames = winners.filter(w => w.status === 'claimed').map(w => w.name);
    const base = { prizeId: p.id, prizeName: p.name, hasImage: !!p.hasImage, imageVer: p.imageVer || 0, groupNames: groupLabel(p, settings), roundId, pool: sample, prevNames, by: me };

    // จอ Display เริ่มหมุนทันที
    await setDoc(stageRef(), { ...base, phase: 'spinning', count, winners: [], updatedAt: serverTimestamp() });
    spinning = true;

    const picked = await runTransaction(db, async (tx) => {
      const prizeRef = doc(db, P('prizes'), p.id);
      const ps = await tx.get(prizeRef);
      if (!ps.exists()) throw new Error('ไม่พบรางวัล');
      const pd = ps.data();
      const left = remaining(pd);
      if (left <= 0) throw new Error('รางวัลนี้ครบจำนวนแล้ว');
      const want = Math.min(count, left);
      const out = [];
      for (const c of pool) {
        if (out.length >= want) break;
        const s = await tx.get(doc(db, P('people'), c.code));
        if (!s.exists()) continue;
        const d = s.data();
        if (d.win) continue;                                   // ได้แล้วคัดออก
        if (settings.requireCheckin && d.checkedIn !== true) continue;
        if (allowed && !allowed.has(d.group || '')) continue;
        out.push({ code: s.id, name: String(d.name || ''), department: String(d.department || '') });
      }
      if (!out.length) throw new Error('ไม่มีผู้มีสิทธิ์เหลืออยู่');
      const win = { prizeId: p.id, prizeName: String(pd.name || ''), status: 'pending', roundId, at: serverTimestamp() };
      out.forEach(w => {
        tx.update(doc(db, P('people'), w.code), { win });
        tx.set(doc(db, P('winners'), roundId + '_' + w.code), {
          code: w.code, name: w.name, department: w.department, prizeId: p.id, prizeName: win.prizeName,
          roundId, status: 'pending', drawnAt: serverTimestamp(), drawnBy: me, decidedAt: null, decidedBy: null
        });
      });
      tx.update(prizeRef, { pending: (Number(pd.pending) || 0) + out.length });
      tx.set(stageRef(), { ...base, prizeName: win.prizeName, phase: 'revealed', count: out.length,
        winners: out.map(w => ({ ...w, status: 'pending' })), updatedAt: serverTimestamp() });
      return out;
    });
    toast(`สุ่มได้ ${picked.length} คน • รอผู้โชคดียืนยันรับสิทธิ์`);
  } catch (e) {
    showErr(e);
    if (spinning) {
      setDoc(stageRef(), { phase: 'ready', prizeId: p.id, prizeName: p.name, hasImage: !!p.hasImage, imageVer: p.imageVer || 0, groupNames: groupLabel(p, settings),
        roundId: null, count: 0, winners: [], pool: [], prevNames: [], updatedAt: serverTimestamp(), by: me }).catch(() => {});
    }
  } finally { busy = false; renderSel(); }
}

async function decideBtn(winnerId, status, btn) {
  if (btn) btn.disabled = true;
  try { await decide(winnerId, status, me); } catch (err) { showErr(err); if (btn) btn.disabled = false; }
}

async function claimAll() {
  const pend = winners.filter(w => w.status === 'pending');
  if (!pend.length || !confirm(`ยืนยันรับสิทธิ์ทั้งหมด ${pend.length} คน?`)) return;
  $('claimAll').disabled = true;
  for (const w of pend) await decideBtn(w.id, 'claimed');
  $('claimAll').disabled = false;
}

/* รายชื่อผู้มีสิทธิ์ (ยังไม่ได้รางวัล [+ เช็คอินแล้ว]) แบบฟังต่อเนื่อง
 * อ่านเต็มครั้งแรกครั้งเดียว ต่อจากนั้นคิดเฉพาะคนที่เปลี่ยน (เช็คอินเพิ่ม/ได้รางวัล) แทนการอ่านทั้งหมดทุกครั้งที่สุ่ม
 * ทุกคนที่ถูกเลือกยังถูกตรวจซ้ำกับเซิร์ฟเวอร์ใน transaction เสมอ */
let poolUnsub = null, poolKey = '', poolDocs = null, poolFromServer = false;
function poolQuery() {
  const conds = [where('win', '==', null)];
  if (settings.requireCheckin) conds.push(where('checkedIn', '==', true));
  return query(collection(db, P('people')), ...conds);
}
function watchPool() {
  const key = settings.requireCheckin ? 'checkedin' : 'all';
  if (poolUnsub && key === poolKey) return;
  if (poolUnsub) poolUnsub();
  poolKey = key; poolDocs = null; poolFromServer = false;
  poolUnsub = onSnapshot(poolQuery(), (s) => {
    poolDocs = s.docs.map(d => ({ code: d.id, ...d.data() }));
    poolFromServer = !s.metadata.fromCache;
  }, () => { poolUnsub = null; poolDocs = null; });
}
async function currentPool() {
  watchPool();
  if (poolDocs && poolFromServer) return poolDocs;          // ข้อมูลล่าสุดจากเซิร์ฟเวอร์ ไม่ต้องอ่านซ้ำ
  const snap = await getDocsFromServer(poolQuery());         // ยังไม่พร้อม/เป็นข้อมูลจากแคช: อ่านจากเซิร์ฟเวอร์ครั้งนี้
  return snap.docs.map(d => ({ code: d.id, ...d.data() }));
}
