"use strict";
/* ============================================================
   Zusammenfassung einer Einheit + Import von .fit / .tcx
   (nutzt $, msg, hms, download aus app.js)
   ============================================================ */

const FIT_EPOCH = 631065600;                       // Sekunden zwischen 1970 und 31.12.1989
const profile = Object.assign({ftp:0, hrmax:190},
  (()=>{ try{ return JSON.parse(localStorage.getItem('yesoul_profile')||'{}'); }catch(e){ return {}; } })());
function saveProfile(){ try{ localStorage.setItem('yesoul_profile',JSON.stringify(profile)); }catch(e){} }

let current = null;        // {act, opts}
let sumDraws = [];         // Redraw-Funktionen der Diagramme
let pendingExport = false; // frisch aufgezeichnet, aber noch nicht heruntergeladen

const nf = (v,d=0)=> (v==null||!Number.isFinite(v)) ? '–' : v.toLocaleString('de-DE',{minimumFractionDigits:d,maximumFractionDigits:d});
const tlabel = s=>{ s=Math.round(s); const h=Math.floor(s/3600), m=Math.floor(s%3600/60), x=s%60;
  return h>0 ? h+':'+String(m).padStart(2,'0')+':'+String(x).padStart(2,'0') : m+':'+String(x).padStart(2,'0'); };

/* ---------- FIT-Decoder ---------- */
const FIT_SIZES={0:1,1:1,2:1,3:2,4:2,5:4,6:4,8:4,10:1,11:2,12:4};
function fitVal(dv,p,f,le){
  const sz=FIT_SIZES[f.type]; if(!sz||f.size<sz) return null;   // Strings, Byte-Arrays, 64 Bit: ignoriert
  let v;
  switch(f.type){
    case 0: case 2: v=dv.getUint8(p);  return v===0xFF?null:v;
    case 1:         v=dv.getInt8(p);   return v===0x7F?null:v;
    case 3:         v=dv.getInt16(p,le);  return v===0x7FFF?null:v;
    case 4:         v=dv.getUint16(p,le); return v===0xFFFF?null:v;
    case 5:         v=dv.getInt32(p,le);  return v===0x7FFFFFFF?null:v;
    case 6:         v=dv.getUint32(p,le); return v===0xFFFFFFFF?null:v;
    case 8:         v=dv.getFloat32(p,le); return Number.isFinite(v)?v:null;
    case 10:        v=dv.getUint8(p);  return v===0?null:v;
    case 11:        v=dv.getUint16(p,le); return v===0?null:v;
    case 12:        v=dv.getUint32(p,le); return v===0?null:v;
  }
  return null;
}
function decodeFIT(buf){
  const dv=new DataView(buf), len=buf.byteLength;
  if(len<14) throw new Error('Datei zu klein');
  const hlen=dv.getUint8(0);
  const sig=String.fromCharCode(dv.getUint8(8),dv.getUint8(9),dv.getUint8(10),dv.getUint8(11));
  if(sig!=='.FIT') throw new Error('keine FIT-Datei');
  const end=Math.min(len-2, hlen+dv.getUint32(4,true));
  const defs={}, records=[], sessions=[]; let pos=hlen, lastTs=0;
  const readData=d=>{
    const m={};
    for(const f of d.fields){ m[f.num]=fitVal(dv,pos,f,d.le); pos+=f.size; }
    pos+=d.dsize; return m;
  };
  const dispatch=(d,m)=>{ if(m[253]!=null) lastTs=m[253]; if(d.g===20) records.push(m); else if(d.g===18) sessions.push(m); };
  try{
    while(pos<end){
      const h=dv.getUint8(pos++);
      if(h&0x80){                                   // komprimierter Zeitstempel
        const d=defs[(h>>5)&3]; if(!d) break;
        const off=h&0x1F; let ts=(lastTs&~0x1F)+off; if(off<(lastTs&0x1F)) ts+=0x20;
        const m=readData(d); m[253]=ts; dispatch(d,m);
      }else if(h&0x40){                             // Definition
        const lt=h&0x0F, hasDev=!!(h&0x20); pos++;
        const le=dv.getUint8(pos++)===0, g=dv.getUint16(pos,le); pos+=2;
        const n=dv.getUint8(pos++), fields=[];
        for(let i=0;i<n;i++){ fields.push({num:dv.getUint8(pos),size:dv.getUint8(pos+1),type:dv.getUint8(pos+2)&0x1F}); pos+=3; }
        let dsize=0; if(hasDev){ const dn=dv.getUint8(pos++); for(let i=0;i<dn;i++){ dsize+=dv.getUint8(pos+1); pos+=3; } }
        defs[lt]={g,le,fields,dsize};
      }else{                                        // Daten
        const d=defs[h&0x0F]; if(!d) break;
        dispatch(d,readData(d));
      }
    }
  }catch(e){ if(!records.length) throw e; }        // abgeschnittene Datei: nehmen was da ist
  const samples=records.filter(m=>m[253]!=null).map(m=>{
    const sp=m[73]!=null?m[73]:m[6], al=m[78]!=null?m[78]:m[2];
    return {t:(m[253]+FIT_EPOCH)*1000, power:m[7]!=null?m[7]:null, hr:m[3]!=null?m[3]:null, cad:m[4]!=null?m[4]:null,
            dist:m[5]!=null?m[5]/100:null, speed:sp!=null?sp/1000*3.6:null, alt:al!=null?al/5-500:null, res:m[10]!=null?m[10]:null};
  });
  if(!samples.length) throw new Error('keine Aufzeichnungspunkte in der Datei');
  const s=sessions[0]||{};
  return {samples, meta:{calories:s[11]!=null?s[11]:null, dist:s[9]!=null?s[9]/100:null}};
}

/* ---------- TCX-Decoder ---------- */
function decodeTCX(text){
  const doc=new DOMParser().parseFromString(text,'application/xml');
  if(doc.getElementsByTagName('parsererror').length) throw new Error('ungültige TCX-Datei');
  const first=(el,name)=>{ const n=el.getElementsByTagNameNS('*',name)[0]; return n?n.textContent.trim():null; };
  const num=v=>{ const x=parseFloat(v); return Number.isFinite(x)?x:null; };
  const samples=[...doc.getElementsByTagNameNS('*','Trackpoint')].map(tp=>{
    const hrEl=tp.getElementsByTagNameNS('*','HeartRateBpm')[0];
    const sp=num(first(tp,'Speed'));
    return {t:Date.parse(first(tp,'Time')), power:num(first(tp,'Watts')), hr:hrEl?num(first(hrEl,'Value')):null,
            cad:num(first(tp,'Cadence')), dist:num(first(tp,'DistanceMeters')), speed:sp!=null?sp*3.6:null,
            alt:num(first(tp,'AltitudeMeters')), res:null};
  }).filter(x=>Number.isFinite(x.t));
  if(!samples.length) throw new Error('keine Trackpoints in der Datei');
  let cal=0, hasCal=false;
  [...doc.getElementsByTagNameNS('*','Lap')].forEach(l=>{
    [...l.children].forEach(c=>{ if(c.localName==='Calories'){ const v=num(c.textContent); if(v!=null){ cal+=v; hasCal=true; } } });
  });
  return {samples, meta:{calories:hasCal?cal:null, dist:null}};
}

/* ---------- Auswertung ---------- */
function analyzeActivity(act){
  const s=act.samples.filter(x=>Number.isFinite(x.t)).sort((a,b)=>a.t-b.t);
  if(s.length<2) throw new Error('zu wenige Datenpunkte');
  const t0=s[0].t, N=Math.floor((s[s.length-1].t-t0)/1000)+1;
  const F=['power','hr','cad','speed','res','alt','dist'], A={};
  F.forEach(f=>A[f]=new Array(N).fill(null));
  let j=0, covered=0;
  for(let k=0;k<N;k++){                               // auf 1 Hz bringen, Lücken (> 10 s, z. B. Pausen) bleiben leer
    const tk=t0+k*1000;
    while(j+1<s.length && s[j+1].t<=tk) j++;
    // nur innerhalb zusammenhängender Abschnitte auffüllen (nächster Punkt höchstens 10 s entfernt), Pausen bleiben leer
    if(j+1<s.length && s[j+1].t-s[j].t<=10000){ F.forEach(f=>{ A[f][k]=s[j][f]!=null?s[j][f]:null; }); covered++; }
  }
  const vals=f=>A[f].filter(v=>v!=null);
  const sum=a=>a.reduce((x,y)=>x+y,0), avg=a=>a.length?sum(a)/a.length:null;
  const mx=a=>a.length?a.reduce((m,v)=>v>m?v:m,-Infinity):null;
  const P=vals('power'), H=vals('hr').filter(v=>v>0), C=vals('cad').filter(v=>v>0), V=vals('speed'), D=vals('dist'), RS=vals('res');
  const timer=covered;
  let dist=null;
  if(D.length>1) dist=mx(D)-D[0];
  if((dist==null||dist<1) && V.length) dist=sum(V)/3.6;
  if((dist==null||dist<1) && act.meta && act.meta.dist) dist=act.meta.dist;

  const bestOf=(a,w)=>{ if(a.length<w) return null; let t=0,b=-1; for(let i=0;i<a.length;i++){ t+=a[i]; if(i>=w) t-=a[i-w]; if(i>=w-1&&t>b) b=t; } return b/w; };
  let np=null;
  if(P.length>=30){ const r=[]; let t=0; for(let i=0;i<P.length;i++){ t+=P[i]; if(i>=30) t-=P[i-30]; if(i>=29) r.push(Math.pow(t/30,4)); } np=Math.pow(avg(r),0.25); }
  const work=P.length?sum(P)/1000:null;                // kJ (1 Hz)
  let up=0, down=0, ref=null;
  vals('alt').forEach(v=>{ if(ref==null) ref=v; else if(v-ref>=1){ up+=v-ref; ref=v; } else if(ref-v>=1){ down+=ref-v; ref=v; } });
  const hrmax=profile.hrmax>0?profile.hrmax:190;
  const zones=[0,0,0,0,0];
  H.forEach(v=>{ const p=v/hrmax; zones[p<0.6?0:p<0.7?1:p<0.8?2:p<0.9?3:4]++; });
  let tss=null, IF=null;
  if(profile.ftp>0 && np){ IF=np/profile.ftp; tss=timer*np*IF/(profile.ftp*3600)*100; }
  const calories=(act.meta&&act.meta.calories!=null)?act.meta.calories:(work!=null?Math.round(work):null);
  return {t0, N, A, timer, elapsed:N-1, pauses:N-covered, dist,
    avgPower:avg(P), maxPower:mx(P), np, best5:bestOf(P,300), best20:bestOf(P,1200), work, calories,
    avgHr:avg(H), maxHr:mx(H), avgCad:avg(C), maxCad:mx(C),
    avgSpeed:(dist!=null&&timer>0)?dist/timer*3.6:avg(V), maxSpeed:mx(V),
    avgRes:avg(RS), maxRes:mx(RS), up, down, hrmax, zones, hrSecs:H.length, tss, IF};
}

/* ---------- Diagramme ---------- */
function smoothArr(a,k){
  const r=new Array(a.length).fill(null), h=Math.floor(k/2);
  for(let i=0;i<a.length;i++){
    if(a[i]==null) continue;
    let t=0,n=0; for(let j=Math.max(0,i-h);j<=Math.min(a.length-1,i+h);j++){ if(a[j]!=null){ t+=a[j]; n++; } }
    r[i]=t/n;
  }
  return r;
}
function niceAxisMax(d){ if(!(d>0)) return 4; const u=Math.pow(10,Math.max(0,Math.floor(Math.log10(d))-1)); return Math.ceil(d*1.05/u/4)*4*u; }
function makeChart(box, arr, color, unit, dec, ranged){
  const cv=box.querySelector('canvas'), ro=box.querySelector('.ro'), pad={l:44,r:8,t:8,b:20};
  const nn=arr.filter(v=>v!=null);
  const dmax=nn.reduce((m,v)=>v>m?v:m,-Infinity), dmin=nn.reduce((m,v)=>v<m?v:m,Infinity);
  let lo=0, hi=niceAxisMax(dmax);
  if(ranged){ lo=Math.max(0,Math.floor((dmin-5)/10)*10); hi=Math.ceil((dmax+5)/10)*10; if(hi<=lo) hi=lo+10; }
  let hoverI=null;
  function draw(){
    const w=cv.clientWidth, h=cv.clientHeight; if(!w||!h) return;
    const dpr=window.devicePixelRatio||1; cv.width=w*dpr; cv.height=h*dpr;
    const c=cv.getContext('2d'); c.scale(dpr,dpr);
    const pw=w-pad.l-pad.r, ph=h-pad.t-pad.b, N=arr.length;
    c.font='11px system-ui'; c.lineWidth=1; c.strokeStyle='#26303d'; c.fillStyle='#8b97a7';
    for(let g=0;g<=4;g++){ const y=pad.t+ph*g/4; c.beginPath(); c.moveTo(pad.l,y); c.lineTo(w-pad.r,y); c.stroke(); c.fillText(String(Math.round(hi-(hi-lo)*g/4)),4,y+4); }
    for(let g=0;g<=4;g++){ const x=pad.l+pw*g/4; c.fillText(tlabel((N-1)*g/4), Math.min(x-12,w-40), h-5); }
    c.strokeStyle=color; c.lineWidth=1.6; c.lineJoin='round'; c.beginPath(); let pen=false;
    for(let i=0;i<N;i++){
      const v=arr[i]; if(v==null){ pen=false; continue; }
      const x=pad.l+pw*i/Math.max(1,N-1), y=pad.t+ph*(1-(v-lo)/((hi-lo)||1));
      if(!pen){ c.moveTo(x,y); pen=true; } else c.lineTo(x,y);
    }
    c.stroke();
    if(hoverI!=null){ const x=pad.l+pw*hoverI/Math.max(1,N-1); c.strokeStyle='rgba(255,255,255,.4)'; c.beginPath(); c.moveTo(x,pad.t); c.lineTo(x,pad.t+ph); c.stroke(); }
  }
  cv.onmousemove=e=>{
    const r=cv.getBoundingClientRect(), pw=r.width-pad.l-pad.r, N=arr.length;
    hoverI=Math.max(0,Math.min(N-1,Math.round((e.clientX-r.left-pad.l)/pw*(N-1))));
    const v=arr[hoverI]; ro.textContent=tlabel(hoverI)+' · '+(v==null?'–':nf(v,dec)+' '+unit); draw();
  };
  cv.onmouseleave=()=>{ hoverI=null; ro.textContent=''; draw(); };
  draw(); return draw;
}

/* ---------- Anzeige ---------- */
const ZONE_COLORS=['#6c7a8d','#35c2ff','#7ddc6b','#ffb23f','#ff3b6b'];
function renderSummary(){
  const {act,opts}=current, R=analyzeActivity(act);
  const card=(l,v,u,cls)=>'<div class="stat'+(v==='–'?' dim':'')+(cls?' '+cls:'')+'"><div class="l">'+l+'</div><div class="v">'+v+(u?'<small>'+u+'</small>':'')+'</div></div>';
  const dateStr=new Date(R.t0).toLocaleString('de-DE',{day:'2-digit',month:'2-digit',year:'numeric',hour:'2-digit',minute:'2-digit'});
  $('sumTitle').textContent = opts.title || 'Trainingszusammenfassung';
  $('sumSub').textContent = dateStr + ' · ' + tlabel(R.timer);
  $('inFtp').value = profile.ftp>0?profile.ftp:''; $('inHrmax').value = profile.hrmax;

  const main=[
    card('Datum und Startzeit',dateStr,'','sm'), card('Dauer',tlabel(R.timer),''),
    card('Distanz',nf(R.dist!=null?R.dist/1000:null,2),'km'), card('Kalorien',nf(R.calories),'kcal'),
    card('Ø HF',nf(R.avgHr),'bpm'), card('Max. HF',nf(R.maxHr),'bpm'),
    card('Ø Leistung',nf(R.avgPower),'W'),
    card('TSS®',R.tss!=null?nf(R.tss):'–', R.tss!=null?'':'FTP eintragen'),
    card('Max. Geschwindigkeit',nf(R.maxSpeed,1),'km/h'),
    card('Anstieg',nf(R.up),'m'), card('Abstieg',nf(R.down),'m')
  ];
  const det=[
    card('Max. Leistung',nf(R.maxPower),'W'), card('Normalized Power',nf(R.np),'W'),
    card('Beste 5 Min.',nf(R.best5),'W')
  ];
  if(R.best20!=null) det.push(card('Beste 20 Min.',nf(R.best20),'W'));
  det.push(card('Ø Geschwindigkeit',nf(R.avgSpeed,1),'km/h'), card('Ø Trittfrequenz',nf(R.avgCad),'rpm'),
    card('Max. Trittfrequenz',nf(R.maxCad),'rpm'), card('Arbeit',nf(R.work),'kJ'),
    card('Intensitätsfaktor',nf(R.IF,2),''));
  if(R.avgRes!=null) det.push(card('Ø Widerstand',nf(R.avgRes,1),''), card('Max. Widerstand',nf(R.maxRes),''));
  if(R.pauses>5) det.push(card('Gesamtzeit',tlabel(R.elapsed),''), card('Pausen',tlabel(R.pauses),''));
  $('sumStats').innerHTML=main.join('');
  $('sumDetails').innerHTML=det.join('');

  // Herzfrequenz-Zonen
  const b=[0,.6,.7,.8,.9,1].map(p=>Math.round(R.hrmax*p));
  const zl=['Z1 · < '+b[1],'Z2 · '+b[1]+'–'+(b[2]-1),'Z3 · '+b[2]+'–'+(b[3]-1),'Z4 · '+b[3]+'–'+(b[4]-1),'Z5 · ≥ '+b[4]];
  $('sumZones').innerHTML = R.hrSecs ? R.zones.map((sec,i)=>{
    const pc=sec/R.hrSecs*100;
    return '<div class="z"><span class="zl">'+zl[i]+' bpm</span><span class="bar"><i style="width:'+pc.toFixed(1)+'%;background:'+ZONE_COLORS[i]+'"></i></span><span class="zv">'+tlabel(sec)+' · '+nf(pc)+' %</span></div>';
  }).join('') : '<div class="muted">Keine Herzfrequenzdaten in dieser Einheit.</div>';

  // Verläufe
  const box=$('sumCharts'); box.innerHTML=''; sumDraws=[];
  const defs=[
    ['Leistung (W, 10 s geglättet)', smoothArr(R.A.power,10),'--power','W',0,false],
    ['Herzfrequenz (bpm)', R.A.hr.map(v=>v>0?v:null),'--hr','bpm',0,true],
    ['Trittfrequenz (rpm, 5 s geglättet)', smoothArr(R.A.cad,5),'--cad','rpm',0,false],
    ['Geschwindigkeit (km/h, 5 s geglättet)', smoothArr(R.A.speed,5),'--speed','km/h',1,false],
    ['Widerstand', R.A.res,'--accent','',0,false]
  ];
  defs.forEach(([title,arr,col,unit,dec,ranged])=>{
    if(!arr.some(v=>v!=null)) return;
    const el=document.createElement('div'); el.className='chartbox';
    el.innerHTML='<h3><span class="t"></span><span class="ro"></span></h3><canvas></canvas>';
    el.querySelector('.t').textContent=title; box.appendChild(el);
    sumDraws.push(makeChart(el,arr,cssVar(col),unit,dec,ranged));
  });
  $('sumNote').textContent='Kalorien: aus der Datei, sonst geschätzt aus der geleisteten Arbeit (1 kJ ≈ 1 kcal). TSS® wird aus Normalized Power und deiner FTP berechnet, HF-Zonen aus deiner maximalen Herzfrequenz (beides oben einstellbar).';
}
function showSummary(act, opts){
  current={act, opts:opts||{}};
  const hasExp=!!current.opts.exp;
  $('btnDlFit').style.display=hasExp?'':'none'; $('btnDlTcx').style.display=hasExp?'':'none';
  $('summary').hidden=false; document.body.style.overflow='hidden'; $('summary').scrollTop=0;
  try{ renderSummary(); }catch(e){ $('summary').hidden=true; document.body.style.overflow=''; current=null; throw e; }
  pendingExport=hasExp;
}
function closeSummary(){
  if(pendingExport && !confirm('Diese Einheit wurde noch nicht heruntergeladen. Trotzdem schließen?')) return;
  pendingExport=false; $('summary').hidden=true; document.body.style.overflow='';
}
function markSaved(){ pendingExport=false; try{ localStorage.removeItem('yesoul_backup'); }catch(e){} }

function liveActivity(){
  return {samples:state.samples.map(x=>({t:x.ts, power:x.power, hr:x.hr, cad:x.cad, speed:x.speed, dist:x.dist, res:x.res, alt:null})),
          meta:{calories:Math.round(state.work/1000), dist:state.dist}};
}

/* ---------- Datei öffnen ---------- */
async function openFile(file){
  try{
    const buf=await file.arrayBuffer(), b=new Uint8Array(buf);
    const isFit = b.length>12 && String.fromCharCode(b[8],b[9],b[10],b[11])==='.FIT';
    const act = isFit ? decodeFIT(buf) : decodeTCX(new TextDecoder().decode(buf));
    showSummary(act,{title:file.name});
    msg('');
  }catch(e){ msg('Datei konnte nicht gelesen werden: '+e.message,true); }
}

/* ---------- Events ---------- */
$('btnOpen').onclick=()=>$('fileIn').click();
$('fileIn').onchange=e=>{ const f=e.target.files[0]; if(f) openFile(f); e.target.value=''; };
window.addEventListener('dragover',e=>e.preventDefault());
window.addEventListener('drop',e=>{ e.preventDefault(); const f=e.dataTransfer&&e.dataTransfer.files[0]; if(f) openFile(f); });
$('btnSumClose').onclick=closeSummary;
$('summary').addEventListener('click',e=>{ if(e.target===$('summary')) closeSummary(); });
document.addEventListener('keydown',e=>{ if(e.key==='Escape' && !$('summary').hidden) closeSummary(); });
$('btnDlFit').onclick=()=>{ const x=current.opts.exp; download(x.name+'.fit',x.fit,'application/octet-stream'); markSaved(); };
$('btnDlTcx').onclick=()=>{ const x=current.opts.exp; download(x.name+'.tcx',x.tcx,'application/vnd.garmin.tcx+xml'); markSaved(); };
$('inFtp').onchange=()=>{ profile.ftp=Math.max(0,parseInt($('inFtp').value)||0); saveProfile(); if(current) renderSummary(); };
$('inHrmax').onchange=()=>{ profile.hrmax=Math.min(250,Math.max(100,parseInt($('inHrmax').value)||190)); saveProfile(); if(current) renderSummary(); };
window.addEventListener('resize',()=>{ if(!$('summary').hidden) sumDraws.forEach(d=>d()); });
window.addEventListener('beforeunload',e=>{ if(pendingExport){ e.preventDefault(); e.returnValue=''; } });
