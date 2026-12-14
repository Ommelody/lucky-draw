let adminState=null,pollTimer=null,cancelId='';
const idMap={};// รหัสผู้ใช้/รางวัล/ผลรางวัลถูกอ้างด้วย key สั้น ๆ ใน onclick เพื่อเลี่ยงการฝังข้อความดิบลงใน attribute
function ref(v){const k='k'+Object.keys(idMap).length;idMap[k]=v;return k}

initAuth(['admin'],'admin',()=>{
  refresh(true);
  clearInterval(pollTimer);
  pollTimer=setInterval(()=>refresh(false),10000);
});

function refresh(first){
  return api('adminData').then(s=>{adminState=s;renderStats(s);renderAll()}).catch(e=>{
    if(isAuthError(e)){clearInterval(pollTimer);sessionExpired()}
    else if(first)err(e);
  });
}
function renderAll(){
  const s=adminState;if(!s)return;
  Object.keys(idMap).forEach(k=>delete idMap[k]);
  el('adminPrizes').innerHTML=s.prizes.map(p=>`<tr><td>${escapeHtml(p.prize_name)}</td><td>${p.drawn_count}/${p.quantity}</td><td>${escapeHtml(p.status)}</td><td><button class="darkbtn small" ${p.drawn_count>0?'disabled':''} onclick="removePrize('${ref(p.prize_id)}')">ลบ</button></td></tr>`).join('')||'<tr><td colspan="4" class="muted">ยังไม่มีรางวัล</td></tr>';
  el('adminWinners').innerHTML=s.winners.map(w=>`<tr><td>${escapeHtml(w.full_name)}<br><span class="note">${escapeHtml(w.participant_code)}</span></td><td>${escapeHtml(w.prize_name)}</td><td>${fmtDate(w.drawn_at)}</td><td><button class="danger small" onclick="openCancel('${ref({id:w.winner_id,name:w.full_name})}')">ยกเลิก</button></td></tr>`).join('')||'<tr><td colspan="4" class="muted">ยังไม่มีผู้ได้รับรางวัล</td></tr>';
  renderParticipants();
}
function renderParticipants(){
  const s=adminState;if(!s)return;
  const q=el('searchBox').value.trim().toLowerCase();
  let list=s.participants;
  if(q)list=list.filter(p=>(p.participant_code+' '+p.full_name+' '+p.department).toLowerCase().includes(q));
  const shown=list.slice(0,200);
  el('partInfo').textContent=`แสดง ${shown.length} จาก ${list.length} รายชื่อ`+(list.length>200?' (พิมพ์ค้นหาเพื่อกรอง)':'');
  el('partRows').innerHTML=shown.map(p=>`<tr><td>${escapeHtml(p.participant_code)}</td><td>${escapeHtml(p.full_name)}<br><span class="note">${escapeHtml(p.department)}</span></td><td>${p.checked_in?'<span class="status live">Check-in แล้ว</span>':'<span class="status">ยังไม่มา</span>'}</td><td><button class="${p.checked_in?'darkbtn':'gold'} small" onclick="setCheckIn('${ref(p.participant_code)}',${!p.checked_in})">${p.checked_in?'ยกเลิก':'Check-in'}</button></td></tr>`).join('');
}

function parseCsv(text){
  // รองรับ field ที่ครอบด้วย " และมี comma/ขึ้นบรรทัดใหม่ภายใน
  const rows=[];let row=[],f='',q=false;
  text=text.replace(/^﻿/,'');
  for(let i=0;i<text.length;i++){
    const c=text[i];
    if(q){if(c==='"'){if(text[i+1]==='"'){f+='"';i++}else q=false}else f+=c}
    else if(c==='"')q=true;
    else if(c===','){row.push(f);f=''}
    else if(c==='\n'||c==='\r'){if(c==='\r'&&text[i+1]==='\n')i++;row.push(f);f='';if(row.some(x=>x.trim()!==''))rows.push(row);row=[]}
    else f+=c;
  }
  row.push(f);if(row.some(x=>x.trim()!==''))rows.push(row);
  return rows;
}
async function importCsv(){
  const f=el('csvFile').files[0];if(!f)return toast('เลือกไฟล์ CSV ก่อน');
  const rows=parseCsv(await f.text());
  if(rows.length<2)return toast('ไฟล์ไม่มีข้อมูล');
  const headers=rows.shift().map(x=>x.trim().toLowerCase());
  const data=rows.map(a=>{const o={};headers.forEach((h,i)=>o[h]=(a[i]||'').trim());return{participant_code:o.participant_code||o.code,full_name:o.full_name||o.name,department:o.department||''}});
  const btn=el('importBtn');btn.disabled=true;btn.textContent='กำลังนำเข้า...';
  api('importParticipants',{data:data}).then(r=>{toast(`นำเข้าสำเร็จ ${r.imported} รายชื่อ / ข้าม ${r.skipped}`);el('csvFile').value='';refresh(false)}).catch(err).finally(()=>{btn.disabled=false;btn.textContent='นำเข้ารายชื่อ'});
}
function addPrize(){
  const prize={prize_name:el('prizeName').value.trim(),quantity:Number(el('prizeQty').value),image_url:safeUrl(el('prizeImg').value.trim())};
  api('addPrize',{prize:prize}).then(()=>{toast('เพิ่มรางวัลแล้ว');el('prizeName').value='';el('prizeQty').value='';el('prizeImg').value='';refresh(false)}).catch(err);
}
function removePrize(k){api('deletePrize',{prizeId:idMap[k]}).then(()=>{toast('ลบรางวัลแล้ว');refresh(false)}).catch(err)}
function checkIn(){
  api('checkIn',{code:el('checkCode').value,value:true}).then(r=>{toast('Check-in สำเร็จ: '+r.full_name);el('checkCode').value='';el('checkCode').focus();refresh(false)}).catch(err);
}
function setCheckIn(k,val){api('checkIn',{code:idMap[k],value:val}).then(()=>refresh(false)).catch(err)}
function setStatus(status){
  api('setStatus',{status:status}).then(()=>{toast('เปลี่ยนสถานะกิจกรรมเป็น '+status.toUpperCase());refresh(false)}).catch(err);
}
function openCancel(k){const w=idMap[k];cancelId=w.id;el('cancelWho').textContent=w.name;el('cancelReason').value='';el('cancelModal').classList.remove('hidden');el('cancelReason').focus()}
function closeCancel(){el('cancelModal').classList.add('hidden')}
function confirmCancel(){
  const reason=el('cancelReason').value.trim();
  if(!reason)return toast('กรุณาระบุเหตุผล');
  api('cancelWinner',{winnerId:cancelId,reason:reason}).then(()=>{closeCancel();toast('ยกเลิกผลรางวัลแล้ว');refresh(false)}).catch(err);
}
