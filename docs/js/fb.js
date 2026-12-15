import { initializeApp } from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js';
import { initializeFirestore, persistentLocalCache, persistentMultipleTabManager } from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js';
import { getAuth } from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js';
import { firebaseConfig } from './firebase-config.js';

export const configured = !!(firebaseConfig && firebaseConfig.apiKey && !/^PASTE/.test(firebaseConfig.apiKey)
  && firebaseConfig.appId && !/^PASTE/.test(firebaseConfig.appId));
export const app = configured ? initializeApp(firebaseConfig) : null;
// - ตรวจหาเครือข่ายที่บล็อก streaming อัตโนมัติ แล้วสลับเป็น long-polling (กันค้างบนเครือข่ายองค์กร)
// - เก็บแคชในเครื่อง (IndexedDB): เปิด/รีเฟรชหน้าใหม่ภายใน ~30 นาที คิดเฉพาะเอกสารที่เปลี่ยน ประหยัดโควตาการอ่าน
//   ถ้าเบราว์เซอร์ใช้แคชไม่ได้ (เช่น โหมดส่วนตัวบางรุ่น) จะทำงานแบบเดิมโดยอัตโนมัติ
function makeDb() {
  try {
    return initializeFirestore(app, {
      experimentalAutoDetectLongPolling: true,
      localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() })
    });
  } catch (e) {
    console.warn('Firestore cache disabled:', e);
    return initializeFirestore(app, { experimentalAutoDetectLongPolling: true });
  }
}
export const db = configured ? makeDb() : null;
export const auth = configured ? getAuth(app) : null;
export { firebaseConfig };

export function requireConfig() {
  if (configured) return true;
  document.body.insertAdjacentHTML('afterbegin',
    '<div class="cfgwarn">ยังไม่ได้ตั้งค่า Firebase: ใส่ค่า firebaseConfig ในไฟล์ docs/js/firebase-config.js (ดู README)</div>');
  return false;
}
