/* Firestore REST แบบเบา สำหรับหน้าสาธารณะ (เช็คอิน / ตรวจผล)
 * อ่าน/เขียนด้วยคำขอ HTTPS ครั้งเดียว ไม่ต้องโหลด Firebase SDK และไม่ต้องเปิดช่อง streaming
 * จึงตอบเร็วและไม่ติดค้างบนเครือข่ายที่บล็อก WebChannel  (ยังผ่าน Security Rules ตามปกติ) */
import { firebaseConfig } from './firebase-config.js';
import { BASE as ORG_BASE } from './org.js';

const BASE = `https://firestore.googleapis.com/v1/projects/${firebaseConfig.projectId}/databases/(default)/documents`;
const KEY = firebaseConfig.apiKey;
export const restConfigured = !!(KEY && !/^PASTE/.test(KEY));

function decode(v) {
  if (!v || typeof v !== 'object') return null;
  if ('stringValue' in v) return v.stringValue;
  if ('booleanValue' in v) return v.booleanValue;
  if ('integerValue' in v) return Number(v.integerValue);
  if ('doubleValue' in v) return v.doubleValue;
  if ('timestampValue' in v) return new Date(v.timestampValue);
  if ('nullValue' in v) return null;
  if ('mapValue' in v) return decodeFields(v.mapValue.fields || {});
  if ('arrayValue' in v) return (v.arrayValue.values || []).map(decode);
  return null;
}
function decodeFields(f) { const o = {}; for (const k in f) o[k] = decode(f[k]); return o; }

class RestError extends Error { constructor(msg, code) { super(msg); this.code = code; } }

async function req(url, opts = {}, timeoutMs = 12000) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), timeoutMs);
  try {
    const r = await fetch(url, { ...opts, signal: ctl.signal, cache: 'no-store' });
    if (r.status === 404) return null;
    const j = await r.json().catch(() => ({}));
    if (r.status === 403) throw new RestError('ไม่มีสิทธิ์ทำรายการนี้', 'permission-denied');
    if (!r.ok) throw new RestError((j.error && j.error.message) || ('HTTP ' + r.status), 'http-' + r.status);
    return j;
  } catch (e) {
    if (e.name === 'AbortError') throw new RestError('เชื่อมต่อฐานข้อมูลช้าเกินไป กรุณาลองใหม่', 'timeout');
    if (e instanceof RestError) throw e;
    throw new RestError('เชื่อมต่อฐานข้อมูลไม่ได้ กรุณาตรวจอินเทอร์เน็ต', 'unavailable');
  } finally { clearTimeout(t); }
}

/** อ่านเอกสารของหน่วยงานปัจจุบัน: คืน object หรือ null ถ้าไม่มี */
export async function restGet(path) { return restGetRoot(ORG_BASE + path); }
/** อ่านเอกสารจากราก (เช่น meta/orgs) */
export async function restGetRoot(path) {
  const segs = path.split('/').map(encodeURIComponent).join('/');
  const j = await req(`${BASE}/${segs}?key=${KEY}`);
  return j ? decodeFields(j.fields || {}) : null;
}

/** ผู้โชคดียืนยันรับสิทธิ์เอง: สร้าง claims/{roundId}_{code} */
export async function restSelfClaim(code, roundId) {
  const id = roundId + '_' + code;
  const name = `projects/${firebaseConfig.projectId}/databases/(default)/documents/${ORG_BASE}claims/${id}`;
  await req(`${BASE}:commit?key=${KEY}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      writes: [{
        update: { name, fields: { code: { stringValue: code }, roundId: { stringValue: roundId } } },
        updateTransforms: [{ fieldPath: 'at', setToServerValue: 'REQUEST_TIME' }],
        currentDocument: { exists: false }
      }]
    })
  });
}

/** เช็คอิน: checkedIn=true และ checkedInAt=เวลาเซิร์ฟเวอร์ (ตรงกับเงื่อนไขใน firestore.rules) */
export async function restCheckin(code) {
  const name = `projects/${firebaseConfig.projectId}/databases/(default)/documents/${ORG_BASE}people/${code}`;
  await req(`${BASE}:commit?key=${KEY}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      writes: [{
        update: { name, fields: { checkedIn: { booleanValue: true } } },
        updateMask: { fieldPaths: ['checkedIn'] },
        updateTransforms: [{ fieldPath: 'checkedInAt', setToServerValue: 'REQUEST_TIME' }],
        currentDocument: { exists: true }
      }]
    })
  });
}
