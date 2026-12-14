let selectedPrize='',state=null,drawing=false,pollTimer=null,pendingRequestId='';

initAuth(['controller','admin'],'controller',()=>{
  fetchState(true);
  clearInterval(pollTimer);
  pollTimer=setInterval(()=>{if(!drawing)fetchState(false)},5000);
});

function fetchState(first){
  return api('controllerData').then(render).catch(e=>{
    if(isAuthError(e)){clearInterval(pollTimer);sessionExpired()}
    else if(first)err(e);
  });
}

function render(s){
  state=s;renderStats(s);
  const box=el('prizeList');box.innerHTML='';
  s.prizes.forEach(p=>{
    const d=document.createElement('div');
    d.className='prize'+(selectedPrize===p.prize_id?' selected':'')+(p.remaining?'':' done');
    d.innerHTML=`<div><b>${escapeHtml(p.prize_name)}</b><br><small>จำนวน ${p.quantity} | จับแล้ว ${p.drawn_count} | เหลือ ${p.remaining}</small></div><span class="status">${p.remaining?'พร้อมจับ':'ครบแล้ว'}</span>`;
    d.onclick=()=>selectPrize(p.prize_id);
    box.appendChild(d);
  });
  if(!s.prizes.length)box.innerHTML='<p class="muted">ยังไม่มีของรางวัล (เพิ่มได้ที่หน้า Admin)</p>';
  const p=s.prizes.find(x=>x.prize_id===selectedPrize);
  el('selectedName').textContent=p?p.prize_name:'กรุณาเลือกรางวัล';
  el('drawBtn').disabled=drawing||!(p&&p.remaining>0&&s.eventStatus==='live');
  el('liveHint').textContent=s.eventStatus==='live'?'':'กิจกรรมยังไม่เปิด LIVE (ให้ Admin เปลี่ยนสถานะก่อน)';
  el('latest').innerHTML=s.latestWinner
    ?`<b>${escapeHtml(s.latestWinner.full_name)}</b><br><span class="muted">${escapeHtml(s.latestWinner.department)} • ${escapeHtml(s.latestWinner.prize_name)}</span>`
    :'ยังไม่มีผู้ได้รับรางวัล';
}

function startDraw(){
  if(!selectedPrize||drawing)return;
  drawing=true;
  const btn=el('drawBtn');btn.disabled=true;btn.textContent='กำลังสุ่ม...';
  // ใช้ requestId เดิมถ้าครั้งก่อนไม่ทราบผล (เน็ตหลุด) เพื่อกันสุ่มซ้ำ
  if(!pendingRequestId)pendingRequestId=crypto.randomUUID?crypto.randomUUID():String(Date.now())+'-'+Math.random().toString(16).slice(2);
  api('draw',{prizeId:selectedPrize,requestId:pendingRequestId}).then(w=>{
    pendingRequestId='';
    el('drawResult').classList.remove('hidden');
    el('winnerName').textContent=w.full_name;el('winnerDept').textContent=w.department||'';
    el('winnerPrize').textContent=w.prize_name;el('winnerTime').textContent=fmtDate(w.drawn_at);
    toast('บันทึกผลการสุ่มเรียบร้อยแล้ว');
  }).catch(e=>{
    // ข้อผิดพลาดที่เซิร์ฟเวอร์ตอบมา = เริ่มคำขอใหม่ได้ / เน็ตหลุด = คงคำขอเดิมไว้
    if(/กิจกรรม|ไม่พบ|ครบ|ไม่มีผู้|เซสชัน|สิทธิ์/.test(e.message))pendingRequestId='';
    if(isAuthError(e))return sessionExpired();
    err(e);
  }).finally(()=>{drawing=false;btn.textContent='สุ่มผู้โชคดี';fetchState(false)});
}

// เลือกรางวัล: อัปเดตหน้าจอทันที แล้วแจ้งเซิร์ฟเวอร์เพื่อให้จอ Display เปลี่ยนเป็น "รางวัลถัดไป" (ไม่รอผลลัพธ์)
function selectPrize(id){
  if(drawing||selectedPrize===id)return;
  selectedPrize=id;pendingRequestId='';
  if(state)render(state);
  api('stage',{prizeId:id}).catch(e=>{if(isAuthError(e))sessionExpired();else toast('แจ้งจอ Display ไม่สำเร็จ: '+e.message)});
}
