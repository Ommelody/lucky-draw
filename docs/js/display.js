/* หน้าจอโปรเจกเตอร์: ทำงานตาม "stage" ที่เซิร์ฟเวอร์ประกาศ
 *   ready    พิธีกรเลือกรางวัล -> แสดง "รางวัลถัดไป" และเคลียร์ผู้โชคดีคนก่อน
 *   drawing  พิธีกรกดสุ่ม     -> เริ่มวนชื่อทันที (ไม่รอผลบันทึกลงชีต)
 *   revealed ผลถูกบันทึกแล้ว  -> วนช้าลงแล้วเฉลย + confetti (วนอย่างน้อย MIN_ROLL_MS)
 */
const POLL_MS=1000, MIN_ROLL_MS=3500, SLOW_MS=1500, ROLL_TIMEOUT_MS=25000;
let first=true,busy=false,mode='idle',shownSeq=-1,shownWinnerId=null;
let namePool=[],prizes=[];
let roll=null; // {seq,start,baseWinner,finishAt,winner,stage,timer}

if(!getApiUrl())el('noApi').classList.remove('hidden');
poll();setInterval(poll,POLL_MS);

function poll(){
  if(busy||!getApiUrl())return;
  busy=true;
  api('display',{lastSeen:shownWinnerId||''}).then(s=>{
    el('displayEvent').textContent=s.eventName||'GOLDEN NIGHT';
    el('displayChecked').textContent=s.checkedInTotal;
    el('displayEligible').textContent=s.eligibleTotal;
    if(s.pool&&s.pool.length)namePool=s.pool;
    prizes=s.prizes||[];
    handle(s);
  }).catch(()=>{}).finally(()=>{busy=false});
}

function handle(s){
  const st=s.stage,w=s.latestWinner;
  if(first){
    first=false;shownSeq=st?st.seq:0;
    if(st&&st.phase==='drawing')startRoll(st,w);
    else if(st&&st.phase==='ready')showReady(st);
    else if(w)showWinner(w,false);
    else showWelcome();
    return;
  }
  if(mode==='rolling'){
    const winnerNew=!!(w&&w.winner_id!==roll.baseWinner);
    // stage 'revealed' มาก่อนข้อมูลผู้ชนะ (แคชเก่า) ให้รอรอบถัดไปแทนการออกจากการวน
    const stageMoved=!!(st&&st.seq>roll.seq&&st.phase!=='revealed');
    if(!roll.finishAt&&(winnerNew||stageMoved)){
      roll.winner=winnerNew?w:null;roll.stage=st;
      roll.finishAt=Math.max(Date.now()+SLOW_MS,roll.start+MIN_ROLL_MS);
      shownSeq=st?st.seq:shownSeq;
    }else if(!roll.finishAt&&Date.now()-roll.start>ROLL_TIMEOUT_MS){
      roll.finishAt=Date.now();roll.winner=null;roll.stage=st;
    }
    return;
  }
  if(!st){
    if(!w)showWelcome();
    else if(w.winner_id!==shownWinnerId)showWinner(w,false);
    return;
  }
  if(st.seq!==shownSeq){
    shownSeq=st.seq;
    if(st.phase==='drawing')startRoll(st,w);
    else if(st.phase==='ready')showReady(st);
    else if(w&&w.winner_id!==shownWinnerId)quickReveal(w);   // พลาดช่วง drawing เพราะเครือข่าย: วนสั้น ๆ แล้วเฉลย
  }else if(w&&st.phase==='revealed'&&w.winner_id!==shownWinnerId){
    quickReveal(w);
  }
}

function hideAll(){['displayWelcome','displayReady','displayWinner'].forEach(i=>el(i).classList.add('hidden'))}
function showWelcome(){mode='idle';hideAll();el('displayWelcome').classList.remove('hidden')}
function showReady(st){
  mode='ready';hideAll();
  el('readyPrize').textContent=st.prize_name||'';
  const img=el('readyImg'),url=safeUrl(st.image_url);
  if(url){img.src=url;img.classList.remove('hidden')}else img.classList.add('hidden');
  el('displayReady').classList.remove('hidden');
}
function setPrizeImage(url){
  const img=el('displayImg');url=safeUrl(url);
  if(url){img.src=url;img.classList.remove('hidden')}else img.classList.add('hidden');
}
function fillWinnerPanel(prizeName,imageUrl){
  mode='winner';hideAll();el('displayWinner').classList.remove('hidden');
  el('displayPrize').textContent=prizeName||'SPECIAL PRIZE';
  setPrizeImage(imageUrl);
}
function showWinner(w,withFx){
  shownWinnerId=w.winner_id;
  const prize=prizes.find(p=>p.prize_id===w.prize_id);
  fillWinnerPanel(w.prize_name,prize?prize.image_url:'');
  el('displayHead').textContent='CONGRATULATIONS';
  el('displayName').textContent=w.full_name||'';
  el('displayDept').textContent=w.department||'';
  el('displayTime').textContent=fmtDate(w.drawn_at);
  const box=el('displayWinner');box.classList.remove('rolling','reveal');void box.offsetWidth;box.classList.add('reveal');
  if(withFx)confetti();
}

function startRoll(st,w){
  hideAll();
  fillWinnerPanel(st.prize_name,st.image_url);
  mode='rolling';
  roll={seq:st.seq,start:Date.now(),baseWinner:w?w.winner_id:null,finishAt:0,winner:null,stage:null};
  el('displayHead').textContent='กำลังจับรางวัล...';
  el('displayDept').textContent='';el('displayTime').textContent='';
  const box=el('displayWinner');box.classList.remove('reveal');box.classList.add('rolling');
  tick();
}
function tick(){
  if(!roll)return;
  const now=Date.now();
  if(roll.finishAt&&now>=roll.finishAt){
    const r=roll;roll=null;
    el('displayWinner').classList.remove('rolling');
    if(r.winner)showWinner(r.winner,true);
    else if(r.stage&&r.stage.phase==='ready')showReady(r.stage);
    else if(r.stage&&r.stage.phase==='drawing'){startRoll(r.stage,{winner_id:r.baseWinner})}
    else showWelcome();
    return;
  }
  const pool=namePool.length?namePool:['...'];
  el('displayName').textContent=pool[Math.floor(Math.random()*pool.length)];
  // ระหว่างรอผลวนเร็วคงที่ พอรู้ผลแล้วค่อย ๆ ช้าลงก่อนเฉลย
  const slow=roll.finishAt?Math.min(1,1-(roll.finishAt-now)/SLOW_MS):0;
  setTimeout(tick,65+Math.pow(Math.max(0,slow),3)*380);
}
function quickReveal(w){
  // กรณีไม่เคยเห็น stage 'drawing': สร้างรอบวนสั้น ๆ ให้ใช้ลอจิกเดียวกัน
  const prize=prizes.find(p=>p.prize_id===w.prize_id);
  startRoll({seq:shownSeq,prize_name:w.prize_name,image_url:prize?prize.image_url:''},null);
  roll.winner=w;roll.finishAt=Date.now()+MIN_ROLL_MS;
}

function confetti(){
  const c=el('confetti'),ctx=c.getContext('2d');
  c.width=innerWidth;c.height=innerHeight;
  const colors=['#f4dfa0','#d9b45b','#b8872d','#fffaf0'];
  const ps=Array.from({length:160},()=>({x:Math.random()*c.width,y:-20-Math.random()*c.height*.5,vx:(Math.random()-.5)*3,vy:2+Math.random()*4,s:5+Math.random()*7,r:Math.random()*6,vr:(Math.random()-.5)*.3,col:colors[Math.floor(Math.random()*colors.length)]}));
  const end=Date.now()+5000;
  (function frame(){
    ctx.clearRect(0,0,c.width,c.height);
    ps.forEach(p=>{p.x+=p.vx;p.y+=p.vy;p.r+=p.vr;ctx.save();ctx.translate(p.x,p.y);ctx.rotate(p.r);ctx.fillStyle=p.col;ctx.fillRect(-p.s/2,-p.s/4,p.s,p.s/2);ctx.restore()});
    if(Date.now()<end)requestAnimationFrame(frame);else ctx.clearRect(0,0,c.width,c.height);
  })();
}
function toggleFullscreen(){const d=document.documentElement;if(!document.fullscreenElement)d.requestFullscreen&&d.requestFullscreen();else document.exitFullscreen()}
