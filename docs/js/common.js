/* ฟังก์ชันที่ใช้ร่วมกันทุกหน้า */
function el(id){return document.getElementById(id)}
function escapeHtml(s){return String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))}
function safeUrl(u){return /^https:\/\//i.test(u||'')?u:''}
function fmtDate(v){if(!v)return '';const d=new Date(v);return isNaN(d)?'':d.toLocaleString('th-TH',{dateStyle:'short',timeStyle:'short'})}
let toastTimer=null;
function toast(msg){const t=el('toast');if(!t)return;t.textContent=msg;t.classList.remove('hidden');clearTimeout(toastTimer);toastTimer=setTimeout(()=>t.classList.add('hidden'),3500)}
function err(e){toast((e&&e.message)||String(e))}

/* ---------- API (Google Apps Script Web App) ---------- */
function getApiUrl(){
  const fromConfig=(window.LD_CONFIG&&window.LD_CONFIG.API_URL)||'';
  return (localStorage.getItem('ld_api')||fromConfig||'').trim();
}
function setApiUrl(u){u?localStorage.setItem('ld_api',u.trim()):localStorage.removeItem('ld_api')}
function validApiUrl(u){return /^https:\/\/script\.google\.com\/macros\/s\/[A-Za-z0-9_-]+\/exec$/.test(u)||/^https:\/\/script\.google\.com\/a\/macros\/[^/]+\/s\/[A-Za-z0-9_-]+\/exec$/.test(u)}

/** เรียกคำสั่ง API: ส่ง POST แบบ text/plain (ไม่ทำให้เกิด CORS preflight) */
async function api(action,payload){
  const url=getApiUrl();
  if(!url)throw new Error('ยังไม่ได้ตั้งค่า API URL กรุณากลับไปหน้าแรกเพื่อตั้งค่า');
  const body=JSON.stringify(Object.assign({},payload||{},{action:action,token:getToken()}));
  let r;
  try{
    r=await fetch(url,{method:'POST',headers:{'Content-Type':'text/plain;charset=utf-8'},body:body,redirect:'follow'});
  }catch(e){throw new Error('เชื่อมต่อ API ไม่ได้ ตรวจสอบอินเทอร์เน็ตและ URL')}
  let j;
  try{j=await r.json()}catch(e){throw new Error('API ตอบกลับไม่ถูกต้อง (ตรวจว่า Deploy เป็น Anyone และใช้ URL /exec)')}
  if(!j.ok)throw new Error(j.error||'เกิดข้อผิดพลาด');
  return j.data;
}

/* ---------- session ---------- */
function getToken(){return sessionStorage.getItem('ld_token')||''}
function getRole(){return sessionStorage.getItem('ld_role')||''}
function clearSession(){sessionStorage.removeItem('ld_token');sessionStorage.removeItem('ld_role')}

/**
 * ตั้งค่าหน้าที่ต้อง login (admin / controller)
 * allowed = role ที่เข้าหน้านี้ได้, defaultRole = role ที่ปุ่มหลัก/Enter ใช้, onReady() เรียกเมื่อ login แล้ว
 */
function initAuth(allowed,defaultRole,onReady){
  function show(){
    const ok=getToken()&&allowed.includes(getRole());
    el('loginBox').classList.toggle('hidden',!!ok);
    el('appBox').classList.toggle('hidden',!ok);
    if(ok)onReady();
  }
  window.doLogin=function(role){
    api('login',{pin:el('pin').value,role:role}).then(r=>{
      sessionStorage.setItem('ld_token',r.token);sessionStorage.setItem('ld_role',r.role);
      el('pin').value='';
      if(!allowed.includes(r.role)){clearSession();return toast('บัญชีนี้ไม่มีสิทธิ์เข้าหน้านี้')}
      show();
    }).catch(err);
  };
  window.doLogout=function(){
    const had=getToken();
    const done=()=>{clearSession();location.reload()};
    had?api('logout').catch(()=>{}).finally(done):done();
  };
  window.sessionExpired=function(){clearSession();toast('เซสชันหมดอายุ กรุณาเข้าสู่ระบบใหม่');setTimeout(()=>location.reload(),1200)};
  el('pin').addEventListener('keydown',e=>{if(e.key==='Enter')doLogin(defaultRole)});
  if(!getApiUrl()){el('noApi').classList.remove('hidden')}
  show();
}
function isAuthError(e){return /เซสชัน|ไม่มีสิทธิ์/.test((e&&e.message)||'')}

function renderStats(s){
  el('stats').innerHTML=`
    <div class="stat">ผู้ลงทะเบียน<b>${s.participantTotal}</b></div>
    <div class="stat">Check-in แล้ว<b>${s.checkedInTotal}</b></div>
    <div class="stat">ยังมีสิทธิ์<b>${s.eligibleTotal}</b></div>
    <div class="stat">ผู้ได้รับรางวัล<b>${s.winnerTotal}</b></div>`;
  const st=el('eventStatus');st.textContent='EVENT: '+String(s.eventStatus).toUpperCase();
  st.classList.toggle('live',s.eventStatus==='live');
}
