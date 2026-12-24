import { P, ORG } from './org.js';
import { db } from './fb.js';
import {
  collection, doc, getDoc, getDocs, getDocsFromServer, onSnapshot, orderBy, query, runTransaction, serverTimestamp, setDoc, where
} from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js';
import { gate } from './gate.js';
import { liveTheme } from './live-theme.js';
import { decide, watchSelfClaims } from './ops.js';
import { $, esc, toast, showErr, shuffle, uid, fmtTime, isImageData, groupLabel, DEFAULT_SETTINGS, seqLabel } from './ui.js';

const stageRef = () => doc(db, P('stage'), 'current');
const CID = uid();   // รหัสเครื่องนี้: แยกการเปลี่ยนแปลงของเครื่องตัวเองออกจากเครื่องอื่น
let roundView = null, remoteBusy = false, lastStageKey = '';
let me = '', prizes = [], sel = null, catFilter = null, multi = [], mCounts = {}, mLast = {}, mReadyTimer = null, settings = { ...DEFAULT_SETTINGS }, winners = [], unsubW = null, busy = false, lastRem = null;
const imgCache = {};
const isGame = (p) => p && p.kind === 'game';      // รายการเกม: สุ่มผู้เล่น (คัดออกแยกจากของรางวัล)
const remaining = (p) => Math.max(0, (Number(p.quantity) || 0) - (Number(p.claimed) || 0) - (Number(p.pending) || 0));

liveTheme('draw');
gate(['admin', 'controller'], 'หน้ากดสุ่ม (พิธีกร)', ({ email }) => {
  me = email;
  onSnapshot(doc(db, P('settings'), 'event'), s => { settings = { ...DEFAULT_SETTINGS, ...(s.data() || {}) }; renderPrizes(); renderSel(); rewatchPools(); }, showErr);
  onSnapshot(query(collection(db, P('prizes')), orderBy('order')), snap => {
    prizes = snap.docs.map(d => ({ id: d.id, ...d.data() }));
    renderPrizes(); renderSel();
  }, showErr);
  onSnapshot(stageRef(), s => applyStage(s.data() || {}), showErr);   // ซิงก์การเลือกรางวัลระหว่างหลายเครื่อง
  watchSelfClaims(c => toast('ผู้โชคดีรหัส ' + c.code + ' ยืนยันรับสิทธิ์แล้ว'));
  $('drawBtn').onclick = draw;
  $('mDrawBtn').onclick = drawMulti;
  $('prSearch').oninput = () => renderPrizes();
  $('mClear').onclick = () => { multi = []; roundView = null; afterMultiChange(); };
  $('rClose').onclick = () => { roundView = null; watchMulti(); };   // ปิดเฉพาะเครื่องนี้ (จอ Display ยังแสดงผลเดิม)
  $('rMore').onclick = () => { if (!roundView) return; const ids = roundView.ids.filter(id => { const p = prizes.find(x => x.id === id); return p && remaining(p) > 0; }); if (!ids.length) return toast('รางวัลในรอบนี้ครบแล้ว'); roundView = null; multi = ids; afterMultiChange(); };
  $('claimAll').onclick = claimAll;
  $('rulesBtn').onclick = () => setDoc(stageRef(), { phase: 'rules', updatedAt: serverTimestamp(), by: me, client: CID }).then(() => toast('จอ Display แสดงกติกาการรับรางวัลแล้ว')).catch(showErr);
  $('idleBtn').onclick = () => setDoc(stageRef(), { phase: 'idle', updatedAt: serverTimestamp(), by: me, client: CID }).then(() => toast('จอ Display กลับหน้าต้อนรับแล้ว')).catch(showErr);
});

function renderPrizes() {
  const box = $('prizeList');
  if (!prizes.length) { box.innerHTML = '<p class="muted">ยังไม่มีของรางวัล (เพิ่มได้ที่หน้า Admin)</p>'; return; }
  box.innerHTML = '';
  const games = prizes.filter(isGame), items = prizes.filter(p => !isGame(p));
  const section = (title, list) => {
    if (!list.length) return;
    const h = document.createElement('h3'); h.textContent = title; h.style.margin = '14px 0 4px'; box.appendChild(h);
    list.forEach(p => {
      const r = remaining(p), g = isGame(p);
      const d = document.createElement('div');
      const checked = multi.includes(p.id);
      d.className = 'prize' + (sel === p.id ? ' sel' : '') + (checked ? ' msel' : '') + (r || p.pending ? '' : ' done');
      d.innerHTML = (g ? '' : `<input type="checkbox" class="mchk" title="รวมในการสุ่มหลายรางวัล" ${checked ? 'checked' : ''} ${!r && !checked ? 'disabled' : ''}>`) + (g
        ? `<div class="grow"><b>🎲 ${esc(p.name)}</b><br><span class="note">ผู้เล่น ${p.quantity || 0} คน • เลือกแล้ว ${p.claimed || 0} • ยังขาด ${r}</span><br><span class="gtag">สิทธิ์: ${esc(groupLabel(p, settings))}</span></div>
          <span class="status ${r ? '' : 'ok'}">${r ? 'พร้อมสุ่ม' : 'ครบแล้ว'}</span>`
        : `<div class="grow"><b>${esc(p.name)}</b>${p.sponsor ? ` <span class="note">• ${esc(p.sponsor)}</span>` : ''}<br><span class="note">จำนวน ${p.quantity || 0} • รับแล้ว ${p.claimed || 0} • รอยืนยัน ${p.pending || 0} • เหลือ ${r}</span><br><span class="gtag">สิทธิ์: ${esc(groupLabel(p, settings))}</span></div>
          <span class="status ${r ? '' : (p.pending ? 'warn' : 'ok')}">${r ? 'พร้อมสุ่ม' : (p.pending ? 'รอยืนยัน' : 'ครบแล้ว')}</span>`);
      const cb = d.querySelector('.mchk');
      if (cb) cb.onclick = (e) => { e.stopPropagation(); try { toggleMulti(p.id, cb.checked); } catch (err) { showErr(err); } };
      d.onclick = () => selectPrize(p.id);
      box.appendChild(d);
    });
  };
  const hasCats = items.some(p => p.category);
  renderCatBar(games, items);
  const q = hasCats ? ($('prSearch').value || '').trim().toLowerCase() : '';
  if (!q && (!hasCats || catFilter === '__game')) section(games.length ? '🎲 สุ่มเล่นเกม (ถูกเลือกแล้วตัดออกจากเกมถัดไป)' : '', games);
  const hit = (p) => !q || (String(p.name) + ' ' + (p.sponsor || '')).toLowerCase().includes(q);
  const cats = [...new Set(items.map(p => p.category || ''))];
  if (cats.length === 1 && !cats[0] && !q) { section(games.length ? '🏆 สุ่มรางวัล (ทุกคนมีสิทธิ์ลุ้น)' : '', items); return; }
  const list = (q ? items : items.filter(p => (p.category || '') === catFilter)).filter(hit);
  const glist = games.filter(hit);
  if (q) { section(glist.length ? '🎲 เกม' : '', glist); section(`🔎 ผลค้นหา "${q}" (${list.length})`, list); if (!list.length && !glist.length) box.insertAdjacentHTML('beforeend', '<p class="muted">ไม่พบรางวัลที่ค้นหา</p>'); return; }
  if (catFilter === '__game') return;
  section('', list);
}

/* แท็บรอบ/หมวด (แสดงทีละหมวด) + ติ๊กทั้งหมวด */
function renderCatBar(games, items) {
  const cats = [...new Set(items.map(p => p.category || ''))];
  const hasCats = cats.some(Boolean);
  $('catBar').classList.toggle('hidden', !hasCats);
  if (!hasCats) return;
  const keys = [...cats, ...(games.length ? ['__game'] : [])];
  if (catFilter == null || !keys.includes(catFilter)) {
    let saved = null; try { saved = localStorage.getItem('ld_cat:' + ORG); } catch (e) { /* ignore */ }
    catFilter = keys.includes(saved) ? saved : (cats.find(c => items.some(p => (p.category || '') === c && remaining(p) > 0)) ?? keys[0]);
  }
  const left = (c) => items.filter(p => (p.category || '') === c).reduce((n, p) => n + remaining(p), 0);
  $('catTabs').innerHTML = keys.map(k => k === '__game'
    ? `<button data-cat="__game" class="${catFilter === k ? 'on' : ''}">🎲 เกม<span class="n">${games.length}</span></button>`
    : `<button data-cat="${esc(k)}" class="${catFilter === k ? 'on' : ''}">${esc(k || 'ไม่ระบุรอบ')}<span class="n">เหลือ ${left(k)}</span></button>`).join('');
  $('catTabs').querySelectorAll('[data-cat]').forEach(b => b.onclick = () => {
    catFilter = b.dataset.cat; $('prSearch').value = '';
    try { localStorage.setItem('ld_cat:' + ORG, catFilter); } catch (e) { /* ignore */ }
    renderPrizes(); $('prizeList').scrollTop = 0;
  });
  const open = items.filter(p => (p.category || '') === catFilter && remaining(p) > 0);
  const allOn = open.length > 0 && open.every(p => multi.includes(p.id));
  const tb = $('tickCat');
  tb.classList.toggle('hidden', catFilter === '__game');
  tb.disabled = !open.length;
  tb.textContent = allOn ? 'ยกเลิกติ๊กทั้งหมวด' : `ติ๊กทั้งหมวด (${open.length})`;
  tb.onclick = () => {
    if (busy || remoteBusy) return toast('กำลังสุ่มอยู่ กรุณารอสักครู่');
    const ids = open.map(p => p.id);
    roundView = null;
    multi = allOn ? multi.filter(x => !ids.includes(x)) : [...new Set([...multi, ...ids])];
    try { afterMultiChange(); } catch (e) { showErr(e); }
  };
}

async function selectPrize(id) {
  if (busy || remoteBusy) return toast('กำลังสุ่มอยู่ กรุณารอสักครู่');
  const p = prizes.find(x => x.id === id); if (!p) return;
  selectLocal(p);
  lastStageKey = '';
  try {
    await setDoc(stageRef(), {
      phase: 'ready', prizeId: p.id, prizeName: p.name, sponsor: String(p.sponsor || ''), kind: isGame(p) ? 'game' : 'prize', hasImage: !!p.hasImage, imageVer: p.imageVer || 0, groupNames: groupLabel(p, settings),
      roundId: null, count: 0, winners: [], pool: [], prevNames: [], updatedAt: serverTimestamp(), by: me, client: CID
    });
  } catch (e) { showErr(e); }
}
/** เลือกรางวัลเดียวบนเครื่องนี้ (ไม่เขียนจอ) */
function selectLocal(p) {
  const id = p.id;
  if (multi.length || roundView) { multi = []; roundView = null; $('multiPanel').classList.add('hidden'); sel = null; }   // คลิกรางวัล = กลับเป็นสุ่มทีละรางวัล
  watchPool(isGame(p) ? 'game' : 'prize');       // เริ่มฟังรายชื่อผู้มีสิทธิ์ของประเภทนี้ (ครั้งแรกเท่านั้น)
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
  $('mDrawBtn').disabled = $('mDrawBtn').disabled || remoteBusy;
  if (multi.length || roundView) { $('noSel').classList.add('hidden'); $('selBox').classList.add('hidden'); $('selPanel').classList.add('hidden'); return renderMulti(); }
  $('multiPanel').classList.add('hidden'); $('selPanel').classList.remove('hidden');
  const p = prizes.find(x => x.id === sel);
  $('noSel').classList.toggle('hidden', !!p); $('selBox').classList.toggle('hidden', !p);
  if (!p) { $('pendPanel').classList.add('hidden'); $('doneTPanel').classList.add('hidden'); return; }
  const r = remaining(p);
  $('selName').textContent = (isGame(p) ? '🎲 ' : '') + p.name;
  if (isGame(p)) return renderGameSel(p, r);
  $('doneTitle').textContent = 'ผู้ได้รับรางวัลนี้แล้ว';
  $('selMeta').textContent = `จำนวน ${p.quantity || 0} • รับสิทธิ์แล้ว ${p.claimed || 0} • รอยืนยัน ${p.pending || 0} • ยังขาด ${r} • ผู้มีสิทธิ์ลุ้น: ${groupLabel(p, settings)}`;
  const cnt = $('drawCount'); cnt.max = Math.max(1, r);
  if (lastRem !== r) { cnt.value = Math.max(1, r); lastRem = r; }

  const pend = winners.filter(w => w.status === 'pending').sort((a, b) => String(a.name).localeCompare(String(b.name), 'th'));
  const done = winners.filter(w => w.status === 'claimed');
  let hint = '';
  // สุ่มต่อได้ทันทีเมื่อมีที่ว่าง (เช่น มีคนสละสิทธิ์) ไม่ต้องรอให้ผู้รอยืนยันกดรับครบก่อน
  if (!r && pend.length) hint = `ครบจำนวนแล้ว (รอยืนยัน ${pend.length} คน) • ถ้ามีคนไม่มารับ กด "สละสิทธิ์" แล้วสุ่มเพิ่มได้ทันที`;
  else if (!r) hint = 'รางวัลนี้ครบจำนวนแล้ว';
  else if (pend.length) hint = `มีผู้รอยืนยัน ${pend.length} คน • สุ่มเพิ่มได้อีก ${r} คนโดยไม่ต้องรอยืนยัน`;
  $('drawHint').textContent = hint;
  $('drawBtn').disabled = busy || remoteBusy || !r;
  $('drawBtn').textContent = busy ? 'กำลังหมุน...' : ((p.claimed || pend.length) ? `สุ่มเพิ่ม (ยังขาด ${r})` : 'เริ่มหมุน');

  $('pendPanel').classList.toggle('hidden', !pend.length);
  $('pendList').innerHTML = pend.map(w => `<div class="wrow"><div><b>${esc(w.name)}</b> <span class="note">${esc(w.code)}</span>${stg(w)}<br><span class="note">${esc(w.department || '')}</span></div>
    <div class="row"><button class="okbtn small" data-claim="${esc(w.id)}">รับสิทธิ์</button><button class="danger small" data-forfeit="${esc(w.id)}">สละสิทธิ์</button></div></div>`).join('');
  $('pendList').querySelectorAll('[data-claim]').forEach(b => b.onclick = () => decideBtn(b.dataset.claim, 'claimed', b));
  $('pendList').querySelectorAll('[data-forfeit]').forEach(b => b.onclick = () => {
    if (confirm('ยืนยันให้ผู้โชคดีคนนี้สละสิทธิ์? (จะไม่ได้ลุ้นรางวัลอื่นอีก)')) decideBtn(b.dataset.forfeit, 'forfeited', b);
  });

  $('doneTPanel').classList.toggle('hidden', !done.length);
  $('doneList').innerHTML = done.map(w => `<div class="wrow"><div><b>${esc(w.name)}</b> <span class="note">${esc(w.code)} • ${esc(w.department || '')}</span>${stg(w)}</div><span class="status ok">รับสิทธิ์แล้ว ${esc(fmtTime(w.decidedAt))}</span></div>`).join('');
}

async function draw() {
  const p = prizes.find(x => x.id === sel); if (!p || busy) return;
  const r = remaining(p);
  let n = parseInt($('drawCount').value, 10);
  if (!(n >= 1)) return toast('จำนวนที่จะสุ่มไม่ถูกต้อง');
  n = Math.min(n, r);
  if (!n) return toast('รางวัลนี้ครบจำนวนแล้ว');
  const game = isGame(p), kind = game ? 'game' : 'prize';

  busy = true; renderSel();
  const roundId = uid();
  let spinning = false;
  try {
    const allowed = (p.groups || []).length ? new Set(p.groups) : null;   // กลุ่มที่มีสิทธิ์ลุ้นรางวัลนี้
    const pool = shuffle((await currentPool(kind)).filter(x => (!allowed || allowed.has(x.group || '')) && (!game || !x.game)));
    if (!pool.length) throw new Error((game ? 'ไม่มีผู้ที่ยังไม่เคยถูกเลือกเล่นเกม' : 'ไม่มีผู้มีสิทธิ์ลุ้นรางวัลนี้') + (allowed ? ` ในกลุ่ม ${groupLabel(p, settings)}` : '') + (settings.requireCheckin ? ' ที่เช็คอินแล้ว' : ''));
    const sample = pool.slice(0, 80).map(x => String(x.name || ''));
    const count = Math.min(n, pool.length);
    const prevNames = winners.filter(w => game ? w.status === 'picked' : (w.status === 'claimed' || w.status === 'pending')).map(w => w.name);
    const base = { kind, prizeId: p.id, prizeName: p.name, sponsor: String(p.sponsor || ''), hasImage: !!p.hasImage, imageVer: p.imageVer || 0, groupNames: groupLabel(p, settings), roundId, pool: sample, prevNames, by: me, client: CID };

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
        if (game ? d.game : d.win) continue;                    // ได้แล้วคัดออก (เกมกับรางวัลนับแยกกัน)
        if (settings.requireCheckin && d.checkedIn !== true) continue;
        if (allowed && !allowed.has(d.group || '')) continue;
        out.push({ code: s.id, name: String(d.name || ''), department: String(d.department || '') });
      }
      if (!out.length) throw new Error('ไม่มีผู้มีสิทธิ์เหลืออยู่');
      if (!game) await assignSeqs(tx, p.id, pd, out);
      if (game) {
        // สุ่มเล่นเกม: ถูกเลือกทันที ไม่ต้องยืนยันรับสิทธิ์
        const gm = { itemId: p.id, itemName: String(pd.name || ''), roundId, at: serverTimestamp() };
        out.forEach(w => {
          tx.update(doc(db, P('people'), w.code), { game: gm });
          tx.set(doc(db, P('winners'), roundId + '_' + w.code), {
            type: 'game', code: w.code, name: w.name, department: w.department, prizeId: p.id, prizeName: gm.itemName,
            roundId, status: 'picked', drawnAt: serverTimestamp(), drawnBy: me, decidedAt: null, decidedBy: null
          });
        });
        tx.update(prizeRef, { claimed: (Number(pd.claimed) || 0) + out.length });
        tx.set(stageRef(), { ...base, prizeName: gm.itemName, phase: 'revealed', count: out.length,
          winners: out.map(w => ({ ...w, status: 'picked' })), updatedAt: serverTimestamp() });
        return out;
      }
      const win = { prizeId: p.id, prizeName: String(pd.name || ''), status: 'pending', roundId, at: serverTimestamp() };
      out.forEach(w => {
        tx.update(doc(db, P('people'), w.code), { win: { ...win, ...seqOf(w) } });
        tx.set(doc(db, P('winners'), roundId + '_' + w.code), {
          code: w.code, name: w.name, department: w.department, prizeId: p.id, prizeName: win.prizeName, ...seqOf(w),
          roundId, status: 'pending', drawnAt: serverTimestamp(), drawnBy: me, decidedAt: null, decidedBy: null
        });
      });
      tx.update(prizeRef, { pending: (Number(pd.pending) || 0) + out.length });
      tx.set(stageRef(), { ...base, prizeName: win.prizeName, phase: 'revealed', count: out.length,
        winners: out.map(w => ({ ...w, status: 'pending' })), updatedAt: serverTimestamp() });
      return out;
    });
    toast(game ? `เลือกผู้เล่น ${picked.length} คน` : `สุ่มได้ ${picked.length} คน • รอผู้โชคดียืนยันรับสิทธิ์`);
  } catch (e) {
    showErr(e);
    if (spinning) {
      setDoc(stageRef(), { phase: 'ready', kind, prizeId: p.id, prizeName: p.name, sponsor: String(p.sponsor || ''), hasImage: !!p.hasImage, imageVer: p.imageVer || 0, groupNames: groupLabel(p, settings),
        roundId: null, count: 0, winners: [], pool: [], prevNames: [], updatedAt: serverTimestamp(), by: me, client: CID }).catch(() => {});
    }
  } finally { busy = false; renderSel(); }
}

const stg = (w) => w.seq != null ? ` <span class="seqtag">${esc(seqLabel(w))}</span>` : '';
/* ---------- เลขลำดับรางวัล: แจกเลขที่ยังว่าง (ไม่ซ้ำกับผู้ที่รอยืนยัน/รับแล้ว) ---------- */
const seqOf = (w) => (w.seq != null ? { seq: w.seq, seqCat: w.seqCat || '' } : {});
async function assignSeqs(tx, prizeId, pd, list) {
  const nums = (pd.seqNos || []).map(Number).filter(Number.isFinite);
  if (!nums.length) return;
  const known = winners.filter(w => w.prizeId === prizeId && w.seq != null && (w.status === 'pending' || w.status === 'claimed'));
  const snaps = await Promise.all(known.map(w => tx.get(doc(db, P('winners'), w.id))));   // ยืนยันสถานะล่าสุดจากเซิร์ฟเวอร์
  const used = new Set(snaps.filter(s => s.exists() && ['pending', 'claimed'].includes(s.data().status)).map(s => Number(s.data().seq)));
  const free = nums.filter(n => !used.has(n));
  list.forEach((w, i) => { if (free[i] != null) { w.seq = free[i]; w.seqCat = String(pd.category || ''); } });
}

/* ================= สุ่มหลายรางวัลพร้อมกัน ================= */
function toggleMulti(id, on) {
  if (busy || remoteBusy) { toast('กำลังสุ่มอยู่ กรุณารอสักครู่'); renderPrizes(); return; }
  roundView = null;
  multi = on ? [...new Set([...multi, id])] : multi.filter(x => x !== id);
  afterMultiChange();
}
function afterMultiChange() {
  watchMulti();
  if (multi.length) pushMultiReady(0);
  else if (!roundView) setDoc(stageRef(), { phase: 'idle', updatedAt: serverTimestamp(), by: me, client: CID }).catch(() => {});
}
/** ฟังผู้โชคดีของรางวัลที่เลือก (ติ๊กหลายรางวัล หรือผลรอบล่าสุด) บนเครื่องนี้ (ไม่เขียนจอ) */
let watchedKey = '';
function watchMulti() {
  sel = null; lastRem = null;
  const ids = multi.length ? multi : roundView ? roundView.ids : [];
  const key = ids.join(',');
  if (key !== watchedKey) {
    watchedKey = key; winners = [];
    if (unsubW) { unsubW(); unsubW = null; }
  }
  if (ids.length && !unsubW) {
    watchPool('prize');
    const parts = {}, subs = [];
    for (let i = 0; i < ids.length; i += 30) {   // Firestore 'in' รับได้ครั้งละ 30 ค่า
      const part = ids.slice(i, i + 30), key2 = i;
      subs.push(onSnapshot(query(collection(db, P('winners')), where('prizeId', 'in', part)), snap => {
        parts[key2] = snap.docs.map(d => ({ id: d.id, ...d.data() })).filter(w => w.type !== 'game');
        winners = Object.values(parts).flat();
        renderSel();
      }, showErr));
    }
    unsubW = () => subs.forEach(u => u());
    ids.forEach(id => { const p = prizes.find(x => x.id === id); if (p) loadThumb(p); });
  }
  if (!ids.length) { watchedKey = ''; if (unsubW) { unsubW(); unsubW = null; } winners = []; }
  renderPrizes(); renderSel();
}

/* ---------- ซิงก์ระหว่างหลายเครื่อง: ทำตามจอ (stage) ที่เครื่องอื่นเปลี่ยน ---------- */
function applyStage(st) {
  const key = JSON.stringify([st.phase, st.kind, st.prizeId, st.roundId, (st.items || []).map(i => i.prizeId + ':' + i.count)]);
  const mine = st.client === CID;
  remoteBusy = st.phase === 'spinning' && !mine;
  $('remoteNote').classList.toggle('hidden', !remoteBusy);
  if (mine || key === lastStageKey) { if (!mine) renderSel(); lastStageKey = key; return; }
  lastStageKey = key;
  if (busy) return;   // เครื่องนี้กำลังสุ่มเอง
  const ph = st.phase || 'idle';
  if (ph === 'idle' || ph === 'checkin' || ph === 'summary' || ph === 'rules') {
    if (multi.length || roundView || sel) { multi = []; roundView = null; sel = null; if (unsubW) { unsubW(); unsubW = null; } watchedKey = ''; winners = []; renderPrizes(); renderSel(); }
    return;
  }
  if (st.kind === 'multi') {
    if (ph === 'ready') {
      roundView = null;
      multi = (st.items || []).map(i => i.prizeId).filter(id => prizes.some(p => p.id === id));
      (st.items || []).forEach(i => { const p = prizes.find(x => x.id === i.prizeId); if (p) { mLast[p.id] = remaining(p); mCounts[p.id] = i.count; } });
    } else if (ph === 'revealed' || ph === 'spinning') {
      multi = []; roundView = { roundId: st.roundId, ids: (st.items || []).map(i => i.prizeId) };
    }
    watchMulti();
    return;
  }
  const p = prizes.find(x => x.id === st.prizeId);
  if (p) { selectLocal(p); }
}
const multiItems = () => multi.map(id => prizes.find(x => x.id === id)).filter(p => p && !isGame(p));
function plannedCount(p) {
  const r = remaining(p);
  if (mLast[p.id] !== r) { mCounts[p.id] = r; mLast[p.id] = r; }   // จำนวนที่ยังขาดเปลี่ยน = ตั้งค่าเริ่มต้นใหม่
  return Math.max(0, Math.min(r, Number(mCounts[p.id]) || 0));
}
async function loadThumb(p) {
  if (!p.hasImage) return;
  const key = p.id + ':' + (p.imageVer || 0);
  if (!(key in imgCache)) {
    try { const s = await getDoc(doc(db, P('prizeImages'), p.id)); imgCache[key] = s.exists() ? s.data().data : ''; } catch (e) { imgCache[key] = ''; }
    renderSel();
  }
}
function thumbOf(p) { const v = imgCache[p.id + ':' + (p.imageVer || 0)]; return isImageData(v) ? v : ''; }

function renderMulti() {
  const items = multiItems();
  const rv = !multi.length && roundView;   // โหมดผลรอบล่าสุด (ล้างการติ๊กแล้ว)
  $('multiPanel').classList.remove('hidden');
  ['mRows', 'mDrawBtn', 'mHint', 'mClear', 'mNote'].forEach(id => $(id).classList.toggle('hidden', !!rv));
  $('roundBar').classList.toggle('hidden', !rv);
  if (rv) {
    const mine = winners.filter(w => w.roundId === rv.roundId);
    const open = rv.ids.map(id => prizes.find(x => x.id === id)).filter(p => p && remaining(p) > 0);
    $('mSub').textContent = 'ผลการสุ่มรอบล่าสุด';
    $('mTitle').textContent = `ผู้โชคดี ${mine.filter(w => w.status !== 'cancelled').length} คน • รอยืนยัน ${mine.filter(w => w.status === 'pending').length}`;
    $('rMore').disabled = busy || remoteBusy || !open.length;
    $('rMore').textContent = open.length ? `สุ่มเพิ่มช่องที่ว่าง (${open.reduce((n, p) => n + remaining(p), 0)} รางวัล)` : 'รางวัลในรอบนี้ครบแล้ว';
  } else $('mSub').textContent = 'สุ่มหลายรางวัลพร้อมกัน';
  const total = items.reduce((n, p) => n + plannedCount(p), 0);
  if (!rv) $('mTitle').textContent = `${items.length} รายการ • สุ่มรวม ${total} รางวัล`;
  $('mRows').innerHTML = items.map(p => {
    const r = remaining(p), img = thumbOf(p);
    return `<div class="mrow">${img ? `<img src="${img}" alt="">` : '<img alt="" style="visibility:hidden">'}
      <div class="grow"><b>${esc(p.name)}</b><br><span class="note">เหลือ ${r} จาก ${p.quantity || 0} • รอยืนยัน ${p.pending || 0} • สิทธิ์: ${esc(groupLabel(p, settings))}</span></div>
      <input type="number" min="0" max="${r}" value="${plannedCount(p)}" data-mc="${esc(p.id)}" ${busy ? 'disabled' : ''} aria-label="จำนวนที่จะสุ่ม ${esc(p.name)}">
      <button class="darkbtn small" data-mrm="${esc(p.id)}" title="เอาออก">✕</button></div>`;
  }).join('') + `<div class="mtotal"><span>รวมที่จะสุ่มรอบนี้</span><span>${total} รางวัล</span></div>`;
  $('mRows').querySelectorAll('[data-mc]').forEach(inp => inp.onchange = () => {
    const p = prizes.find(x => x.id === inp.dataset.mc); if (!p) return;
    mCounts[p.id] = Math.max(0, Math.min(remaining(p), parseInt(inp.value, 10) || 0));
    renderMulti(); pushMultiReady();
  });
  $('mRows').querySelectorAll('[data-mrm]').forEach(b => b.onclick = () => toggleMulti(b.dataset.mrm, false));
  $('mHint').textContent = !total ? 'รางวัลที่เลือกครบจำนวนแล้ว หรือยังไม่ได้กำหนดจำนวน' : '';
  $('mDrawBtn').disabled = busy || remoteBusy || !total;
  $('mDrawBtn').textContent = busy ? 'กำลังหมุน...' : remoteBusy ? 'เครื่องอื่นกำลังหมุน...' : `เริ่มหมุน • ${total} รางวัล (${items.length} รายการ)`;

  // ผู้ได้รับ/รอยืนยัน ของรางวัลที่เลือก (แสดงชื่อรางวัลกำกับ) • โหมดผลรอบล่าสุด = เฉพาะรอบนี้
  const ws = rv ? winners.filter(w => w.roundId === rv.roundId) : winners;
  const pend = ws.filter(w => w.status === 'pending').sort((a, b) => String(a.prizeName).localeCompare(String(b.prizeName), 'th') || String(a.name).localeCompare(String(b.name), 'th'));
  const done = ws.filter(w => w.status === 'claimed');
  const tag = (w) => `<span class="gtag">${esc(w.prizeName)}</span>${w.seq != null ? ` <span class="seqtag">${esc(seqLabel(w))}</span>` : ''}`;
  $('pendPanel').classList.toggle('hidden', !pend.length);
  $('pendList').innerHTML = pend.map(w => `<div class="wrow"><div>${tag(w)} <b>${esc(w.name)}</b> <span class="note">${esc(w.code)}</span><br><span class="note">${esc(w.department || '')}</span></div>
    <div class="row"><button class="okbtn small" data-claim="${esc(w.id)}">รับสิทธิ์</button><button class="danger small" data-forfeit="${esc(w.id)}">สละสิทธิ์</button></div></div>`).join('');
  $('pendList').querySelectorAll('[data-claim]').forEach(b => b.onclick = () => decideBtn(b.dataset.claim, 'claimed', b));
  $('pendList').querySelectorAll('[data-forfeit]').forEach(b => b.onclick = () => {
    if (confirm('ยืนยันให้ผู้โชคดีคนนี้สละสิทธิ์? (จะไม่ได้ลุ้นรางวัลอื่นอีก)')) decideBtn(b.dataset.forfeit, 'forfeited', b);
  });
  $('doneTitle').textContent = 'ผู้ได้รับรางวัลแล้ว (รางวัลที่เลือก)';
  $('doneTPanel').classList.toggle('hidden', !done.length);
  $('doneList').innerHTML = done.map(w => `<div class="wrow"><div>${tag(w)} <b>${esc(w.name)}</b> <span class="note">${esc(w.code)} • ${esc(w.department || '')}</span></div><span class="status ok">รับสิทธิ์แล้ว</span></div>`).join('');
}
const itemInfo = (p, count) => ({ prizeId: p.id, prizeName: String(p.name || ''), sponsor: String(p.sponsor || ''), hasImage: !!p.hasImage, imageVer: p.imageVer || 0, count });
function pushMultiReady(delay = 400) {
  clearTimeout(mReadyTimer);
  mReadyTimer = setTimeout(() => {
    if (!multi.length || busy) return;
    const items = multiItems().map(p => itemInfo(p, plannedCount(p)));
    setDoc(stageRef(), {
      phase: 'ready', kind: 'multi', prizeId: '__multi', prizeName: `สุ่มรวม ${items.reduce((n, x) => n + x.count, 0)} รางวัล`,
      items, hasImage: false, imageVer: 0, groupNames: '', roundId: null, count: 0, winners: [], pool: [], prevNames: [], updatedAt: serverTimestamp(), by: me, client: CID
    }).catch(showErr);
  }, delay);
}

async function drawMulti() {
  if (busy) return;
  const items = multiItems().map(p => ({ p, n: plannedCount(p) })).filter(x => x.n > 0);
  if (!items.length) return toast('ยังไม่มีรางวัลที่ต้องสุ่ม');
  busy = true; clearTimeout(mReadyTimer); renderPrizes(); renderSel();
  const roundId = uid();
  let spinning = false;
  try {
    const allowedOf = (p) => (p.groups || []).length ? new Set(p.groups) : null;
    const poolAll = shuffle((await currentPool('prize')).slice());
    // จับคู่เบื้องต้นจากข้อมูลในเครื่อง: รางวัลที่จำกัดกลุ่มก่อน กันคนในกลุ่มนั้นถูกรางวัลอื่นใช้หมด
    const order = [...items].sort((a, b) => ((allowedOf(a.p) ? 0 : 1) - (allowedOf(b.p) ? 0 : 1)) || ((a.p.groups || []).length - (b.p.groups || []).length));
    const used = new Set(), plan = [];
    for (const it of order) {
      const allowed = allowedOf(it.p); let k = 0;
      for (const c of poolAll) {
        if (k >= it.n) break;
        if (used.has(c.code) || (allowed && !allowed.has(c.group || ''))) continue;
        used.add(c.code); plan.push({ it, code: c.code }); k++;
      }
    }
    if (!plan.length) throw new Error('ไม่มีผู้มีสิทธิ์ลุ้นรางวัลที่เลือก' + (settings.requireCheckin ? ' ที่เช็คอินแล้ว' : ''));
    const planned = (p) => plan.filter(x => x.it.p.id === p.id).length;
    const sample = poolAll.slice(0, 80).map(x => String(x.name || ''));
    const base = { kind: 'multi', prizeId: '__multi', hasImage: false, imageVer: 0, groupNames: '', roundId, pool: sample, prevNames: [], by: me, client: CID };
    const stageItems = items.map(x => itemInfo(x.p, planned(x.p))).filter(x => x.count > 0);
    await setDoc(stageRef(), { ...base, prizeName: `สุ่มรวม ${plan.length} รางวัล`, items: stageItems, phase: 'spinning', count: plan.length, winners: [], updatedAt: serverTimestamp() });
    spinning = true;

    const result = await runTransaction(db, async (tx) => {
      // อ่านทั้งหมดก่อนเขียน (กฎของ transaction)
      const pds = await Promise.all(items.map(x => tx.get(doc(db, P('prizes'), x.p.id))));
      const left = {}, pdata = {};
      items.forEach((x, i) => { if (pds[i].exists()) { pdata[x.p.id] = pds[i].data(); left[x.p.id] = Math.min(x.n, remaining(pds[i].data())); } else left[x.p.id] = 0; });
      const snaps = await Promise.all(plan.map(x => tx.get(doc(db, P('people'), x.code))));
      const ok = (d, p) => d && !d.win && (!settings.requireCheckin || d.checkedIn === true) && (!allowedOf(p) || allowedOf(p).has(d.group || ''));
      const taken = new Set(), out = [];
      plan.forEach((x, i) => {
        const s = snaps[i], p = x.it.p;
        if (left[p.id] <= 0 || !s.exists() || !ok(s.data(), p)) return;
        taken.add(s.id); left[p.id]--;
        out.push({ prizeId: p.id, code: s.id, name: String(s.data().name || ''), department: String(s.data().department || '') });
      });
      // เติมที่ว่าง (กรณีมีคนเพิ่งได้รางวัล/ยกเลิกเช็คอิน ระหว่างนี้) จากผู้มีสิทธิ์ที่เหลือ
      for (const it of order) {
        const p = it.p;
        for (const c of poolAll) {
          if (left[p.id] <= 0) break;
          if (used.has(c.code) || taken.has(c.code)) continue;
          if (allowedOf(p) && !allowedOf(p).has(c.group || '')) continue;
          used.add(c.code);
          const s = await tx.get(doc(db, P('people'), c.code));
          if (!s.exists() || !ok(s.data(), p)) continue;
          taken.add(s.id); left[p.id]--;
          out.push({ prizeId: p.id, code: s.id, name: String(s.data().name || ''), department: String(s.data().department || '') });
        }
      }
      if (!out.length) throw new Error('ไม่มีผู้มีสิทธิ์เหลืออยู่');
      const pos = Object.fromEntries(items.map((x, i) => [x.p.id, i]));
      out.sort((a, b) => pos[a.prizeId] - pos[b.prizeId]);
      for (const x of items) { const ws = out.filter(w => w.prizeId === x.p.id); if (ws.length && pdata[x.p.id]) await assignSeqs(tx, x.p.id, pdata[x.p.id], ws); }
      const per = {};
      out.forEach(w => {
        const pd = pdata[w.prizeId]; w.prizeName = String(pd.name || '');
        per[w.prizeId] = (per[w.prizeId] || 0) + 1;
        tx.update(doc(db, P('people'), w.code), { win: { prizeId: w.prizeId, prizeName: w.prizeName, status: 'pending', roundId, at: serverTimestamp(), ...seqOf(w) } });
        tx.set(doc(db, P('winners'), roundId + '_' + w.code), {
          code: w.code, name: w.name, department: w.department, prizeId: w.prizeId, prizeName: w.prizeName, ...seqOf(w),
          roundId, status: 'pending', drawnAt: serverTimestamp(), drawnBy: me, decidedAt: null, decidedBy: null
        });
      });
      Object.entries(per).forEach(([id, n]) => tx.update(doc(db, P('prizes'), id), { pending: (Number(pdata[id].pending) || 0) + n }));
      const revItems = items.filter(x => per[x.p.id]).map(x => itemInfo(x.p, per[x.p.id]));
      tx.set(stageRef(), { ...base, prizeName: `สุ่มรวม ${out.length} รางวัล`, items: revItems, phase: 'revealed', count: out.length,
        winners: out.map(w => ({ ...w, status: 'pending' })), updatedAt: serverTimestamp() });
      return { out, short: items.reduce((n, x) => n + x.n, 0) - out.length };
    });
    toast(`สุ่มได้ ${result.out.length} คน` + (result.short ? ` (ผู้มีสิทธิ์ไม่พอ ขาด ${result.short})` : '') + ' • รอผู้โชคดียืนยันรับสิทธิ์');
    // ล้างรายการที่ติ๊กไว้อัตโนมัติ แล้วแสดงผลรอบนี้ให้ยืนยันรับสิทธิ์
    roundView = { roundId, ids: items.map(x => x.p.id) }; multi = [];
    lastStageKey = ''; busy = false; watchMulti();
  } catch (e) {
    showErr(e);
    if (spinning) { busy = false; pushMultiReady(0); }
  } finally { busy = false; renderPrizes(); renderSel(); }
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

/* รายชื่อผู้มีสิทธิ์แบบฟังต่อเนื่อง แยกตามประเภท
 *   prize: ยังไม่ได้รางวัล [+ เช็คอินแล้ว]   game: [เช็คอินแล้ว] (กรองคนที่เคยถูกเลือกเล่นเกมในเครื่อง)
 * อ่านเต็มครั้งแรกครั้งเดียว ต่อจากนั้นคิดเฉพาะคนที่เปลี่ยน แทนการอ่านทั้งหมดทุกครั้งที่สุ่ม
 * ทุกคนที่ถูกเลือกยังถูกตรวจซ้ำกับเซิร์ฟเวอร์ใน transaction เสมอ */
const pools = {};   // kind -> { unsub, key, docs, fromServer }
function poolQuery(kind) {
  const conds = kind === 'game' ? [] : [where('win', '==', null)];
  if (settings.requireCheckin) conds.push(where('checkedIn', '==', true));
  return query(collection(db, P('people')), ...conds);
}
function watchPool(kind = 'prize') {
  const key = settings.requireCheckin ? 'checkedin' : 'all';
  const cur = pools[kind] || (pools[kind] = {});
  if (cur.unsub && cur.key === key) return;
  if (cur.unsub) cur.unsub();
  cur.key = key; cur.docs = null; cur.fromServer = false;
  cur.unsub = onSnapshot(poolQuery(kind), (s) => {
    cur.docs = s.docs.map(d => ({ code: d.id, ...d.data() }));
    cur.fromServer = !s.metadata.fromCache;
  }, () => { cur.unsub = null; cur.docs = null; });
}
function rewatchPools() { Object.keys(pools).forEach(k => { if (pools[k].unsub) watchPool(k); }); }
async function currentPool(kind = 'prize') {
  watchPool(kind);
  const cur = pools[kind];
  if (cur.docs && cur.fromServer) return cur.docs;          // ข้อมูลล่าสุดจากเซิร์ฟเวอร์ ไม่ต้องอ่านซ้ำ
  const snap = await getDocsFromServer(poolQuery(kind));     // ยังไม่พร้อม/เป็นข้อมูลจากแคช: อ่านจากเซิร์ฟเวอร์ครั้งนี้
  return snap.docs.map(d => ({ code: d.id, ...d.data() }));
}

/* ---------------- หน้ารายการเกม ---------------- */
function renderGameSel(p, r) {
  const picked = winners.filter(w => w.status === 'picked').sort((a, b) => String(a.name).localeCompare(String(b.name), 'th'));
  const absent = winners.filter(w => w.status === 'absent');
  $('selMeta').textContent = `เกม • ต้องการผู้เล่น ${p.quantity || 0} คน • เลือกแล้ว ${p.claimed || 0} • ยังขาด ${r} • ผู้มีสิทธิ์: ${groupLabel(p, settings)} (ไม่ซ้ำกับผู้ที่เคยถูกเลือกเล่นเกม)`;
  const cnt = $('drawCount'); cnt.max = Math.max(1, r);
  if (lastRem !== r) { cnt.value = Math.max(1, r); lastRem = r; }
  $('drawHint').textContent = r ? '' : 'เลือกผู้เล่นครบแล้ว';
  $('drawBtn').disabled = busy || remoteBusy || !r;
  $('drawBtn').textContent = busy ? 'กำลังสุ่ม...' : (p.claimed ? `สุ่มผู้เล่นเพิ่ม (ยังขาด ${r})` : 'สุ่มผู้เล่น');
  $('pendPanel').classList.add('hidden');
  $('doneTitle').textContent = 'ผู้เล่นที่ถูกเลือก';
  $('doneTPanel').classList.toggle('hidden', !picked.length && !absent.length);
  $('doneList').innerHTML = picked.map(w => `<div class="wrow"><div><b>${esc(w.name)}</b> <span class="note">${esc(w.code)} • ${esc(w.department || '')}</span></div>
      <button class="danger small" data-absent="${esc(w.id)}">ไม่อยู่ (สุ่มแทน)</button></div>`).join('')
    + absent.map(w => `<div class="wrow" style="opacity:.55"><div><s>${esc(w.name)}</s> <span class="note">${esc(w.code)}</span></div><span class="status bad">ไม่อยู่</span></div>`).join('');
  $('doneList').querySelectorAll('[data-absent]').forEach(b => b.onclick = () => {
    if (confirm('บันทึกว่าไม่อยู่ แล้วเปิดให้สุ่มผู้เล่นแทน 1 คน?')) markAbsent(b.dataset.absent, b);
  });
}
/** ผู้ถูกเลือกไม่อยู่: คืนที่ว่าง 1 ที่ให้สุ่มแทน (คนนี้ยังถูกตัดออกจากการสุ่มเกม) */
async function markAbsent(winnerId, btn) {
  btn.disabled = true;
  try {
    await runTransaction(db, async (tx) => {
      const wr = doc(db, P('winners'), winnerId), ws = await tx.get(wr);
      if (!ws.exists() || ws.data().status !== 'picked') return;
      const w = ws.data(), pr = doc(db, P('prizes'), w.prizeId);
      const ps = await tx.get(pr), st = await tx.get(stageRef());
      tx.update(wr, { status: 'absent', decidedAt: serverTimestamp(), decidedBy: me });
      if (ps.exists()) tx.update(pr, { claimed: Math.max(0, (Number(ps.data().claimed) || 0) - 1) });
      if (st.exists() && st.data().roundId === w.roundId) {
        tx.update(stageRef(), { winners: (st.data().winners || []).map(x => x.code === w.code ? { ...x, status: 'absent' } : x), updatedAt: serverTimestamp() });
      }
    });
  } catch (e) { showErr(e); btn.disabled = false; }
}
