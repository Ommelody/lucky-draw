/* หน้าที่ต้องเข้าสู่ระบบ
 * - เลือกหน่วยงานได้ที่หน้าเข้าสู่ระบบ และสลับได้จากแถบด้านบน
 * - บทบาทอยู่ที่ roles/{email} ของหน่วยงานนั้น
 * - admin ของหน่วยงานหลัก (main) = ผู้ดูแลสูงสุด เข้าได้ทุกหน่วยงานในฐานะ admin */
import { auth, db, requireConfig } from './fb.js';
import { onAuthStateChanged, signInWithEmailAndPassword, signOut } from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js';
import { doc, getDoc } from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js';
import { ORG, MAIN, P, switchOrg } from './org.js';
import { $, esc, showErr } from './ui.js';

/** รายชื่อหน่วยงานจาก meta/orgs (ถ้ายังไม่ตั้ง = มีแค่หน่วยงานหลัก) */
export async function loadOrgs() {
  let list = [];
  try { const s = await getDoc(doc(db, 'meta', 'orgs')); list = (s.exists() && Array.isArray(s.data().list)) ? s.data().list : []; } catch (e) { /* ignore */ }
  if (!list.some(o => o.id === MAIN)) list.unshift({ id: MAIN, name: 'หน่วยงานหลัก' });
  return list;
}

async function readRole(path) {
  try { const s = await getDoc(doc(db, path)); return s.exists() ? String(s.data().role || '') : ''; } catch (e) { return ''; }
}

export function gate(roles, subtitle, onReady) {
  const box = $('gate'), app = $('app');
  if (!requireConfig()) return;
  let started = false, orgs = [{ id: MAIN, name: 'หน่วยงานหลัก' }];
  const orgName = (id) => (orgs.find(o => o.id === id) || {}).name || id;
  const orgsReady = loadOrgs().then(l => { orgs = l; });

  function orgPicker(id) {
    if (orgs.length < 2) return '';
    return `<label for="${id}">หน่วยงาน</label><select id="${id}">${orgs.map(o => `<option value="${esc(o.id)}" ${o.id === ORG ? 'selected' : ''}>${esc(o.name)}</option>`).join('')}</select>`;
  }

  async function renderLogin() {
    await orgsReady;
    box.innerHTML = `<div class="wrap narrow">
      <div class="brand">GOLDEN NIGHT EDITION</div><h1 class="title">LUCKY DRAW</h1><p class="sub">${esc(subtitle)}</p>
      <form class="panel" id="gForm">
        ${orgPicker('gOrg')}
        <label for="gEmail">อีเมล</label><input id="gEmail" type="email" autocomplete="username" required>
        <label for="gPass">รหัสผ่าน</label><input id="gPass" type="password" autocomplete="current-password" required>
        <button class="gold" style="width:100%;margin-top:16px" id="gBtn">เข้าสู่ระบบ</button>
      </form></div>`;
    box.classList.remove('hidden'); app.classList.add('hidden');
    $('gForm').onsubmit = async (e) => {
      e.preventDefault(); const b = $('gBtn'); b.disabled = true;
      const chosen = $('gOrg') ? $('gOrg').value : ORG;
      try {
        await signInWithEmailAndPassword(auth, $('gEmail').value.trim(), $('gPass').value);
        if (chosen !== ORG) switchOrg(chosen);       // โหลดหน้าใหม่ในหน่วยงานที่เลือก
      } catch (err) { showErr(err); b.disabled = false; }
    };
  }

  onAuthStateChanged(auth, async (user) => {
    if (!user) { renderLogin(); return; }
    await orgsReady;
    const email = String(user.email || '').toLowerCase();
    const rootRole = await readRole('roles/' + email);
    let role = ORG === MAIN ? rootRole : await readRole(P('roles') + '/' + email);
    if (ORG !== MAIN && !role && rootRole === 'admin') role = 'admin';   // ผู้ดูแลสูงสุด
    const isSuper = rootRole === 'admin';
    if (!roles.includes(role)) {
      box.innerHTML = `<div class="wrap narrow"><div class="panel" style="text-align:center">
        <h2>ไม่มีสิทธิ์เข้าหน้านี้</h2><p class="muted">บัญชี ${esc(user.email)} ${role ? 'มีบทบาท ' + esc(role) : 'ยังไม่ได้รับบทบาท'} ในหน่วยงาน <b>${esc(orgName(ORG))}</b><br>ให้ผู้ดูแลเพิ่มสิทธิ์ที่หน้า Admin &gt; ผู้ใช้งาน</p>
        <div style="max-width:320px;margin:10px auto">${orgPicker('gOrg2')}</div>
        <button class="darkbtn" id="gOut">ออกจากระบบ</button></div></div>`;
      box.classList.remove('hidden'); app.classList.add('hidden');
      $('gOut').onclick = () => signOut(auth);
      if ($('gOrg2')) $('gOrg2').onchange = (e) => switchOrg(e.target.value);
      return;
    }
    box.classList.add('hidden'); app.classList.remove('hidden');
    document.querySelectorAll('[data-logout]').forEach(b => { b.onclick = () => signOut(auth).then(() => location.reload()); });
    const who = $('whoami');
    if (who) {
      who.innerHTML = (orgs.length > 1
        ? `<select id="orgSwitch" title="สลับหน่วยงาน" style="width:auto;padding:6px 10px;margin-right:8px">${orgs.map(o => `<option value="${esc(o.id)}" ${o.id === ORG ? 'selected' : ''}>${esc(o.name)} (${esc(o.id)})</option>`).join('')}</select>`
        : `<b style="color:var(--gold2)">${esc(orgName(ORG))}</b> • `) + esc(user.email) + ' • ' + esc(role);
      const sw = $('orgSwitch'); if (sw) sw.onchange = () => switchOrg(sw.value);
    }
    if (!started) { started = true; onReady({ user, role, email, isSuper, org: ORG, orgName: orgName(ORG), orgs }); }
  });
}
