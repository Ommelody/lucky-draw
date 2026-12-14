let lastWinnerId='',first=true,rolling=false,namePool=[],prizes=[],busy=false;
const POLL_MS=2500;

if(!getApiUrl())el('noApi').classList.remove('hidden');
poll();setInterval(poll,POLL_MS);

function poll(){
  if(busy||!getApiUrl())return;
  busy=true;
  api('display',{lastSeen:lastWinnerId}).then(s=>{
    el('displayEvent').textContent=s.eventName||'GOLDEN NIGHT';
    el('displayChecked').textContent=s.checkedInTotal;
    el('displayEligible').textContent=s.eligibleTotal;
    if(s.pool&&s.pool.length)namePool=s.pool;
    prizes=s.prizes||[];
    if(rolling)return;
    const w=s.latestWinner;
    if(!w){lastWinnerId='';el('displayWinner').classList.add('hidden');el('displayWelcome').classList.remove('hidden');first=false;return}
    if(w.winner_id!==lastWinnerId){
      const animate=!first;lastWinnerId=w.winner_id;
      animate?rollThenReveal(w):showWinner(w,false);
    }
    first=false;
  }).catch(()=>{}).finally(()=>{busy=false});
}

function fillWinner(w){
  el('displayWelcome').classList.add('hidden');el('displayWinner').classList.remove('hidden');
  el('displayPrize').textContent=w.prize_name||'SPECIAL PRIZE';
  el('displayDept').textContent=w.department||'';
  el('displayTime').textContent=fmtDate(w.drawn_at);
  const img=el('displayImg');
  const prize=prizes.find(p=>p.prize_id===w.prize_id);
  const url=prize?safeUrl(prize.image_url):'';
  if(url){img.src=url;img.classList.remove('hidden')}else img.classList.add('hidden');
}
function showWinner(w,withFx){
  fillWinner(w);
  el('displayName').textContent=w.full_name||'';
  const box=el('displayWinner');box.classList.remove('rolling','reveal');void box.offsetWidth;box.classList.add('reveal');
  if(withFx)confetti();
}
function rollThenReveal(w){
  rolling=true;fillWinner(w);
  el('displayDept').textContent='';el('displayTime').textContent='';
  const box=el('displayWinner'),nameEl=el('displayName');
  box.classList.remove('reveal');box.classList.add('rolling');
  const pool=namePool.length?namePool:[w.full_name];
  const total=4500,start=Date.now();
  (function tick(){
    const t=Date.now()-start;
    if(t>=total){rolling=false;showWinner(w,true);return}
    nameEl.textContent=pool[Math.floor(Math.random()*pool.length)];
    setTimeout(tick,60+Math.pow(t/total,3)*380); // ช้าลงเรื่อย ๆ ก่อนเฉลย
  })();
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
