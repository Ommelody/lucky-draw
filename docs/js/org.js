/* หลายหน่วยงาน: ข้อมูลแต่ละหน่วยงานแยกกัน
 *   main (หน่วยงานหลัก)  -> คอลเลกชันที่ราก (ข้อมูลเดิม)
 *   หน่วยงานอื่น          -> orgs/{id}/...
 * เลือกจาก ?org= ใน URL (ลิงก์/QR ทุกอันมีค่านี้) หรือค่าที่เลือกไว้ล่าสุดในเครื่อง */
export const MAIN = 'main';
export const validOrgId = (s) => /^[a-z0-9][a-z0-9-]{0,29}$/.test(String(s || ''));

/** ลิงก์ที่เปิดระบุหน่วยงานมาเองหรือไม่ (ถ้าไม่ หน้าสาธารณะจะให้เลือกก่อน) */
export const ORG_EXPLICIT = validOrgId(new URLSearchParams(location.search).get('org'));

function pick() {
  const u = new URLSearchParams(location.search).get('org');
  if (validOrgId(u)) { try { localStorage.setItem('ld_org', u); } catch (e) { /* ignore */ } return u; }
  try { const s = localStorage.getItem('ld_org'); if (validOrgId(s)) return s; } catch (e) { /* ignore */ }
  return MAIN;
}
export const ORG = pick();
export const BASE = ORG === MAIN ? '' : `orgs/${ORG}/`;
/** path ของคอลเลกชันในหน่วยงานปัจจุบัน */
export const P = (name) => BASE + name;

/** ใส่ ?org= ให้ลิงก์ เพื่อให้เปิดถูกหน่วยงานทุกเครื่อง */
export function withOrg(url, org = ORG) {
  const u = new URL(url, location.href);
  u.searchParams.set('org', org);
  return u.href;
}
/** เปลี่ยนหน่วยงานแล้วโหลดหน้าใหม่ */
export function switchOrg(id) {
  if (!validOrgId(id)) return;
  try { localStorage.setItem('ld_org', id); } catch (e) { /* ignore */ }
  location.href = withOrg(location.href, id);
}

// ให้ URL ที่แสดงอยู่มี ?org= เสมอ (คัดลอกลิงก์ไปเปิดเครื่องอื่นแล้วยังถูกหน่วยงาน)
try {
  const u = new URL(location.href);
  if (u.searchParams.get('org') !== ORG) { u.searchParams.set('org', ORG); history.replaceState(null, '', u.href); }
} catch (e) { /* ignore */ }

// ลิงก์ไปหน้าอื่นในระบบ (*.html) ให้พา ?org= ไปด้วย
function tagLinks() {
  document.querySelectorAll('a[href]').forEach(a => {
    const h = a.getAttribute('href');
    if (/^[a-z0-9-]+\.html(\?|#|$)/i.test(h)) a.setAttribute('href', withOrg(h));
  });
}
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', tagLinks); else tagLinks();
