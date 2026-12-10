"use strict";
/* ============================================================
   Trainingsansicht: Diagramm-Modus ohne Video, Vollbild,
   Bildschirm wach halten, Start-Erinnerung, Töne
   ============================================================ */
if(settings.fsOnStart===undefined) settings.fsOnStart=true;
if(settings.remind===undefined) settings.remind=true;
if(settings.speech===undefined) settings.speech=false;

/* ---------- Töne & Ansagen ---------- */
let actx=null;
function beep(f=880,d=0.15,v=0.18){
  try{
    actx=actx||new (window.AudioContext||window.webkitAudioContext)();
    const o=actx.createOscillator(), g=actx.createGain();
    o.type='sine'; o.frequency.value=f; g.gain.value=v; o.connect(g); g.connect(actx.destination);
    o.start(); g.gain.exponentialRampToValueAtTime(0.0001,actx.currentTime+d); o.stop(actx.currentTime+d+0.02);
  }catch(e){}
}
function speak(t){
  try{ if(!settings.speech) return; const u=new SpeechSynthesisUtterance(t); u.lang='de-DE'; speechSynthesis.cancel(); speechSynthesis.speak(u); }catch(e){}
}

/* ---------- Bühne: Video oder Diagramme ---------- */
const hasVideo=()=>!!$('yt').getAttribute('src');
function updateStageMode(){
  const st=$('stage'), v=hasVideo();
  st.classList.toggle('charts',!v); st.classList.toggle('video',v);
  $('stageEmpty').style.display='none'; $('btnUnload').hidden=!v;
  if(typeof drawHud==='function') drawHud();
  drawChartView();
}
new MutationObserver(updateStageMode).observe($('yt'),{attributes:true,attributeFilter:['src']});
$('btnUnload').onclick=()=>{ $('yt').removeAttribute('src'); };

/* ---------- Diagramm-Ansicht ---------- */
const CV={win:480,fut:120};
function cvSeries(key,k){
  const raw=state.buf.slice(-CV.win).map(x=>x[key]);
  if(k<=1) return raw;
  return raw.map((v,i)=>{ if(v==null) return null; let s=0,c=0; for(let j=Math.max(0,i-k+1);j<=i;j++){ if(raw[j]!=null){ s+=raw[j]; c++; } } return s/c; });
}
const nice=(v,step)=>Math.ceil(v/step)*step;
function drawCV(cv,o){
  const w=cv.clientWidth, h=cv.clientHeight; if(!w||!h) return;
  const dpr=window.devicePixelRatio||1; cv.width=w*dpr; cv.height=h*dpr;
  const c=cv.getContext('2d'); c.scale(dpr,dpr);
  const pad={l:46,r:10,t:16,b:18}, pw=w-pad.l-pad.r, ph=h-pad.t-pad.b, T0=-CV.win, T1=CV.fut;
  const X=s=>pad.l+pw*(s-T0)/(T1-T0);
  const data=cvSeries(o.key,o.smooth||1);
  const zt=o.kind?zoneTable(o.kind):null;
  const tg=[];
  if(o.kind && typeof progTargetAt==='function' && state.started){
    for(let s=T0;s<=T1;s++){ const e=state.elapsed+s; const t=e>=0?progTargetAt(e):null; tg.push(t&&t[o.kind]?t[o.kind]:null); }
  }
  const [lo,hi]=o.range(data,tg,zt);
  const Y=v=>pad.t+ph*(1-(v-lo)/((hi-lo)||1));
  c.font='10px system-ui'; c.textBaseline='alphabetic';
  // Zonenbänder
  if(zt) zt.forEach(z=>{
    const a=Math.max(z.lo,lo), b=Math.min(z.hi,hi); if(b<=a) return;
    c.fillStyle=hexA(z.col,0.14); c.fillRect(pad.l,Y(b),pw,Y(a)-Y(b));
    c.fillStyle='rgba(255,255,255,.4)'; c.fillText('Z'+(z.i+1),pad.l+4,Math.min(Y(a)-3,Y(b)+11));
  });
  // Zukunft leicht absetzen
  c.fillStyle='rgba(255,255,255,.03)'; c.fillRect(X(0),pad.t,X(T1)-X(0),ph);
  // Gitter + y-Beschriftung
  c.strokeStyle='#26303d'; c.lineWidth=1; c.fillStyle='#8b97a7';
  for(let g=0;g<=4;g++){ const y=pad.t+ph*g/4; c.beginPath(); c.moveTo(pad.l,y); c.lineTo(w-pad.r,y); c.stroke(); c.fillText(String(Math.round(hi-(hi-lo)*g/4)),4,y+3); }
  const xl=[[-480,'−8:00'],[-360,'−6:00'],[-240,'−4:00'],[-120,'−2:00'],[0,'jetzt'],[120,'+2:00']];
  xl.forEach(([s,t])=>{ c.fillText(t,Math.min(X(s)-10,w-34),h-4); });
  // Programm-Zielband
  if(tg.length){
    for(let i=0;i<tg.length;i++){
      const t=tg[i]; if(!t) continue;
      const a=t[0]==null?lo:Math.max(lo,t[0]), b=Math.min(hi,t[1]);
      if(b<=a) continue;
      const x0=X(T0+i), x1=X(T0+i+1)+0.6;
      c.fillStyle='rgba(255,255,255,.2)'; c.fillRect(x0,Y(b),x1-x0,Y(a)-Y(b));
      c.fillStyle='rgba(255,255,255,.7)'; c.fillRect(x0,Y(b),x1-x0,1.2); c.fillRect(x0,Y(a)-1.2,x1-x0,1.2);
    }
  }
  // Jetzt-Linie
  c.strokeStyle='rgba(255,255,255,.35)'; c.setLineDash([4,4]); c.beginPath(); c.moveTo(X(0),pad.t); c.lineTo(X(0),pad.t+ph); c.stroke(); c.setLineDash([]);
  // Verlauf
  c.strokeStyle=o.color; c.lineWidth=2; c.lineJoin='round'; c.beginPath(); let pen=false;
  data.forEach((v,i)=>{
    if(v==null){ pen=false; return; }
    const s=-(data.length-1-i), x=X(s), y=Y(Math.max(lo,Math.min(hi,v)));
    if(!pen){ c.moveTo(x,y); pen=true; } else c.lineTo(x,y);
  });
  c.stroke();
  c.fillStyle=o.color; c.font='bold 11px system-ui'; c.fillText(o.label,pad.l+4,pad.t-4);
}
const CV_CHARTS=[
  {id:'cvcP',key:'power',kind:'pw',smooth:3,color:'#ff6b35',label:'Leistung (W)',
   range:(d,tg,zt)=>{ let m=200; d.forEach(v=>{ if(v!=null&&v*1.1>m) m=v*1.1; }); tg.forEach(t=>{ if(t&&t[1]*1.15>m) m=t[1]*1.15; }); if(zt) m=Math.max(m,zt[5].hi*1.05); return [0,nice(m,50)]; }},
  {id:'cvcH',key:'hr',kind:'hr',smooth:1,color:'#ff3b6b',label:'Herzfrequenz (bpm)',
   range:()=>[Math.floor(profile.hrZones[0].max*0.6/10)*10, nice(hrMax()+3,10)]},
  {id:'cvcC',key:'cad',kind:null,smooth:3,color:'#35c2ff',label:'Trittfrequenz (rpm)',
   range:d=>{ let m=120; d.forEach(v=>{ if(v!=null&&v*1.1>m) m=v*1.1; }); return [0,nice(m,20)]; }}
];
function drawChartView(){
  if(!$('stage').classList.contains('charts')) return;
  const L=state.live, fm=(v,d=0)=>v==null?'–':v.toFixed(d);
  $('cvPower').textContent=fm(L.power); $('cvHr').textContent=fm(L.hr); $('cvCad').textContent=fm(L.cad); $('cvSpeed').textContent=fm(L.speed,1);
  $('cvTime').textContent=hms(state.elapsed); $('cvDist').textContent=(state.dist/1000).toFixed(2);
  CV_CHARTS.forEach(o=>drawCV($(o.id),o));
}
tickHooks.push(drawChartView);
window.addEventListener('resize',drawChartView);

/* ---------- Vollbild beim Start (ohne Video) ---------- */
function fsIfChartMode(){
  if(settings.fsOnStart!==false && !hasVideo() && !document.fullscreenElement) $('stage').requestFullscreen().catch(()=>{});
}
document.querySelectorAll('.bStart').forEach(b=>b.addEventListener('click',fsIfChartMode));
document.addEventListener('fullscreenchange',()=>setTimeout(()=>{ drawChartView(); if(typeof drawHud==='function') drawHud(); },150));

/* ---------- Bildschirm wach halten ---------- */
let wl=null, wlTry=0;
async function wlSync(){
  const want = state.running || (typeof progActive==='function' && progActive()) || document.fullscreenElement===$('stage');
  if(want && !wl && 'wakeLock' in navigator && document.visibilityState==='visible' && Date.now()-wlTry>10000){
    wlTry=Date.now();
    try{ wl=await navigator.wakeLock.request('screen'); wl.addEventListener('release',()=>{ wl=null; wlTry=0; }); }
    catch(e){ wl=null; }
  }else if(!want && wl){ try{ await wl.release(); }catch(e){} wl=null; }
  $('wlInfo').textContent = wl ? '☀ Bildschirm bleibt an' : '';
}
tickHooks.push(wlSync);
document.addEventListener('visibilitychange',()=>{ if(document.visibilityState==='visible'){ wlTry=0; wlSync(); } });

/* ---------- Start-Erinnerung ---------- */
let moveSecs=0, snoozeUntil=0, skipToday=false, remindShown=false;
const isMoving=()=>{ const L=state.live; return (L.cad!=null&&L.cad>20)||(L.power!=null&&L.power>30); };
function remindBanner(){
  const d=document.createElement('div'); d.className='remind'; d.hidden=true;
  d.innerHTML='<span class="rmt">🚴 Du trittst – Training starten?</span>'+
    '<button class="primary rmStart">▶ Jetzt starten</button><button class="rmLater">Später (5 min)</button><button class="rmSkip">Heute nicht</button>';
  d.querySelector('.rmStart').onclick=()=>{ fsIfChartMode(); startRec(Math.min(moveSecs,60)); showRemind(false); };
  d.querySelector('.rmLater').onclick=()=>{ snoozeUntil=Date.now()+300000; showRemind(false); };
  d.querySelector('.rmSkip').onclick=()=>{ skipToday=true; showRemind(false); };
  return d;
}
const remindEls=[remindBanner(),remindBanner()];
$('stage').appendChild(remindEls[0]); remindEls[0].classList.add('inStage');
document.querySelector('.videoWrap').insertBefore(remindEls[1],document.querySelector('.videoWrap').firstChild);
function showRemind(on){
  if(on===remindShown) return; remindShown=on;
  remindEls.forEach(e=>{ e.hidden=!on; });
  if(on){ beep(660,0.12); setTimeout(()=>beep(880,0.18),160); }
}
function remindTick(){
  if(!settings.remind || skipToday || state.started || !state.bike || !$('summary').hidden){ moveSecs=0; showRemind(false); return; }
  if(isMoving()) moveSecs++; else { if(moveSecs>0 && !remindShown) moveSecs=0; else if(!isMoving() && remindShown && ++idleSecs>5){ showRemind(false); moveSecs=0; idleSecs=0; } }
  if(isMoving()) idleSecs=0;
  if(moveSecs>=10 && Date.now()>snoozeUntil) showRemind(true);
}
let idleSecs=0;
tickHooks.push(remindTick);

/* ---------- Einstellungen ---------- */
(function initLive(){
  $('chkFsStart').checked=settings.fsOnStart!==false;
  $('chkFsStart').onchange=()=>{ settings.fsOnStart=$('chkFsStart').checked; saveSettings(); };
  $('chkRemind').checked=settings.remind!==false;
  $('chkRemind').onchange=()=>{ settings.remind=$('chkRemind').checked; saveSettings(); if(!settings.remind) showRemind(false); };
  updateStageMode();
})();
