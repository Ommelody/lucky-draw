/* ธีมสีและภาพพื้นหลัง: ค่าจาก settings/event.theme และ settings/event.backdrop
 * เก็บสำเนาไว้ในเบราว์เซอร์ เพื่อให้เปิดหน้าแล้วได้สีที่ถูกต้องทันที (ไม่กะพริบเป็นสีเดิม) */
export const PRESETS = {
  golden:  { name: 'Golden Night (ค่าเริ่มต้น)', clearBackdrop: true, colors: { accent: '#d9b45b', accentLight: '#f3dc9a', bg: '#090909', panel: '#17130d', text: '#fffaf0' } },
  thamc:   { name: 'THAMC Classic Siam (ลายไทยแดงทอง)', colors: { accent: '#e0b544', accentLight: '#ffe08a', bg: '#1a0506', panel: '#2b0b0d', text: '#fff7ea' },
             backdrop: { file: 'assets/backdrops/thamc.jpg', dim: 0.1 } },
  tudentny: { name: 'TU Dentistry Happy New Year 2027 (เวทีไฟ)', colors: { accent: '#f7c948', accentLight: '#ffe58a', bg: '#1b0a3d', panel: '#2a1159', text: '#fffaff' },
             backdrop: { file: 'assets/backdrops/tudent-ny2027.jpg', dim: 0, bodyClass: 'bd-banner' } },   // ภาพมีป้ายชื่องานด้านบน: จอ Display ซ่อนหัวข้อซ้ำและวางเนื้อหาบนเวที
  tudentzoo: { name: 'TU Dentistry Zoo Party (ม่วงสวนสัตว์)', colors: { accent: '#f5c542', accentLight: '#ffe27a', bg: '#12062a', panel: '#25104e', text: '#fff8ff' },
             backdrop: { file: 'assets/backdrops/tudent-zoo.jpg', dim: 0.1 } },
  royal:   { name: 'Royal Blue',  colors: { accent: '#5b8fd9', accentLight: '#b9d3fa', bg: '#070a12', panel: '#0f1726', text: '#f2f6ff' } },
  emerald: { name: 'Emerald',     colors: { accent: '#3fbf8a', accentLight: '#b5f0d6', bg: '#06100c', panel: '#0e1d17', text: '#effff7' } },
  ruby:    { name: 'Ruby Red',    colors: { accent: '#d9475b', accentLight: '#f7b6bf', bg: '#100607', panel: '#1f0d10', text: '#fff2f3' } },
  violet:  { name: 'Violet Night', colors: { accent: '#a77be0', accentLight: '#dcc8fa', bg: '#0a0712', panel: '#171024', text: '#f7f2ff' } },
  thammasat: { name: 'Red & Gold',  colors: { accent: '#e0b544', accentLight: '#ffe08a', bg: '#1a0506', panel: '#2b0b0d', text: '#fff7ea' } },
  silver:  { name: 'Silver',      colors: { accent: '#b8c0cc', accentLight: '#eef2f7', bg: '#0b0c0e', panel: '#17191d', text: '#f7f9fc' } }
};
export const DEFAULT_THEME = PRESETS.golden.colors;
const VARS = { accent: '--gold', accentLight: '--gold2', bg: '--bg', panel: '--panel', text: '--white' };
const isHex = (v) => /^#[0-9a-fA-F]{6}$/.test(String(v || ''));
const isImg = (s) => /^data:image\/(jpeg|png|webp);base64,/.test(String(s || ''));
import { ORG } from './org.js';
let shownVer = null;

// แยกค่าที่จำไว้ตามหน่วยงาน
function store(k, v) { k += ':' + ORG; try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* เต็ม/ปิดไว้ */ } }
function load(k) { k += ':' + ORG; try { return JSON.parse(localStorage.getItem(k) || 'null'); } catch (e) { return null; } }

export function setColors(theme) {
  const t = { ...DEFAULT_THEME, ...(theme || {}) }, s = document.documentElement.style;
  for (const k in VARS) s.setProperty(VARS[k], isHex(t[k]) ? t[k] : DEFAULT_THEME[k]);
}

function showBackdrop(data, dim, cls) {
  setBodyClass(cls);
  document.body.style.setProperty('--backdrop', `url("${data}")`);
  document.body.style.setProperty('--dim', String(Math.min(0.9, Math.max(0, Number(dim) || 0))));
  document.body.classList.add('has-backdrop');
}
function hideBackdrop() { document.body.classList.remove('has-backdrop'); setBodyClass(''); }
/** คลาสจัดวางเฉพาะภาพ (เช่น ภาพที่มีป้ายชื่องานในตัว) */
function setBodyClass(cls) {
  [...document.body.classList].filter(c => c.startsWith('bd-')).forEach(c => document.body.classList.remove(c));
  if (cls) document.body.classList.add(cls);
}
const presetClass = (bd) => (bd && bd.preset && PRESETS[bd.preset] && PRESETS[bd.preset].backdrop && PRESETS[bd.preset].backdrop.bodyClass) || '';

const STAFF_PAGES = ['admin', 'draw', 'desk'];
// ภาพของธีมสำเร็จรูปมีกรอบลายเต็มจอ: ใช้กับจอ Display และหน้าสาธารณะ ส่วนหน้าเจ้าหน้าที่ใช้แค่ชุดสี (อ่านง่ายกว่า)
const wants = (bd, page) => !!(bd && bd.on && (bd.ver || bd.preset) && (bd.scope !== 'display' || page === 'display')
  && !(bd.preset && STAFF_PAGES.includes(page)));
/** ภาพพื้นหลังที่มากับธีมสำเร็จรูป (ไฟล์ในเว็บไซต์) */
// ต้องเป็น URL เต็ม: url() ใน CSS variable จะถูกอ่านเทียบกับไฟล์ CSS (โฟลเดอร์ css/) ไม่ใช่หน้าเว็บ
const presetFile = (bd) => (bd && bd.preset && PRESETS[bd.preset] && PRESETS[bd.preset].backdrop) ? new URL(PRESETS[bd.preset].backdrop.file, document.baseURI).href : '';

/** ใช้ค่าที่จำไว้ทันทีตอนเปิดหน้า */
export function initTheme(page) {
  document.body.dataset.page = page;            // ให้ CSS จัดวางต่างกันตามหน้า (จอ Display / หน้าสาธารณะ)
  const c = load('ld_theme');
  if (!c) return;
  setColors(c.theme);
  const pf = presetFile(c.backdrop);
  if (pf && wants(c.backdrop, page)) { showBackdrop(pf, c.backdrop.dim, presetClass(c.backdrop)); shownVer = 'preset:' + c.backdrop.preset; return; }
  const img = load('ld_backdrop');
  if (wants(c.backdrop, page) && img && img.ver === c.backdrop.ver && isImg(img.data)) { showBackdrop(img.data, c.backdrop.dim); shownVer = img.ver; }
}

/** ใช้ค่าจาก settings ล่าสุด  fetchBackdrop = async () => dataURL */
export async function applyTheme(settings, page, fetchBackdrop) {
  document.body.dataset.page = page;
  const theme = settings.theme || {}, bd = settings.backdrop || {};
  setColors(theme);
  store('ld_theme', { theme, backdrop: bd });
  if (!wants(bd, page)) { hideBackdrop(); return; }
  const pf = presetFile(bd);
  if (pf) { showBackdrop(pf, bd.dim, presetClass(bd)); shownVer = 'preset:' + bd.preset; return; }
  if (shownVer === bd.ver) { showBackdrop(document.body.style.getPropertyValue('--backdrop').slice(5, -2), bd.dim); return; }
  let data = '';
  const c = load('ld_backdrop');
  if (c && c.ver === bd.ver && isImg(c.data)) data = c.data;
  else {
    try { data = await fetchBackdrop(); } catch (e) { data = ''; }
    if (isImg(data)) store('ld_backdrop', { ver: bd.ver, data });
  }
  if (isImg(data)) { showBackdrop(data, bd.dim); shownVer = bd.ver; } else hideBackdrop();
}
