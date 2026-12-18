/* หน้าสาธารณะ (เช็คอิน / ตรวจผล): แสดงชื่อหน่วยงานที่กำลังค้นหา และให้เลือกได้
 * - ลิงก์ไม่ระบุ ?org= และมีหลายหน่วยงาน -> ให้เลือกหน่วยงานก่อน (กันค้นผิดหน่วยงานโดยไม่รู้ตัว)
 * - มีป้ายชื่อหน่วยงานพร้อมปุ่มเปลี่ยนเสมอ */
import { restGetRoot } from './rest.js';
import { ORG, MAIN, ORG_EXPLICIT, switchOrg } from './org.js';
import { $, esc } from './ui.js';

export let orgs = [{ id: MAIN, name: 'หน่วยงานหลัก' }];
export const orgName = (id = ORG) => (orgs.find(o => o.id === id) || {}).name || id;
// แสดงรหัสหน่วยงานกำกับเสมอ (กันสับสนเมื่อชื่อซ้ำกัน)
const label = (o) => `${o.name} (${o.id})`;

/** คืน true เมื่อพร้อมใช้งาน (เลือกหน่วยงานแล้ว) */
export async function setupOrg(formId) {
  try {
    const d = await restGetRoot('meta/orgs');
    const list = d && Array.isArray(d.list) ? d.list : [];
    orgs = list.some(o => o.id === MAIN) ? list : [{ id: MAIN, name: 'หน่วยงานหลัก' }, ...list];
  } catch (e) { /* ใช้ค่าเริ่มต้น */ }
  const multi = orgs.length > 1;
  const chip = $('orgChip');
  if (chip) {
    chip.innerHTML = multi
      ? `หน่วยงาน: <b>${esc(orgName())}</b> <code style="opacity:.75">${esc(ORG)}</code> <select id="orgSel" aria-label="เปลี่ยนหน่วยงาน" style="width:auto;padding:4px 8px;margin-left:6px">${orgs.map(o => `<option value="${esc(o.id)}" ${o.id === ORG ? 'selected' : ''}>${esc(label(o))}</option>`).join('')}</select>`
      : '';
    const sel = $('orgSel'); if (sel) sel.onchange = () => switchOrg(sel.value);
  }
  if (multi && !ORG_EXPLICIT) {
    // บังคับเลือกหน่วยงานก่อน
    const form = $(formId); if (form) form.classList.add('hidden');
    const box = document.createElement('div');
    box.className = 'panel';
    box.innerHTML = `<h3 style="margin-top:0">กรุณาเลือกหน่วยงานของท่าน</h3><div class="menu">${orgs.map(o => `<button class="${o.id === ORG ? 'gold' : 'darkbtn'}" data-org="${esc(o.id)}">${esc(o.name)}<br><span class="note">${esc(o.id)}</span></button>`).join('')}</div>`;
    form.parentNode.insertBefore(box, form);
    box.querySelectorAll('[data-org]').forEach(b => b.onclick = () => switchOrg(b.dataset.org));
    return false;
  }
  return true;
}
