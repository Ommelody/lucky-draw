/* ฟังก์ชันที่ใช้ร่วมกันทุกหน้า (ไม่มีการเรียก Firebase ในไฟล์นี้) */
export const $ = (id) => document.getElementById(id);
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export const DEFAULT_SETTINGS = {
  eventName: 'GOLDEN NIGHT LUCKY DRAW',
  subtitle: 'ค่ำคืนแห่งโชคดี',
  notWonMessage: 'ใกล้แล้ว ปีหน้าลองใหม่นะ',
  pendingMessage: 'อยู่ระหว่างยืนยันสิทธิ์ กรุณาติดต่อจุดรับรางวัล',
  requireCheckin: true,
  checkinOpen: true,
  resultsOpen: false,
  groups: [],                // [{id, name}] กลุ่มผู้เข้าร่วม (เช่น แพทย์ นักศึกษา พนักงาน)
  claimMode: 'desk'          // 'desk' = ยืนยันที่จุดรับรางวัล, 'self' = ผู้โชคดีกดยืนยันเองจากมือถือ
};

let toastTimer = null;
export function toast(msg) {
  let t = $('toast');
  if (!t) { t = document.createElement('div'); t.id = 'toast'; t.className = 'toast hidden'; document.body.appendChild(t); }
  t.textContent = msg; t.classList.remove('hidden');
  clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.add('hidden'), 3800);
}
export function errMsg(e) {
  const c = (e && e.code) || '';
  if (c.includes('permission-denied')) return 'ไม่มีสิทธิ์ทำรายการนี้ (ตรวจสิทธิ์ผู้ใช้ หรือ Security Rules)';
  if (c.includes('unavailable')) return 'เชื่อมต่อฐานข้อมูลไม่ได้ กรุณาตรวจอินเทอร์เน็ต';
  if (['auth/invalid-credential', 'auth/wrong-password', 'auth/user-not-found', 'auth/invalid-email'].includes(c)) return 'อีเมลหรือรหัสผ่านไม่ถูกต้อง';
  if (c === 'auth/too-many-requests') return 'ลองผิดหลายครั้งเกินไป กรุณารอสักครู่';
  if (c === 'auth/email-already-in-use') return 'อีเมลนี้มีบัญชีอยู่แล้ว';
  if (c === 'auth/weak-password') return 'รหัสผ่านต้องยาวอย่างน้อย 6 ตัวอักษร';
  if (c === 'auth/operation-not-allowed') return 'ยังไม่ได้เปิด Email/Password ใน Firebase Authentication';
  return (e && e.message) || String(e);
}
export const showErr = (e) => { console.error(e); toast(errMsg(e)); };

export function toDate(v) { if (!v) return null; if (v.toDate) return v.toDate(); const d = new Date(v); return isNaN(d) ? null : d; }
export function fmtTime(v) { const d = toDate(v); return d ? d.toLocaleString('th-TH', { dateStyle: 'short', timeStyle: 'short' }) : ''; }

/** แสดงเบอร์โทรแบบปิดบัง เหลือ 4 ตัวท้าย (ใช้ในหน้าสาธารณะ) */
export function maskPhone(p) {
  const d = String(p || '').replace(/\D/g, '');
  if (!d) return '';
  return d.length <= 4 ? '****' : 'xxx-xxx-' + d.slice(-4);
}
/** รหัสพนักงานใช้เป็น document id: ห้ามมีช่องว่างหรือ / */
export function validCode(c) { return /^[^\s/]{1,64}$/.test(c) && c !== '.' && c !== '..' && !/^__.*__$/.test(c); }
/** ทำรหัสให้สะอาด: ตัดอักขระที่มองไม่เห็น (zero-width, BOM, NBSP, ช่องว่าง), แปลงเลขไทย/เลขเต็มความกว้างเป็นเลขอารบิก
 *  ใช้ทั้งตอนนำเข้าและตอนค้นหา จึงตรงกันเสมอไม่ว่าจะพิมพ์จากมือถือหรือคัดลอกจาก Excel */
export const normCode = (c) => String(c ?? '')
  .normalize('NFKC')
  .replace(/[\u0E50-\u0E59]/g, d => String(d.charCodeAt(0) - 0x0E50))
  .replace(/[\s\u00A0\u00AD\u180E\u200B-\u200F\u202A-\u202E\u2060-\u2064\u2066-\u2069\uFEFF]/g, '');

/** สุ่มแบบเข้ารหัส (crypto) ไม่ลำเอียง */
export function randInt(n) {
  const lim = Math.floor(0x100000000 / n) * n, a = new Uint32Array(1);
  do { crypto.getRandomValues(a); } while (a[0] >= lim);
  return a[0] % n;
}
export function shuffle(arr) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) { const j = randInt(i + 1); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}
export function uid() {
  if (crypto.randomUUID) return crypto.randomUUID().replace(/-/g, '');
  const a = new Uint32Array(4); crypto.getRandomValues(a); return Array.from(a, x => x.toString(16).padStart(8, '0')).join('');
}
/** ชื่อกลุ่มที่มีสิทธิ์ลุ้นรางวัล (ว่าง = ทุกกลุ่ม) */
export function groupLabel(prize, settings) {
  const ids = (prize && prize.groups) || [];
  if (!ids.length) return 'ทุกกลุ่ม';
  const map = Object.fromEntries(((settings && settings.groups) || []).map(g => [g.id, g.name]));
  return ids.map(id => map[id] || '(กลุ่มที่ถูกลบ)').join(', ');
}
export const sleep = (ms) => new Promise(r => setTimeout(r, ms));

/** CSV parser รองรับ "..." ที่มี comma/ขึ้นบรรทัดภายใน */
export function parseCsv(text, delim = ',') {
  const rows = []; let row = [], f = '', q = false;
  text = String(text).replace(/^﻿/, '');
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c === '"') { if (text[i + 1] === '"') { f += '"'; i++; } else q = false; } else f += c; }
    else if (c === '"') q = true;
    else if (c === delim) { row.push(f); f = ''; }
    else if (c === '\n' || c === '\r') { if (c === '\r' && text[i + 1] === '\n') i++; row.push(f); f = ''; if (row.some(x => x.trim() !== '')) rows.push(row); row = []; }
    else f += c;
  }
  row.push(f); if (row.some(x => x.trim() !== '')) rows.push(row);
  return rows;
}
export function toCsv(rows) {
  const cell = (v) => {
    v = String(v ?? '');
    if (/^[=+\-@\t\r]/.test(v) && !/^[+-]?\d[\d\s-]*$/.test(v)) v = "'" + v; // กันสูตรใน Excel
    return /[",\n\r]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v;
  };
  return '﻿' + rows.map(r => r.map(cell).join(',')).join('\r\n') + '\r\n';
}
export function download(name, text, type = 'text/csv;charset=utf-8') {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = document.createElement('a'); a.href = url; a.download = name; document.body.appendChild(a); a.click();
  setTimeout(() => { URL.revokeObjectURL(url); a.remove(); }, 500);
}

/** ย่อรูปในเบราว์เซอร์ให้เป็น JPEG ขนาดพอเก็บใน Firestore (< ~700 KB) */
export async function resizeImage(file, max = 1200) {
  if (!/^image\//.test(file.type)) throw new Error('ไฟล์ต้องเป็นรูปภาพ');
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error('อ่านรูปไม่ได้')); i.src = url; });
    let w = img.naturalWidth, h = img.naturalHeight;
    for (let size = max; size >= 400; size -= 200) {
      const s = Math.min(1, size / Math.max(w, h));
      const c = document.createElement('canvas'); c.width = Math.round(w * s); c.height = Math.round(h * s);
      const ctx = c.getContext('2d'); ctx.fillStyle = '#000'; ctx.fillRect(0, 0, c.width, c.height); ctx.drawImage(img, 0, 0, c.width, c.height);
      for (const q of [0.85, 0.75, 0.65, 0.55]) {
        const data = c.toDataURL('image/jpeg', q);
        if (data.length < 700000) return data;
      }
    }
    throw new Error('รูปใหญ่เกินไป กรุณาใช้รูปที่เล็กลง');
  } finally { URL.revokeObjectURL(url); }
}
export const isImageData = (s) => /^data:image\/(jpeg|png|webp|gif);base64,/.test(String(s || ''));

/** URL โฟลเดอร์ของเว็บ (ใช้สร้างลิงก์/QR) */
export function siteBase() { return location.origin + location.pathname.replace(/[^/]*$/, ''); }

export function confetti(canvas) {
  const ctx = canvas.getContext('2d');
  canvas.width = innerWidth; canvas.height = innerHeight;
  const colors = ['#f4dfa0', '#d9b45b', '#b8872d', '#fffaf0'];
  const ps = Array.from({ length: 180 }, () => ({ x: Math.random() * canvas.width, y: -20 - Math.random() * canvas.height * .5, vx: (Math.random() - .5) * 3, vy: 2 + Math.random() * 4, s: 5 + Math.random() * 7, r: Math.random() * 6, vr: (Math.random() - .5) * .3, col: colors[Math.floor(Math.random() * colors.length)] }));
  const end = Date.now() + 5500;
  (function frame() {
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ps.forEach(p => { p.x += p.vx; p.y += p.vy; p.r += p.vr; ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.r); ctx.fillStyle = p.col; ctx.fillRect(-p.s / 2, -p.s / 4, p.s, p.s / 2); ctx.restore(); });
    if (Date.now() < end) requestAnimationFrame(frame); else ctx.clearRect(0, 0, canvas.width, canvas.height);
  })();
}

/* ---------- เลขลำดับรางวัล (ตามไฟล์ Excel ที่ติดป้ายไว้กับของ) ---------- */
/** "1-30, 45" -> [1..30, 45] */
export function parseSeq(s) {
  const out = [];
  String(s ?? '').replace(/[–—~]/g, '-').split(/[,;/\s]+/).forEach(part => {
    const m = part.match(/^(\d+)(?:-(\d+))?$/);
    if (!m) return;
    const a = +m[1], b = m[2] ? +m[2] : a;
    if (b >= a && b - a < 2000) for (let i = a; i <= b; i++) out.push(i);
  });
  return [...new Set(out)];
}
/** [1..30, 45] -> "1-30, 45" */
export function seqText(nums) {
  const n = [...new Set((nums || []).map(Number).filter(Number.isFinite))].sort((a, b) => a - b);
  if (!n.length) return '';
  const out = []; let s = n[0], p = n[0];
  for (const x of n.slice(1)) { if (x === p + 1) { p = x; continue; } out.push(s === p ? `${s}` : `${s}-${p}`); s = p = x; }
  out.push(s === p ? `${s}` : `${s}-${p}`);
  return out.join(', ');
}
/** ป้ายลำดับของผู้โชคดี เช่น "รอบที่ 1 • ลำดับที่ 31" */
export const seqLabel = (w) => (w && w.seq != null && w.seq !== '') ? `${w.seqCat ? w.seqCat + ' • ' : ''}ลำดับที่ ${w.seq}` : '';
