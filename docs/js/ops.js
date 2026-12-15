/* การทำงานร่วมของหน้าเจ้าหน้าที่ (หน้ากดสุ่ม / จุดรับรางวัล / Admin)
 * - decide(): รับสิทธิ์ / สละสิทธิ์ แบบ transaction (ปรับสถานะผู้โชคดี ตัวนับรางวัล และจอ Display พร้อมกัน)
 * - watchSelfClaims(): บันทึกคำยืนยันที่ผู้โชคดีกดเองจากมือถือ (คอลเลกชัน claims) เข้าระบบ */
import { P } from './org.js';
import { db } from './fb.js';
import { collection, deleteDoc, doc, onSnapshot, runTransaction, serverTimestamp } from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js';

export async function decide(winnerId, status, by, extra = {}) {
  const stageRef = doc(db, P('stage'), 'current');
  return runTransaction(db, async (tx) => {
    const wr = doc(db, P('winners'), winnerId);
    const ws = await tx.get(wr);
    if (!ws.exists()) throw new Error('ไม่พบรายการผู้โชคดี');
    const w = ws.data();
    if (w.status !== 'pending') return false;               // ตัดสินไปแล้ว
    const pr = doc(db, P('prizes'), w.prizeId), pe = doc(db, P('people'), w.code);
    const ps = await tx.get(pr), pes = await tx.get(pe), st = await tx.get(stageRef);
    tx.update(wr, { status, decidedAt: serverTimestamp(), decidedBy: by, ...extra });
    if (pes.exists() && pes.data().win && pes.data().win.roundId === w.roundId) tx.update(pe, { 'win.status': status });
    if (ps.exists()) {
      const d = ps.data();
      const upd = { pending: Math.max(0, (Number(d.pending) || 0) - 1) };
      if (status === 'claimed') upd.claimed = (Number(d.claimed) || 0) + 1;
      tx.update(pr, upd);
    }
    if (st.exists() && st.data().roundId === w.roundId) {
      tx.update(stageRef, { winners: (st.data().winners || []).map(x => x.code === w.code ? { ...x, status } : x), updatedAt: serverTimestamp() });
    }
    return true;
  });
}

/** เปิดหน้าเจ้าหน้าที่หน้าใดก็ได้ คำยืนยันจากมือถือจะถูกบันทึกอัตโนมัติ (ทำซ้ำได้อย่างปลอดภัย) */
export function watchSelfClaims(onDone) {
  const busy = new Set();
  return onSnapshot(collection(db, P('claims')), (snap) => {
    snap.docs.forEach(async (d) => {
      if (busy.has(d.id)) return;
      busy.add(d.id);
      try {
        const ok = await decide(d.id, 'claimed', 'self (มือถือผู้โชคดี)', { selfClaimedAt: d.data().at || null });
        if (ok && onDone) onDone(d.data());
      } catch (e) { /* ผู้โชคดีถูกยกเลิก/ไม่พบ: ลบคำยืนยันทิ้ง */ }
      try { await deleteDoc(d.ref); } catch (e) { /* อีกหน้าลบไปแล้ว */ }
      busy.delete(d.id);
    });
  }, () => {});
}
