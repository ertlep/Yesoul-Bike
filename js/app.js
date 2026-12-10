"use strict";
const $ = id => document.getElementById(id);
const state = {
  bike: null, hrDev: null,
  live: {power:null, cad:null, speed:null, hr:null, res:null},
  running:false, started:false, startTime:null,
  samples:[], elapsed:0, dist:0, work:0,
  timer:null, laps:[]
};
const tickHooks=[];
function msg(t, err){ const m=$('msg'); m.textContent=t||''; m.className = err?'err':''; }

/* ---------- Bluetooth: Bike ---------- */
let lastCrank = null; // für Cadence aus Cycling-Power-Service
async function connectBike(){
  try{
    msg('Suche Bike …');
    const dev = await navigator.bluetooth.requestDevice({
      filters:[{services:['fitness_machine']},{services:['cycling_power']},{namePrefix:'YESOUL'},{namePrefix:'Yesoul'},{namePrefix:'YS'}],
      optionalServices:['fitness_machine','cycling_power','heart_rate','cycling_speed_and_cadence']
    });
    dev.addEventListener('gattserverdisconnected',()=>{setConn('Bike',false,dev.name);msg('Bike getrennt',true)});
    const server = await dev.gatt.connect();
    let ok=false;
    try{
      const svc = await server.getPrimaryService('fitness_machine');
      const ch = await svc.getCharacteristic('indoor_bike_data');
      ch.addEventListener('characteristicvaluechanged', e=>parseIndoorBike(e.target.value));
      await ch.startNotifications(); ok=true;
    }catch(e){ console.warn('FTMS nicht verfügbar', e); }
    if(!ok){
      const svc = await server.getPrimaryService('cycling_power');
      const ch = await svc.getCharacteristic('cycling_power_measurement');
      ch.addEventListener('characteristicvaluechanged', e=>parseCyclingPower(e.target.value));
      await ch.startNotifications(); ok=true;
    }
    state.bike=dev; setConn('Bike',true,dev.name); msg('');
    syncBtns();
  }catch(e){ msg('Bike: '+e.message,true); }
}

function parseIndoorBike(dv){
  const f = dv.getUint16(0,true); let o=2;
  const L = state.live;
  if(!(f & 0x0001)){ L.speed = dv.getUint16(o,true)/100; o+=2; }
  if(f & 0x0002) o+=2;                                   // avg speed
  if(f & 0x0004){ L.cad = dv.getUint16(o,true)/2; o+=2; }
  if(f & 0x0008) o+=2;                                   // avg cadence
  if(f & 0x0010) o+=3;                                   // total distance (wir integrieren selbst)
  if(f & 0x0020){ L.res = dv.getInt16(o,true); o+=2; }
  if(f & 0x0040){ L.power = dv.getInt16(o,true); o+=2; }
  if(f & 0x0080) o+=2;                                   // avg power
  if(f & 0x0100) o+=5;                                   // energy
  if(f & 0x0200){ const h=dv.getUint8(o); o+=1; if(h>0 && !state.hrDev) L.hr=h; }
  render();
}
function parseCyclingPower(dv){
  const f = dv.getUint16(0,true); let o=2;
  state.live.power = dv.getInt16(o,true); o+=2;
  if(f & 0x0001) o+=1;
  if(f & 0x0004) o+=2;
  if(f & 0x0010) o+=6;
  if(f & 0x0020){
    const revs=dv.getUint16(o,true), t=dv.getUint16(o+2,true);
    if(lastCrank){
      const dr=(revs-lastCrank.revs+65536)%65536, dt=((t-lastCrank.t+65536)%65536)/1024;
      if(dt>0) state.live.cad = dr===0 && dt>2 ? 0 : Math.round(dr/dt*60);
    }
    lastCrank={revs,t};
  }
  render();
}

/* ---------- Bluetooth: Herzfrequenz ---------- */
async function connectHr(){
  try{
    msg('Suche HF-Sensor …');
    const dev = await navigator.bluetooth.requestDevice({filters:[{services:['heart_rate']}]});
    dev.addEventListener('gattserverdisconnected',()=>{setConn('Hr',false,dev.name);state.hrDev=null;state.live.hr=null});
    const server = await dev.gatt.connect();
    const svc = await server.getPrimaryService('heart_rate');
    const ch = await svc.getCharacteristic('heart_rate_measurement');
    ch.addEventListener('characteristicvaluechanged', e=>{
      const dv=e.target.value; const fl=dv.getUint8(0);
      state.live.hr = (fl&1) ? dv.getUint16(1,true) : dv.getUint8(1);
      render();
    });
    await ch.startNotifications();
    state.hrDev=dev; setConn('Hr',true,dev.name); msg('');
  }catch(e){ msg('HF: '+e.message,true); }
}
function setConn(k,on,name){
  $('dot'+k).classList.toggle('on',on);
  $('txt'+k).textContent = (k==='Bike'?'Bike: ':'HF-Sensor: ') + (on?(name||'verbunden'):'nicht verbunden');
}

/* ---------- Aufzeichnung ---------- */
function startRec(back){
  if(!state.started){
    state.started=true; state.startTime=Date.now(); state.samples=[]; state.elapsed=0; state.dist=0; state.work=0;
    if(typeof back==='number' && back>0 && state.buf && state.buf.length){
      // rückwirkend: letzte Sekunden aus dem Live-Puffer übernehmen
      const n=Math.min(back,state.buf.length,60), now=Date.now();
      state.startTime=now-n*1000;
      state.buf.slice(-n).forEach((b,i)=>{
        state.elapsed++; state.dist+=(b.speed||0)/3.6; state.work+=(b.power||0);
        state.samples.push({ts:now-(n-i)*1000,el:state.elapsed,power:b.power,cad:b.cad,speed:b.speed,hr:b.hr,res:b.res,dist:state.dist});
      });
    }
    state.laps=[{ts:state.startTime,name:'Vorlauf'}];
  }
  state.running=true;
  clearInterval(state.timer);
  state.timer=setInterval(tick,1000);
  syncBtns();
}
function pauseRec(){
  state.running=false; clearInterval(state.timer);
  syncBtns();
}
function tick(){
  const L=state.live;
  state.elapsed++;
  const sp = L.speed||0, pw = L.power||0;
  state.dist += sp/3.6;           // Meter
  state.work += pw;               // Joule (1 s)
  state.samples.push({ts:Date.now(), el:state.elapsed, power:L.power, cad:L.cad, speed:L.speed, hr:L.hr, res:L.res, dist:state.dist});
  if(state.samples.length%5===0){ try{ localStorage.setItem('yesoul_backup',JSON.stringify({start:state.startTime,samples:state.samples})); }catch(e){} }
  render(); drawCharts();
}
function stats(){
  const s=state.samples; const avg=(k,skipZero)=>{ const v=s.map(x=>x[k]).filter(x=>x!=null && (!skipZero||x>0)); return v.length? v.reduce((a,b)=>a+b,0)/v.length:null; };
  const max=k=>{ const v=s.map(x=>x[k]).filter(x=>x!=null); return v.length?Math.max(...v):null; };
  return {avgPower:avg('power'), maxPower:max('power'), avgCad:avg('cad',true), maxCad:max('cad'), avgHr:avg('hr'), maxHr:max('hr'), avgSpeed:avg('speed')};
}
const fmt=(v,d=0)=> v==null?'–':v.toFixed(d);
function hms(sec){ const h=Math.floor(sec/3600), m=Math.floor(sec%3600/60), s=sec%60; return [h,m,s].map(x=>String(x).padStart(2,'0')).join(':'); }
function render(){
  const L=state.live, S=stats();
  $('power').textContent=fmt(L.power); $('cad').textContent=fmt(L.cad); $('hr').textContent=fmt(L.hr); $('speed').textContent=fmt(L.speed,1);
  $('res').textContent=L.res==null?'–':L.res;
  const last3=state.samples.slice(-3).map(x=>x.power).filter(x=>x!=null);
  $('p3').textContent = last3.length? Math.round(last3.reduce((a,b)=>a+b,0)/last3.length):'–';
  $('avgPower').textContent=fmt(S.avgPower); $('maxPower').textContent=fmt(S.maxPower);
  $('avgCad').textContent=fmt(S.avgCad); $('avgHr').textContent=fmt(S.avgHr); $('maxHr').textContent=fmt(S.maxHr);
  $('avgSpeed').textContent=fmt(S.avgSpeed,1);
  $('time').textContent=hms(state.elapsed); $('stTime').textContent=hms(state.elapsed); updateHud(); $('dist').textContent=(state.dist/1000).toFixed(2); $('kj').textContent=Math.round(state.work/1000);
}

/* ---------- Charts ---------- */
function drawLine(canvas, series, opts){
  const dpr=window.devicePixelRatio||1, w=canvas.clientWidth, h=canvas.clientHeight;
  canvas.width=w*dpr; canvas.height=h*dpr;
  const c=canvas.getContext('2d'); c.scale(dpr,dpr); c.clearRect(0,0,w,h);
  const pad={l:40,r:10,t:8,b:18}, pw=w-pad.l-pad.r, ph=h-pad.t-pad.b;
  const N=600; let maxV=opts.min_max||100;
  series.forEach(s=>s.data.forEach(v=>{ if(v!=null && v>maxV) maxV=v; }));
  maxV=Math.ceil(maxV/50)*50;
  c.strokeStyle='#26303d'; c.fillStyle='#8b97a7'; c.font='11px system-ui'; c.lineWidth=1;
  for(let i=0;i<=4;i++){ const y=pad.t+ph*i/4; c.beginPath(); c.moveTo(pad.l,y); c.lineTo(w-pad.r,y); c.stroke(); c.fillText(Math.round(maxV*(1-i/4)),4,y+4); }
  series.forEach(s=>{
    c.strokeStyle=s.color; c.lineWidth=2; c.beginPath(); let pen=false;
    s.data.forEach((v,i)=>{
      if(v==null){pen=false;return;}
      const x=pad.l+pw*(i+(N-s.data.length))/N, y=pad.t+ph*(1-v/maxV);
      if(!pen){c.moveTo(x,y);pen=true;}else c.lineTo(x,y);
    });
    c.stroke();
  });
}
function drawCharts(){
  const last=state.samples.slice(-600);
  drawLine($('chPower'),[{color:getComputedStyle(document.documentElement).getPropertyValue('--power'),data:last.map(s=>s.power)}],{min_max:200});
  drawLine($('chCadHr'),[
    {color:getComputedStyle(document.documentElement).getPropertyValue('--cad'),data:last.map(s=>s.cad)},
    {color:getComputedStyle(document.documentElement).getPropertyValue('--hr'),data:last.map(s=>s.hr)}],{min_max:150});
}

/* ---------- Export ---------- */
function download(name, data, type){
  const blob=new Blob([data],{type}); const a=document.createElement('a');
  a.href=URL.createObjectURL(blob); a.download=name; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(()=>URL.revokeObjectURL(a.href),5000);
}
function stamp(){ const d=new Date(state.startTime); const p=n=>String(n).padStart(2,'0'); return `${d.getFullYear()}-${p(d.getMonth()+1)}-${p(d.getDate())}_${p(d.getHours())}-${p(d.getMinutes())}`; }

function lapRanges(){
  const s=state.samples, L=(state.laps&&state.laps.length)?state.laps:[{ts:state.startTime,name:'Training'}];
  return L.map((l,i)=>{
    const a=l.ts, b=i+1<L.length?L[i+1].ts:Infinity;
    const sm=s.filter(x=>x.ts>=a && x.ts<b);
    return {lap:l,sm};
  }).filter(r=>r.sm.length>0);
}
function lapStats(sm){
  const av=(k,z)=>{ const v=sm.map(x=>x[k]).filter(x=>x!=null&&(!z||x>0)); return v.length?v.reduce((a,b)=>a+b,0)/v.length:null; };
  const mx=k=>{ const v=sm.map(x=>x[k]).filter(x=>x!=null); return v.length?Math.max(...v):null; };
  const d0=sm[0].dist-(sm[0].speed||0)/3.6;
  return {n:sm.length, dist:sm[sm.length-1].dist-d0, avgP:av('power'),maxP:mx('power'),avgC:av('cad',true),maxC:mx('cad'),avgH:av('hr'),maxH:mx('hr'),
    maxSp:sm.reduce((m,x)=>Math.max(m,x.speed||0),0)/3.6, work:sm.reduce((a,x)=>a+(x.power||0),0)};
}
function buildTCX(){
  const S=stats(), s=state.samples, iso=t=>new Date(t).toISOString();
  const tpOf=x=>`<Trackpoint><Time>${iso(x.ts)}</Time><DistanceMeters>${x.dist.toFixed(1)}</DistanceMeters>`+
    (x.hr!=null?`<HeartRateBpm><Value>${Math.round(x.hr)}</Value></HeartRateBpm>`:'')+
    (x.cad!=null?`<Cadence>${Math.round(x.cad)}</Cadence>`:'')+
    `<Extensions><ns3:TPX><ns3:Speed>${((x.speed||0)/3.6).toFixed(2)}</ns3:Speed>`+
    (x.power!=null?`<ns3:Watts>${Math.round(x.power)}</ns3:Watts>`:'')+`</ns3:TPX></Extensions></Trackpoint>`;
  const esc=t=>String(t).replace(/[<>&"]/g,'');
  const laps=lapRanges().map(r=>{ const q=lapStats(r.sm), pts=r.sm.map(x=>tpOf(x)).join('\n');
    return `<Lap StartTime="${iso(r.sm[0].ts)}"><TotalTimeSeconds>${q.n}</TotalTimeSeconds><DistanceMeters>${q.dist.toFixed(1)}</DistanceMeters><MaximumSpeed>${q.maxSp.toFixed(2)}</MaximumSpeed>
<Calories>${Math.round(q.work/1000)}</Calories>`+
(q.avgH!=null?`<AverageHeartRateBpm><Value>${Math.round(q.avgH)}</Value></AverageHeartRateBpm><MaximumHeartRateBpm><Value>${q.maxH}</Value></MaximumHeartRateBpm>`:'')+
`<Intensity>Active</Intensity><TriggerMethod>Manual</TriggerMethod>
<Track>
${pts}
</Track><Notes>${esc(r.lap.name||'')}</Notes></Lap>`; }).join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>
<TrainingCenterDatabase xmlns="http://www.garmin.com/xmlschemas/TrainingCenterDatabase/v2" xmlns:ns3="http://www.garmin.com/xmlschemas/ActivityExtension/v2">
<Activities><Activity Sport="Biking"><Id>${iso(state.startTime)}</Id>
${laps}<Notes>Yesoul Indoor Ride</Notes></Activity></Activities></TrainingCenterDatabase>`;
}

/* Minimaler FIT-Encoder (Activity-Datei) */
function buildFIT(){
  const S=stats(), s=state.samples, E=631065600; // Unix → FIT-Epoche
  const fts=t=>Math.floor(t/1000)-E;
  const bytes=[];
  const u8=v=>bytes.push(v&0xFF);
  const u16=v=>{bytes.push(v&0xFF,(v>>8)&0xFF)};
  const u32=v=>{bytes.push(v&0xFF,(v>>>8)&0xFF,(v>>>16)&0xFF,(v>>>24)&0xFF)};
  const T={enum:[0x00,1],u8:[0x02,1],u16:[0x84,2],u32:[0x86,4],u32z:[0x8C,4]};
  function def(local,global,fields){
    u8(0x40|local); u8(0); u8(0); u16(global); u8(fields.length);
    fields.forEach(([n,t])=>{u8(n);u8(T[t][1]);u8(T[t][0]);});
  }
  function put(t,v){ if(t==='u16')u16(v); else if(t==='u32'||t==='u32z')u32(v); else u8(v); }
  function data(local,fields,vals){ u8(local); fields.forEach(([n,t],i)=>put(t,vals[i])); }
  const INV={enum:0xFF,u8:0xFF,u16:0xFFFF,u32:0xFFFFFFFF,u32z:0};
  const CAP={enum:254,u8:254,u16:65534,u32:4294967294,u32z:4294967295};
  const nz=(v,t,sc=1)=> v==null? INV[t] : Math.min(CAP[t],Math.max(0,Math.round(v*sc)));

  const tStart=fts(state.startTime), tEnd=fts(s.length?s[s.length-1].ts:Date.now());
  // file_id
  const fId=[[0,'enum'],[1,'u16'],[2,'u16'],[3,'u32z'],[4,'u32']];
  def(0,0,fId); data(0,fId,[4,255,0,1,tStart]);
  // record
  const fRec=[[253,'u32'],[3,'u8'],[4,'u8'],[5,'u32'],[6,'u16'],[7,'u16'],[10,'u8']];
  def(1,20,fRec);
  s.forEach(x=>data(1,fRec,[fts(x.ts),nz(x.hr,'u8'),nz(x.cad,'u8'),nz(x.dist,'u32',100),nz((x.speed||0)/3.6,'u16',1000),nz(x.power,'u16'),nz(x.res,'u8')]));
  // lap
  const fLap=[[253,'u32'],[254,'u16'],[2,'u32'],[7,'u32'],[8,'u32'],[9,'u32'],[15,'u8'],[16,'u8'],[17,'u8'],[18,'u8'],[19,'u16'],[20,'u16']];
  def(2,19,fLap);
  const LR=lapRanges();
  LR.forEach((r,i)=>{ const q=lapStats(r.sm), a=fts(r.sm[0].ts), b=fts(r.sm[r.sm.length-1].ts);
    data(2,fLap,[b,i,a,q.n*1000,q.n*1000,Math.round(q.dist*100),nz(q.avgH,'u8'),nz(q.maxH,'u8'),nz(q.avgC,'u8'),nz(q.maxC,'u8'),nz(q.avgP,'u16'),nz(q.maxP,'u16')]); });
  // session
  const maxSp=s.reduce((m,x)=>Math.max(m,x.speed||0),0)/3.6, avgSp=state.dist/Math.max(1,state.elapsed);
  const wall=Math.max(state.elapsed,tEnd-tStart);
  const fSes=[[253,'u32'],[2,'u32'],[7,'u32'],[8,'u32'],[9,'u32'],[5,'enum'],[6,'enum'],[20,'u16'],[21,'u16'],[16,'u8'],[17,'u8'],[18,'u8'],[19,'u8'],[26,'u16'],
    [11,'u16'],[14,'u16'],[15,'u16'],[22,'u16'],[23,'u16']];
  def(3,18,fSes);
  data(3,fSes,[tEnd,tStart,wall*1000,state.elapsed*1000,Math.round(state.dist*100),2,6,
    nz(S.avgPower,'u16'),nz(S.maxPower,'u16'),nz(S.avgHr,'u8'),nz(S.maxHr,'u8'),nz(S.avgCad,'u8'),nz(S.maxCad,'u8'),Math.max(1,LR.length),
    nz(state.work/1000,'u16'),nz(avgSp,'u16',1000),nz(maxSp,'u16',1000),0,0]);
  // activity
  const fAct=[[253,'u32'],[0,'u32'],[1,'u16'],[2,'enum'],[3,'enum'],[4,'enum']];
  def(4,34,fAct); data(4,fAct,[tEnd,state.elapsed*1000,1,0,26,1]);

  const crcT=[0x0000,0xCC01,0xD801,0x1400,0xF001,0x3C00,0x2800,0xE401,0xA001,0x6C00,0x7800,0xB401,0x5000,0x9C01,0x8801,0x4400];
  const crc=(c,b)=>{ let t=crcT[c&0xF]; c=(c>>4)&0x0FFF; c=c^t^crcT[b&0xF]; t=crcT[c&0xF]; c=(c>>4)&0x0FFF; return c^t^crcT[(b>>4)&0xF]; };
  const body=bytes.slice(); const size=body.length;
  const head=[14,0x20,2132&0xFF,(2132>>8)&0xFF,size&0xFF,(size>>>8)&0xFF,(size>>>16)&0xFF,(size>>>24)&0xFF,0x2E,0x46,0x49,0x54];
  let hc=0; head.forEach(b=>hc=crc(hc,b)); head.push(hc&0xFF,(hc>>8)&0xFF);
  const all=head.concat(body); let fc=0; all.forEach(b=>fc=crc(fc,b)); all.push(fc&0xFF,(fc>>8)&0xFF);
  return new Uint8Array(all);
}

function finish(){
  pauseRec();
  if(state.samples.length<10){ msg('Zu kurze Aufzeichnung (< 10 s) – nichts gespeichert.',true); resetRec(); return; }
  const exp={name:'yesoul_'+stamp(), fit:buildFIT(), tcx:buildTCX()};
  const act=liveActivity();
  resetRec();
  try{ if(typeof historySave==='function') historySave(act,exp); }catch(e){ console.warn(e); }
  showSummary(act,{title:'Training beendet', exp});
}
function resetRec(){
  if(typeof clearProgram==='function') clearProgram();
  state.started=false; state.running=false; clearInterval(state.timer);
  syncBtns();
}

/* ---------- Overlay (HUD) & Video ---------- */
const METRICS = {
  power:{label:'Leistung',        unit:'W',    color:'--power',  dec:0, max:200},
  cad:  {label:'Trittfrequenz',   unit:'rpm',  color:'--cad',    dec:0, max:120},
  hr:   {label:'Herzfrequenz',    unit:'bpm',  color:'--hr',     dec:0, max:160},
  speed:{label:'Geschwindigkeit', unit:'km/h', color:'--speed',  dec:1, max:40},
  res:  {label:'Widerstand',      unit:'',     color:'--accent', dec:0, max:20}
};
const settings = Object.assign({a:'cad', b:'res', corner:'tr', size:16, dash:true, url:''},
  (()=>{ try{ return JSON.parse(localStorage.getItem('yesoul_settings')||'{}'); }catch(e){ return {}; } })());
function saveSettings(){ try{ localStorage.setItem('yesoul_settings',JSON.stringify(settings)); }catch(e){} }
state.buf = [];
let hudRefs = {};
const cssVar = n => getComputedStyle(document.documentElement).getPropertyValue(n).trim();

function syncBtns(){
  document.querySelectorAll('.bStart').forEach(b=>{ b.disabled = !(state.bike && !state.running); b.textContent = state.started ? '▶ Weiter' : '▶ Start'; });
  document.querySelectorAll('.bPause').forEach(b=>{ b.disabled = !state.running; });
  document.querySelectorAll('.bFinish').forEach(b=>{ b.disabled = !state.started; });
}

function buildHud(){
  const hud=$('hud'); hud.innerHTML=''; hudRefs={};
  hud.className='hud '+settings.corner;
  hud.style.setProperty('--hs', settings.size+'px');
  ['a','b'].forEach(k=>{
    const key=settings[k], m=METRICS[key]; if(!m) return;
    const d=document.createElement('div'); d.className='hudItem'; d.style.setProperty('--c','var('+m.color+')');
    d.innerHTML='<div class="hl"></div><div class="hv"><span class="v">–</span><small></small></div><canvas></canvas>';
    d.querySelector('.hl').textContent=m.label; d.querySelector('small').textContent=m.unit;
    hud.appendChild(d);
    hudRefs[k]={key, v:d.querySelector('.v'), cv:d.querySelector('canvas')};
  });
}
function updateHud(){
  for(const k in hudRefs){ const r=hudRefs[k], m=METRICS[r.key], v=state.live[r.key]; r.v.textContent = v==null ? '–' : v.toFixed(m.dec); }
}
function sparkline(cv, data, N, color, minMax){
  const dpr=window.devicePixelRatio||1, w=cv.clientWidth, h=cv.clientHeight; if(!w||!h) return;
  cv.width=w*dpr; cv.height=h*dpr;
  const c=cv.getContext('2d'); c.scale(dpr,dpr); c.clearRect(0,0,w,h);
  let mx=minMax; data.forEach(v=>{ if(v!=null && v>mx) mx=v; });
  c.strokeStyle='rgba(255,255,255,.18)'; c.lineWidth=1; c.beginPath(); c.moveTo(0,h-.5); c.lineTo(w,h-.5); c.stroke();
  c.strokeStyle=color; c.lineWidth=2; c.lineJoin='round'; c.beginPath(); let pen=false;
  data.forEach((v,i)=>{
    if(v==null){ pen=false; return; }
    const x=w*(i+N-data.length)/(N-1), y=h-2-(h-4)*(v/mx);
    if(!pen){ c.moveTo(x,y); pen=true; } else c.lineTo(x,y);
  });
  c.stroke();
}
function drawHud(){
  for(const k in hudRefs){
    const r=hudRefs[k], m=METRICS[r.key];
    sparkline(r.cv, state.buf.slice(-120).map(x=>x[r.key]), 120, cssVar(m.color), m.max);
  }
}
// Live-Verlauf für das Overlay läuft immer mit (auch ohne Aufzeichnung)
setInterval(()=>{ state.buf.push(Object.assign({},state.live)); if(state.buf.length>1200) state.buf.shift(); drawHud(); tickHooks.forEach(f=>{ try{f();}catch(e){ console.error(e); } }); },1000);

function parseYT(input){
  input=(input||'').trim(); if(!input) return null;
  let id=null, list=null, start=0;
  if(/^[\w-]{11}$/.test(input)) id=input;
  else{
    let url; try{ url=new URL(/^https?:\/\//i.test(input)?input:'https://'+input); }catch(e){ return null; }
    const host=url.hostname.replace(/^www\./,'');
    if(!/(^|\.)youtube\.com$|^youtu\.be$|^youtube-nocookie\.com$/.test(host)) return null;
    list=url.searchParams.get('list');
    if(host==='youtu.be') id=url.pathname.slice(1).split('/')[0];
    else if(url.pathname==='/watch') id=url.searchParams.get('v');
    else{ const m=url.pathname.match(/^\/(embed|shorts|live|v)\/([\w-]{11})/); if(m) id=m[2]; }
    const t=url.searchParams.get('t')||url.searchParams.get('start');
    if(t){ const m=t.match(/^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s?)?$/); if(m) start=(+m[1]||0)*3600+(+m[2]||0)*60+(+m[3]||0); }
  }
  if(!id && !list) return null;
  const q=new URLSearchParams({autoplay:'1',rel:'0',fs:'0',playsinline:'1'});
  if(start) q.set('start',start);
  if(list) q.set('list',list);
  return 'https://www.youtube-nocookie.com/embed/'+(id||'videoseries')+'?'+q.toString();
}
function loadVideo(){
  const src=parseYT($('ytUrl').value);
  if(!src){ msg('Kein gültiger YouTube-Link.',true); return; }
  $('yt').src=src; $('stageEmpty').style.display='none';
  settings.url=$('ytUrl').value.trim(); saveSettings(); msg('');
}
function toggleFs(){
  if(document.fullscreenElement) document.exitFullscreen();
  else $('stage').requestFullscreen().catch(e=>msg('Vollbild nicht möglich: '+e.message,true));
}
function applyHudSettings(){ saveSettings(); buildHud(); updateHud(); drawHud(); }

(function initHud(){
  ['selA','selB'].forEach(id=>{
    const s=$(id); s.add(new Option('— keine —','none'));
    Object.keys(METRICS).forEach(k=>s.add(new Option(METRICS[k].label,k)));
  });
  $('selA').value=settings.a; $('selB').value=settings.b; $('selCorner').value=settings.corner; $('selSize').value=String(settings.size);
  $('chkDash').checked=!!settings.dash; $('dash').style.display=settings.dash?'':'none';
  $('ytUrl').value=settings.url||'';
  $('selA').onchange=()=>{ settings.a=$('selA').value; applyHudSettings(); };
  $('selB').onchange=()=>{ settings.b=$('selB').value; applyHudSettings(); };
  $('selCorner').onchange=()=>{ settings.corner=$('selCorner').value; applyHudSettings(); };
  $('selSize').onchange=()=>{ settings.size=+$('selSize').value; applyHudSettings(); };
  $('chkDash').onchange=()=>{ settings.dash=$('chkDash').checked; $('dash').style.display=settings.dash?'':'none'; saveSettings(); drawCharts(); };
  $('btnLoad').onclick=loadVideo;
  $('ytUrl').addEventListener('keydown',e=>{ if(e.key==='Enter') loadVideo(); });
  $('btnFs').onclick=toggleFs; $('btnFs2').onclick=toggleFs;
  document.addEventListener('fullscreenchange',()=>setTimeout(drawHud,150));
  if(location.protocol==='file:') $('fileWarn').style.display='block';
  buildHud(); syncBtns();
})();

/* ---------- Init ---------- */
$('btnBike').onclick=connectBike; $('btnHr').onclick=connectHr;
document.querySelectorAll('.bStart').forEach(b=>b.onclick=startRec);
document.querySelectorAll('.bPause').forEach(b=>b.onclick=pauseRec);
document.querySelectorAll('.bFinish').forEach(b=>b.onclick=finish);
if(!navigator.bluetooth){ msg('Web Bluetooth nicht verfügbar – bitte Chrome oder Edge nutzen.',true); $('btnBike').disabled=true; $('btnHr').disabled=true; }
window.addEventListener('resize',()=>{drawCharts();drawHud();});
window.addEventListener('beforeunload',e=>{ if(state.started){ e.preventDefault(); e.returnValue=''; }});
drawCharts(); render();
