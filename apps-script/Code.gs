/**
 * LUCKY DRAW - GOLDEN NIGHT EDITION (v3: API + GitHub Pages)
 * Google Sheets = ฐานข้อมูล, Apps Script = JSON API, หน้าเว็บอยู่บน GitHub Pages
 *
 * วิธีเริ่มต้น: ดู README.md
 * - สร้าง Google Spreadsheet > Extensions > Apps Script > วางไฟล์นี้ใน Code.gs
 * - Run setupSheets() หนึ่งครั้ง (ระบบจะสุ่ม PIN ให้และแสดงใน Execution log)
 * - Deploy > New deployment > Web app (Execute as: Me, Who has access: Anyone)
 * - นำ URL ที่ลงท้าย /exec ไปใส่ในหน้าเว็บ (หน้าแรกของไซต์)
 */

const APP = {
  TITLE: 'LUCKY DRAW - GOLDEN NIGHT EDITION',
  SESSION_SEC: 21600,
  CACHE_SEC: 20, // แคชถูกล้างทันทีเมื่อมีการเขียนผ่าน API; TTL นี้มีผลเฉพาะกรณีแก้ชีตด้วยมือ
  SHEETS: {
    CONFIG: 'Config',
    PARTICIPANTS: 'Participants',
    PRIZES: 'Prizes',
    WINNERS: 'Winners',
    LOGS: 'Logs'
  },
  HEADERS: {
    Config: ['key', 'value'],
    Participants: ['participant_code', 'full_name', 'department', 'checked_in', 'is_active', 'created_at'],
    Prizes: ['prize_id', 'prize_name', 'quantity', 'drawn_count', 'sort_order', 'status', 'image_url'],
    Winners: ['winner_id', 'participant_code', 'full_name', 'department', 'prize_id', 'prize_name', 'drawn_at', 'drawn_by', 'status'],
    Logs: ['log_id', 'action', 'detail', 'actor', 'created_at']
  }
};

/* ============================ WEB APP ============================ */

/**
 * JSON API สำหรับหน้าเว็บบน GitHub Pages
 * - ทุกคำสั่งเรียกด้วย POST (Content-Type: text/plain เพื่อเลี่ยง CORS preflight)
 *   body = {"action": "...", "token": "...", ...}
 * - ตอบกลับ {"ok":true,"data":...} หรือ {"ok":false,"error":"..."}
 * - GET ใช้ตรวจสอบว่า API ทำงาน (health check)
 */
function doGet() {
  return json_({ ok: true, data: { service: 'lucky-draw-api', version: 3, title: APP.TITLE } });
}

function doPost(e) {
  let res;
  try {
    const req = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    res = { ok: true, data: route_(req) };
  } catch (err) {
    res = { ok: false, error: String((err && err.message) || err) };
  }
  return json_(res);
}

function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

function route_(req) {
  const a = String(req.action || '');
  const t = req.token;
  switch (a) {
    case 'login': return login(req.pin, req.role);
    case 'logout': return logout(t);
    case 'display': return getDisplayState(String(req.lastSeen || ''));
    case 'controllerData': return getControllerData(t);
    case 'adminData': return getAdminData(t);
    case 'setStatus': return setEventStatus(t, req.status);
    case 'importParticipants': return importParticipants(t, req.data);
    case 'addPrize': return addPrize(t, req.prize);
    case 'deletePrize': return deletePrize(t, req.prizeId);
    case 'checkIn': return checkInParticipant(t, req.code, req.value);
    case 'stage': return setStage(t, req.prizeId);
    case 'draw': return drawWithStage_(t, req.prizeId, req.requestId);
    case 'cancelWinner': return cancelWinner(t, req.winnerId, req.reason);
    default: throw new Error('ไม่รู้จักคำสั่ง: ' + a);
  }
}

/* ============================ SETUP ============================ */

/** Run once from Apps Script editor. */
function setupSheets() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  if (!ss) throw new Error('กรุณาเปิด Apps Script จาก Google Spreadsheet (Extensions > Apps Script)');
  const props = PropertiesService.getScriptProperties();
  props.setProperty('SPREADSHEET_ID', ss.getId());

  Object.keys(APP.HEADERS).forEach(function (name) {
    let sh = ss.getSheetByName(name);
    if (!sh) sh = ss.insertSheet(name);
    const headers = APP.HEADERS[name];
    if (sh.getLastRow() === 0) {
      sh.getRange(1, 1, 1, headers.length).setValues([headers]);
      sh.setFrozenRows(1);
      sh.getRange(1, 1, 1, headers.length).setFontWeight('bold').setBackground('#241b0d').setFontColor('#e7c875');
    }
  });
  // เก็บรหัสผู้เข้าร่วมเป็นข้อความ เพื่อไม่ให้เลข 0 นำหน้าหาย
  ss.getSheetByName(APP.SHEETS.PARTICIPANTS).getRange('A:A').setNumberFormat('@');

  const cfg = ss.getSheetByName(APP.SHEETS.CONFIG);
  const existing = cfg.getLastRow() > 1
    ? cfg.getRange(2, 1, cfg.getLastRow() - 1, 1).getValues().map(function (r) { return r[0]; })
    : [];
  const defaults = [
    ['event_name', 'GOLDEN NIGHT LUCKY DRAW'],
    ['event_status', 'ready'],
    ['draw_rule', 'one_win_per_event'],
    ['require_checkin', 'true']
  ].filter(function (r) { return existing.indexOf(r[0]) < 0; });
  if (defaults.length) cfg.getRange(cfg.getLastRow() + 1, 1, defaults.length, 2).setValues(defaults);

  // สุ่ม PIN ใหม่ถ้ายังไม่เคยตั้ง (ไม่ใช้ PIN เริ่มต้นที่เดาได้)
  const made = [];
  if (!props.getProperty('ADMIN_PIN')) { const p = randomPin_(); props.setProperty('ADMIN_PIN', p); made.push('ADMIN_PIN = ' + p); }
  if (!props.getProperty('CONTROLLER_PIN')) { const p = randomPin_(); props.setProperty('CONTROLLER_PIN', p); made.push('CONTROLLER_PIN = ' + p); }

  log_('SETUP', 'สร้างโครงสร้าง Google Sheets สำเร็จ', 'SYSTEM');
  const msg = 'Setup สำเร็จ: สร้างชีต Config, Participants, Prizes, Winners และ Logs แล้ว' +
    (made.length ? '\nPIN ที่สร้างให้ (เปลี่ยนได้ที่ Project Settings > Script Properties):\n' + made.join('\n') : '\nใช้ PIN เดิมที่ตั้งไว้ใน Script Properties');
  Logger.log(msg);
  return msg;
}

function randomPin_() {
  let s = '';
  for (let i = 0; i < 6; i++) s += Math.floor(Math.random() * 10);
  return s;
}

/* ============================ HELPERS ============================ */

let SS_MEMO_ = null;
const SHEET_MEMO_ = {};

function getSS_() {
  if (SS_MEMO_) return SS_MEMO_;
  const id = PropertiesService.getScriptProperties().getProperty('SPREADSHEET_ID');
  if (id) { SS_MEMO_ = SpreadsheetApp.openById(id); return SS_MEMO_; }
  const active = SpreadsheetApp.getActiveSpreadsheet();
  if (!active) throw new Error('ไม่พบ Spreadsheet กรุณารัน setupSheets()');
  SS_MEMO_ = active;
  return active;
}

function sheet_(name) {
  if (SHEET_MEMO_[name]) return SHEET_MEMO_[name];
  const sh = getSS_().getSheetByName(name);
  if (!sh) throw new Error('ไม่พบชีต ' + name + ' กรุณารัน setupSheets()');
  SHEET_MEMO_[name] = sh;
  return sh;
}

function rows_(name) {
  const sh = sheet_(name);
  const values = sh.getDataRange().getValues();
  if (values.length < 2) return [];
  const headers = values[0].map(String);
  return values.slice(1)
    .filter(function (r) { return r.some(function (v) { return v !== ''; }); })
    .map(function (r) {
      const o = {};
      headers.forEach(function (h, i) { o[h] = r[i]; });
      return o;
    });
}

function config_() {
  const o = {};
  rows_(APP.SHEETS.CONFIG).forEach(function (r) { o[String(r.key)] = String(r.value); });
  return o;
}

function log_(action, detail, actor) {
  sheet_(APP.SHEETS.LOGS).appendRow([Utilities.getUuid(), action, detail, actor || 'SYSTEM', new Date()]);
}

function truth_(v) {
  return v === true || String(v).toLowerCase() === 'true' || String(v) === '1' || String(v).toLowerCase() === 'yes';
}

/** google.script.run ส่งค่า Date กลับไปที่หน้าเว็บไม่ได้ จึงแปลงเป็น ISO string เสมอ */
function iso_(v) {
  if (v instanceof Date) return v.toISOString();
  return v ? String(v) : '';
}

function invalidate_() {
  CacheService.getScriptCache().removeAll(['display_state', 'ctrl_state']);
}

function shuffle_(arr) {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    const t = arr[i]; arr[i] = arr[j]; arr[j] = t;
  }
  return arr;
}

/* ============================ AUTH ============================ */

function verifyPin_(pin, role) {
  const props = PropertiesService.getScriptProperties();
  const key = role === 'admin' ? 'ADMIN_PIN' : 'CONTROLLER_PIN';
  const expected = props.getProperty(key);
  if (!expected || String(pin || '') !== expected) throw new Error('PIN ไม่ถูกต้อง');
  return true;
}

function login(pin, role) {
  if (['admin', 'controller'].indexOf(role) < 0) throw new Error('ประเภทผู้ใช้ไม่ถูกต้อง');
  const cache = CacheService.getScriptCache();
  const failKey = 'fail_' + role;
  const fails = Number(cache.get(failKey) || 0);
  if (fails >= 5) throw new Error('ใส่ PIN ผิดหลายครั้งเกินไป กรุณารอ 5 นาทีแล้วลองใหม่');
  try {
    verifyPin_(pin, role);
  } catch (e) {
    cache.put(failKey, String(fails + 1), 300);
    throw e;
  }
  cache.remove(failKey);
  const token = Utilities.getUuid();
  cache.put('auth_' + token, role, APP.SESSION_SEC);
  return { token: token, role: role, expiresIn: APP.SESSION_SEC };
}

function logout(token) {
  CacheService.getScriptCache().remove('auth_' + String(token || ''));
  return true;
}

function requireRole_(token, roles) {
  const role = CacheService.getScriptCache().get('auth_' + String(token || ''));
  if (!role || roles.indexOf(role) < 0) throw new Error('เซสชันหมดอายุหรือไม่มีสิทธิ์ กรุณาเข้าสู่ระบบใหม่');
  return role;
}

/* ============================ STATE ============================ */

function winnerView_(w) {
  return {
    winner_id: String(w.winner_id),
    participant_code: String(w.participant_code),
    full_name: String(w.full_name),
    department: String(w.department || ''),
    prize_id: String(w.prize_id || ''),
    prize_name: String(w.prize_name),
    drawn_at: iso_(w.drawn_at),
    status: String(w.status || 'active')
  };
}

function loadState_(winnerLimit) {
  const cfg = config_();
  const participants = rows_(APP.SHEETS.PARTICIPANTS);
  const prizes = rows_(APP.SHEETS.PRIZES).sort(function (a, b) { return Number(a.sort_order) - Number(b.sort_order); });
  const winners = rows_(APP.SHEETS.WINNERS)
    .filter(function (w) { return String(w.status) !== 'cancelled'; })
    .sort(function (a, b) { return new Date(b.drawn_at) - new Date(a.drawn_at); });

  const requireCheckin = (cfg.require_checkin || 'true') !== 'false';
  const active = participants.filter(function (p) { return truth_(p.is_active); });
  const checked = active.filter(function (p) { return truth_(p.checked_in); });
  const winnerCodes = {};
  winners.forEach(function (w) { winnerCodes[String(w.participant_code)] = true; });
  const pool = (requireCheckin ? checked : active).filter(function (p) { return !winnerCodes[String(p.participant_code)]; });

  const prizeView = prizes.map(function (p) {
    const qty = Number(p.quantity) || 0, drawn = Number(p.drawn_count) || 0;
    return {
      prize_id: String(p.prize_id),
      prize_name: String(p.prize_name),
      quantity: qty,
      drawn_count: drawn,
      remaining: Math.max(0, qty - drawn),
      sort_order: Number(p.sort_order) || 0,
      status: String(p.status || 'pending'),
      image_url: String(p.image_url || '')
    };
  });

  const limited = winners.slice(0, winnerLimit || 30).map(winnerView_);
  return {
    eventName: cfg.event_name || APP.TITLE,
    eventStatus: cfg.event_status || 'ready',
    requireCheckin: requireCheckin,
    participantTotal: active.length,
    checkedInTotal: checked.length,
    eligibleTotal: pool.length,
    winnerTotal: winners.length,
    prizeTotal: prizeView.reduce(function (s, p) { return s + p.quantity; }, 0),
    prizes: prizeView,
    winners: limited,
    latestWinner: limited.length ? limited[0] : null,
    serverTime: new Date().toISOString(),
    _poolNames: pool.map(function (p) { return String(p.full_name); }),
    _participants: participants
  };
}

function publicState_(winnerLimit) {
  const s = loadState_(winnerLimit);
  delete s._poolNames;
  delete s._participants;
  return s;
}

function getControllerData(token) {
  requireRole_(token, ['controller', 'admin']);
  const cache = CacheService.getScriptCache();
  const hit = cache.get('ctrl_state');
  if (hit) return JSON.parse(hit);
  const s = publicState_(30);
  try { cache.put('ctrl_state', JSON.stringify(s), APP.CACHE_SEC); } catch (e) { /* ใหญ่เกินแคช: ข้าม */ }
  return s;
}

function getAdminData(token) {
  requireRole_(token, ['admin']);
  const s = loadState_(200);
  s.participants = s._participants.map(function (p) {
    return {
      participant_code: String(p.participant_code),
      full_name: String(p.full_name),
      department: String(p.department || ''),
      checked_in: truth_(p.checked_in),
      is_active: truth_(p.is_active)
    };
  });
  delete s._poolNames;
  delete s._participants;
  return s;
}

/** หน้าจอโปรเจกเตอร์: ไม่ต้อง login; ข้อมูลแคชไว้ (ล้างเมื่อมีการเขียน) ส่วน stage อ่านสด */
function getDisplayState(lastSeenWinnerId) {
  const cache = CacheService.getScriptCache();
  let base;
  const hit = cache.get('display_state');
  if (hit) {
    base = JSON.parse(hit);
  } else {
    const s = loadState_(5);
    base = {
      eventName: s.eventName,
      eventStatus: s.eventStatus,
      checkedInTotal: s.checkedInTotal,
      eligibleTotal: s.eligibleTotal,
      winnerTotal: s.winnerTotal,
      prizes: s.prizes,
      latestWinner: s.latestWinner,
      pool: shuffle_(s._poolNames.slice()).slice(0, 60),
      serverTime: s.serverTime
    };
    cache.put('display_state', JSON.stringify(base), APP.CACHE_SEC);
  }
  base.stage = getStage_(); // อ่านสดทุกครั้ง (ไม่ผ่านแคชข้อมูล) เพื่อให้จอตอบสนองทันทีที่พิธีกรเลือก/กดสุ่ม
  base.hasNewWinner = !!(base.latestWinner && base.latestWinner.winner_id !== lastSeenWinnerId);
  return base;
}

/* ============================ STAGE (สิ่งที่จอ Display ควรแสดงตอนนี้) ============================ */

function getStage_() {
  const v = CacheService.getScriptCache().get('stage');
  return v ? JSON.parse(v) : null;
}

function putStage_(obj) {
  const old = getStage_();
  obj.seq = (old ? old.seq : 0) + 1;
  obj.at = Date.now();
  CacheService.getScriptCache().put('stage', JSON.stringify(obj), 21600);
  return obj;
}

function prizeInfo_(prizeId) {
  const p = rows_(APP.SHEETS.PRIZES).filter(function (r) { return String(r.prize_id) === String(prizeId); })[0];
  if (!p) throw new Error('ไม่พบรางวัลที่เลือก');
  return { prize_id: String(p.prize_id), prize_name: String(p.prize_name), image_url: String(p.image_url || '') };
}

/** พิธีกรเลือกรางวัล: ให้จอ Display เปลี่ยนเป็น "รางวัลถัดไป" และเคลียร์ผู้โชคดีคนก่อน */
function setStage(token, prizeId) {
  requireRole_(token, ['controller', 'admin']);
  const info = prizeInfo_(prizeId);
  return putStage_({ phase: 'ready', prize_id: info.prize_id, prize_name: info.prize_name, image_url: info.image_url });
}

/** สุ่มพร้อมอัปเดต stage: จอเริ่มวนชื่อทันทีที่กด ไม่ต้องรอผลถูกบันทึกลงชีต */
function drawWithStage_(token, prizeId, requestId) {
  requireRole_(token, ['controller', 'admin']);
  const prev = getStage_();
  const info = (prev && prev.prize_id === String(prizeId))
    ? { prize_id: prev.prize_id, prize_name: prev.prize_name, image_url: prev.image_url || '' }
    : prizeInfo_(prizeId);
  putStage_({ phase: 'drawing', prize_id: info.prize_id, prize_name: info.prize_name, image_url: info.image_url });
  let w;
  try {
    w = drawWinner(token, prizeId, requestId);
  } catch (e) {
    putStage_({ phase: 'ready', prize_id: info.prize_id, prize_name: info.prize_name, image_url: info.image_url });
    throw e;
  }
  putStage_({ phase: 'revealed', prize_id: info.prize_id, prize_name: info.prize_name, image_url: info.image_url, winner_id: w.winner_id });
  return w;
}

/* ============================ ADMIN ACTIONS ============================ */

function setEventStatus(token, status) {
  requireRole_(token, ['admin']);
  if (['ready', 'live', 'closed'].indexOf(status) < 0) throw new Error('สถานะไม่ถูกต้อง');
  setConfig_('event_status', status);
  log_('EVENT_STATUS', status, 'ADMIN');
  invalidate_();
  return publicState_(30);
}

function setConfig_(key, value) {
  const sh = sheet_(APP.SHEETS.CONFIG);
  const data = sh.getDataRange().getValues();
  for (let i = 1; i < data.length; i++) {
    if (String(data[i][0]) === key) { sh.getRange(i + 1, 2).setValue(value); return; }
  }
  sh.appendRow([key, value]);
}

function importParticipants(token, data) {
  requireRole_(token, ['admin']);
  if (!Array.isArray(data) || !data.length) throw new Error('ไม่มีข้อมูลสำหรับนำเข้า');
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    const sh = sheet_(APP.SHEETS.PARTICIPANTS);
    const existing = {};
    rows_(APP.SHEETS.PARTICIPANTS).forEach(function (p) { existing[String(p.participant_code)] = true; });
    const toAdd = [];
    let skipped = 0;
    data.forEach(function (r) {
      const code = String(r.participant_code || r.code || '').trim();
      const name = String(r.full_name || r.name || '').trim();
      if (!code || !name || existing[code]) { skipped++; return; }
      existing[code] = true;
      toAdd.push([code, name, String(r.department || ''), false, true, new Date()]);
    });
    if (toAdd.length) {
      const start = sh.getLastRow() + 1;
      sh.getRange(start, 1, toAdd.length, 1).setNumberFormat('@');
      sh.getRange(start, 1, toAdd.length, 6).setValues(toAdd);
    }
    log_('IMPORT_PARTICIPANTS', 'เพิ่ม ' + toAdd.length + ' รายชื่อ; ข้าม ' + skipped, 'ADMIN');
    invalidate_();
    return { imported: toAdd.length, skipped: skipped };
  } finally {
    lock.releaseLock();
  }
}

function addPrize(token, prize) {
  requireRole_(token, ['admin']);
  const name = String(prize && prize.prize_name || '').trim();
  const qty = Number(prize && prize.quantity);
  if (!name || !Number.isInteger(qty) || qty < 1) throw new Error('กรุณาระบุชื่อรางวัลและจำนวนให้ถูกต้อง');
  const sh = sheet_(APP.SHEETS.PRIZES);
  const sorts = rows_(APP.SHEETS.PRIZES).map(function (p) { return Number(p.sort_order) || 0; });
  const sort = Math.max.apply(null, [0].concat(sorts)) + 1;
  sh.appendRow([Utilities.getUuid(), name, qty, 0, sort, 'pending', String(prize.image_url || '')]);
  log_('ADD_PRIZE', name + ' x ' + qty, 'ADMIN');
  invalidate_();
  return publicState_(30);
}

function deletePrize(token, prizeId) {
  requireRole_(token, ['admin']);
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    const sh = sheet_(APP.SHEETS.PRIZES);
    const data = sh.getDataRange().getValues();
    for (let i = 1; i < data.length; i++) {
      if (String(data[i][0]) === String(prizeId)) {
        if ((Number(data[i][3]) || 0) > 0) throw new Error('รางวัลนี้มีผู้ได้รับแล้ว ลบไม่ได้ (ยกเลิกผลรางวัลก่อน)');
        sh.deleteRow(i + 1);
        log_('DELETE_PRIZE', String(data[i][1]), 'ADMIN');
        invalidate_();
        return publicState_(30);
      }
    }
    throw new Error('ไม่พบรางวัล');
  } finally {
    lock.releaseLock();
  }
}

/** value: true/false กำหนดสถานะ, ไม่ส่งมา = true */
function checkInParticipant(token, participantCode, value) {
  requireRole_(token, ['admin']);
  const code = String(participantCode || '').trim();
  if (!code) throw new Error('กรุณาระบุรหัสผู้เข้าร่วม');
  const flag = value === undefined || value === null ? true : !!value;
  const sh = sheet_(APP.SHEETS.PARTICIPANTS);
  const data = sh.getDataRange().getValues();
  for (let i = 1; i < data.length; i++) {
    if (String(data[i][0]) === code) {
      sh.getRange(i + 1, 4).setValue(flag);
      log_(flag ? 'CHECK_IN' : 'UNDO_CHECK_IN', code, 'ADMIN');
      invalidate_();
      return { success: true, participant_code: code, full_name: String(data[i][1]), checked_in: flag };
    }
  }
  throw new Error('ไม่พบรหัสผู้เข้าร่วม');
}

/* ============================ DRAW ============================ */

/**
 * สุ่มบนเซิร์ฟเวอร์ภายใต้ Script Lock และบันทึกผลลง Sheets ก่อนส่งผลกลับ
 * requestId ซ้ำ = คืนผลเดิม (กันกดซ้ำ/เน็ตหลุดแล้วลองใหม่)
 */
function drawWinner(token, prizeId, requestId) {
  const role = requireRole_(token, ['controller', 'admin']);
  const rid = String(requestId || '').trim() || Utilities.getUuid();
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    // 1) idempotency มาก่อนทุกการตรวจ เพื่อให้ retry ได้ผลเดิมเสมอ
    const winnersNow = rows_(APP.SHEETS.WINNERS);
    const prior = winnersNow.filter(function (w) { return String(w.winner_id) === rid; })[0];
    if (prior) return winnerView_(prior);

    const cfg = config_();
    if ((cfg.event_status || 'ready') !== 'live') throw new Error('กิจกรรมยังไม่อยู่ในสถานะ LIVE');

    const prizeSh = sheet_(APP.SHEETS.PRIZES);
    const prizeData = prizeSh.getDataRange().getValues();
    let prizeRow = -1, prize = null;
    for (let i = 1; i < prizeData.length; i++) {
      if (String(prizeData[i][0]) === String(prizeId)) {
        prizeRow = i + 1;
        prize = {
          id: String(prizeData[i][0]), name: String(prizeData[i][1]),
          quantity: Number(prizeData[i][2]) || 0, drawn: Number(prizeData[i][3]) || 0
        };
        break;
      }
    }
    if (!prize) throw new Error('ไม่พบรางวัลที่เลือก');
    if (prize.drawn >= prize.quantity) throw new Error('รางวัลนี้จับครบจำนวนแล้ว');

    const requireCheckin = (cfg.require_checkin || 'true') !== 'false';
    const alreadyWon = {};
    winnersNow.forEach(function (w) {
      if (String(w.status) !== 'cancelled') alreadyWon[String(w.participant_code)] = true;
    });
    const candidates = rows_(APP.SHEETS.PARTICIPANTS).filter(function (p) {
      return truth_(p.is_active) && (!requireCheckin || truth_(p.checked_in)) && !alreadyWon[String(p.participant_code)];
    });
    if (!candidates.length) throw new Error(requireCheckin
      ? 'ไม่มีผู้เข้าร่วมที่ Check-in และยังมีสิทธิ์รับรางวัล'
      : 'ไม่มีผู้เข้าร่วมที่ยังมีสิทธิ์รับรางวัล');

    const chosen = candidates[Math.floor(Math.random() * candidates.length)];
    const now = new Date();
    const row = [
      rid, String(chosen.participant_code), String(chosen.full_name), String(chosen.department || ''),
      prize.id, prize.name, now, role, 'active'
    ];
    sheet_(APP.SHEETS.WINNERS).appendRow(row);
    const newCount = prize.drawn + 1;
    prizeSh.getRange(prizeRow, 4).setValue(newCount);
    prizeSh.getRange(prizeRow, 6).setValue(newCount >= prize.quantity ? 'completed' : 'drawing');
    SpreadsheetApp.flush();
    log_('DRAW_WINNER', chosen.full_name + ' / ' + prize.name, role.toUpperCase());
    invalidate_();
    return winnerView_({
      winner_id: rid, participant_code: chosen.participant_code, full_name: chosen.full_name,
      department: chosen.department, prize_id: prize.id, prize_name: prize.name,
      drawn_at: now, status: 'active'
    });
  } finally {
    lock.releaseLock();
  }
}

function cancelWinner(token, winnerId, reason) {
  requireRole_(token, ['admin']);
  const why = String(reason || '').trim();
  if (!why) throw new Error('กรุณาระบุเหตุผลการยกเลิก');
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    const sh = sheet_(APP.SHEETS.WINNERS);
    const data = sh.getDataRange().getValues();
    let row = -1, prizeId = '';
    for (let i = 1; i < data.length; i++) {
      if (String(data[i][0]) === String(winnerId) && String(data[i][8]) === 'active') {
        row = i + 1; prizeId = String(data[i][4]); break;
      }
    }
    if (row < 0) throw new Error('ไม่พบผลรางวัลที่ยังใช้งาน');
    sh.getRange(row, 9).setValue('cancelled');
    const psh = sheet_(APP.SHEETS.PRIZES);
    const pd = psh.getDataRange().getValues();
    for (let i = 1; i < pd.length; i++) {
      if (String(pd[i][0]) === prizeId) {
        const count = Math.max(0, (Number(pd[i][3]) || 0) - 1);
        psh.getRange(i + 1, 4).setValue(count);
        psh.getRange(i + 1, 6).setValue(count === 0 ? 'pending' : (count >= Number(pd[i][2]) ? 'completed' : 'drawing'));
        break;
      }
    }
    log_('CANCEL_WINNER', String(winnerId) + ' | ' + why, 'ADMIN');
    SpreadsheetApp.flush();
    invalidate_();
    return publicState_(30);
  } finally {
    lock.releaseLock();
  }
}
