import { initializeApp } from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js';
import { initializeFirestore } from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js';
import { getAuth } from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js';
import { firebaseConfig } from './firebase-config.js';

export const configured = !!(firebaseConfig && firebaseConfig.apiKey && !/^PASTE/.test(firebaseConfig.apiKey)
  && firebaseConfig.appId && !/^PASTE/.test(firebaseConfig.appId));
export const app = configured ? initializeApp(firebaseConfig) : null;
// ตรวจหาเครือข่ายที่บล็อก streaming อัตโนมัติ แล้วสลับเป็น long-polling (กันค้างบนเครือข่ายองค์กร)
// หมายเหตุ: เลิกใช้แคชถาวร (persistentLocalCache/IndexedDB) เพราะใน Chrome รุ่นใหม่ทำให้ทุกคำสั่งค้างไม่ตอบ
// (ทดสอบแล้ว: แบบแคชถาวรค้างเกิน 10 วินาที, แบบปกติตอบใน ~0.1 วินาที)
function makeDb() {
  return initializeFirestore(app, { experimentalAutoDetectLongPolling: true });
}
// ล้างแคชถาวรเก่าที่ค้างอยู่ในเครื่อง (ไม่จำเป็นต่อการทำงาน แค่คืนพื้นที่)
try {
  if (indexedDB.databases) indexedDB.databases().then(list => list
    .filter(d => d.name && d.name.startsWith('firestore/'))
    .forEach(d => indexedDB.deleteDatabase(d.name))).catch(() => {});
} catch (e) { /* ignore */ }
export const db = configured ? makeDb() : null;
export const auth = configured ? getAuth(app) : null;
export { firebaseConfig };

export function requireConfig() {
  if (configured) return true;
  document.body.insertAdjacentHTML('afterbegin',
    '<div class="cfgwarn">ยังไม่ได้ตั้งค่า Firebase: ใส่ค่า firebaseConfig ในไฟล์ docs/js/firebase-config.js (ดู README)</div>');
  return false;
}
