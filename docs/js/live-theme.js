/* หน้าที่ใช้ Firebase SDK: ฟังการเปลี่ยนธีมแบบ real-time */
import { P } from './org.js';
import { db, configured } from './fb.js';
import { doc, getDoc, onSnapshot } from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js';
import { initTheme, applyTheme } from './theme.js';

export function liveTheme(page) {
  initTheme(page);
  if (!configured) return;
  onSnapshot(doc(db, P('settings'), 'event'), s => {
    applyTheme(s.data() || {}, page, async () => { const d = await getDoc(doc(db, P('assets'), 'backdrop')); return d.exists() ? d.data().data : ''; });
  }, () => {});
}
