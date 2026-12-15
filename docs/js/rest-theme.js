/* หน้าสาธารณะ (REST): ใช้ธีมจาก settings ที่ดึงมาแล้ว */
import { restGet } from './rest.js';
import { initTheme, applyTheme } from './theme.js';
export { initTheme };
export function restTheme(settings, page) {
  return applyTheme(settings || {}, page, async () => { const d = await restGet('assets/backdrop'); return d ? d.data : ''; });
}
