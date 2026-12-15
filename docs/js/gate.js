/* หน้าที่ต้องเข้าสู่ระบบ: ตรวจบัญชี Firebase Auth และบทบาทในคอลเลกชัน roles/{email} */
import { auth, db, requireConfig } from './fb.js';
import { onAuthStateChanged, signInWithEmailAndPassword, signOut } from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js';
import { doc, getDoc } from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js';
import { $, esc, showErr } from './ui.js';

export function gate(roles, subtitle, onReady) {
  const box = $('gate'), app = $('app');
  if (!requireConfig()) return;
  let started = false;

  function renderLogin() {
    box.innerHTML = `<div class="wrap narrow">
      <div class="brand">GOLDEN NIGHT EDITION</div><h1 class="title">LUCKY DRAW</h1><p class="sub">${esc(subtitle)}</p>
      <form class="panel" id="gForm">
        <label for="gEmail">อีเมล</label><input id="gEmail" type="email" autocomplete="username" required>
        <label for="gPass">รหัสผ่าน</label><input id="gPass" type="password" autocomplete="current-password" required>
        <button class="gold" style="width:100%;margin-top:16px" id="gBtn">เข้าสู่ระบบ</button>
      </form></div>`;
    box.classList.remove('hidden'); app.classList.add('hidden');
    $('gForm').onsubmit = async (e) => {
      e.preventDefault(); const b = $('gBtn'); b.disabled = true;
      try { await signInWithEmailAndPassword(auth, $('gEmail').value.trim(), $('gPass').value); }
      catch (err) { showErr(err); } finally { b.disabled = false; }
    };
  }

  onAuthStateChanged(auth, async (user) => {
    if (!user) { renderLogin(); return; }
    let role = '';
    try {
      const s = await getDoc(doc(db, 'roles', String(user.email || '').toLowerCase()));
      role = s.exists() ? String(s.data().role || '') : '';
    } catch (e) { /* ไม่มีสิทธิ์อ่าน = ไม่มีบทบาท */ }
    if (!roles.includes(role)) {
      box.innerHTML = `<div class="wrap narrow"><div class="panel" style="text-align:center">
        <h2>ไม่มีสิทธิ์เข้าหน้านี้</h2><p class="muted">บัญชี ${esc(user.email)} ${role ? 'มีบทบาท ' + esc(role) : 'ยังไม่ได้รับบทบาท'}<br>ให้ผู้ดูแลเพิ่มสิทธิ์ที่หน้า Admin &gt; ผู้ใช้งาน</p>
        <button class="darkbtn" id="gOut">ออกจากระบบ</button></div></div>`;
      box.classList.remove('hidden'); app.classList.add('hidden');
      $('gOut').onclick = () => signOut(auth);
      return;
    }
    box.classList.add('hidden'); app.classList.remove('hidden');
    document.querySelectorAll('[data-logout]').forEach(b => { b.onclick = () => signOut(auth).then(() => location.reload()); });
    const who = $('whoami'); if (who) who.textContent = user.email + ' • ' + role;
    if (!started) { started = true; onReady({ user, role, email: String(user.email).toLowerCase() }); }
  });
}
