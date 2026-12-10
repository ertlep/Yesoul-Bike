"use strict";
/* ============================================================
   Zusammenfassung einer Einheit + Import von .fit / .tcx
   (nutzt $, msg, hms, download aus app.js)
   ============================================================ */

const FIT_EPOCH = 631065600;                       // Sekunden zwischen 1970 und 31.12.1989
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
  const defs={}, records=[], sessions=[], lapMsgs=[]; let pos=hlen, lastTs=0;
  const readData=d=>{
    const m={};
    for(const f of d.fields){ m[f.num]=fitVal(dv,pos,f,d.le); pos+=f.size; }
    pos+=d.dsize; return m;
  };
  const dispatch=(d,m)=>{ if(m[253]!=null) lastTs=m[253]; if(d.g===20) records.push(m); else if(d.g===18) sessions.push(m); else if(d.g===19) lapMsgs.push(m); };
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
  const laps=lapMsgs.filter(m=>m[2]!=null).sort((a,b)=>a[2]-b[2]).map((m,i)=>({ts:(m[2]+FIT_EPOCH)*1000,name:'Runde '+(i+1)}));
  return {samples, meta:{calories:s[11]!=null?s[11]:null, dist:s[9]!=null?s[9]/100:null, laps}};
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
  const laps=[...doc.getElementsByTagNameNS('*','Lap')].map((l,i)=>{ const nn=[...l.children].find(c=>c.localName==='Notes'); return {ts:Date.parse(l.getAttribute('StartTime')),name:(nn&&nn.textContent.trim())||('Runde '+(i+1))}; }).filter(l=>Number.isFinite(l.ts));
  return {samples, meta:{calories:hasCal?cal:null, dist:null, laps}};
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
  const hrmax=hrMax();
  const zones=[0,0,0,0,0];
  H.forEach(v=>{ zones[zoneIndex('hr',Math.round(v))]++; });
  const pzt=zoneTable('pw'), pzones=pzt?pzt.map(()=>0):null;
  if(pzt) P.forEach(v=>{ pzones[zoneIndex('pw',Math.round(v))]++; });
  let tss=null, IF=null;
  if(profile.ftp>0 && np){ IF=np/profile.ftp; tss=timer*np*IF/(profile.ftp*3600)*100; }
  const calories=(act.meta&&act.meta.calories!=null)?act.meta.calories:(work!=null?Math.round(work):null);
  return {t0, N, A, timer, elapsed:N-1, pauses:N-covered, dist,
    avgPower:avg(P), maxPower:mx(P), np, best5:bestOf(P,300), best20:bestOf(P,1200), work, calories,
    avgHr:avg(H), maxHr:mx(H), avgCad:avg(C), maxCad:mx(C),
    avgSpeed:(dist!=null&&timer>0)?dist/timer*3.6:avg(V), maxSpeed:mx(V),
    avgRes:avg(RS), maxRes:mx(RS), up, down, hrmax, zones, pzones, pzt, hrSecs:H.length, tss, IF};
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
function makeChart(box, s1, s2, o){
  const cv=box.querySelector('canvas'), ro=box.querySelector('.ro'), pad={l:44,r:8,t:8,b:20};
  const all=s1.arr.concat(s2?s2.arr:[]).filter(v=>v!=null);
  const dmax=all.reduce((m,v)=>v>m?v:m,-Infinity), dmin=all.reduce((m,v)=>v<m?v:m,Infinity);
  let lo=0, hi=niceAxisMax(dmax);
  if(o.ranged){ lo=Math.max(0,Math.floor((dmin-5)/10)*10); hi=Math.ceil((dmax+5)/10)*10; if(hi<=lo) hi=lo+10; }
  let hoverI=null;
  const N=s1.arr.length;
  function draw(){
    const w=cv.clientWidth, h=cv.clientHeight; if(!w||!h) return;
    const dpr=window.devicePixelRatio||1; cv.width=w*dpr; cv.height=h*dpr;
    const c=cv.getContext('2d'); c.scale(dpr,dpr);
    const pw=w-pad.l-pad.r, ph=h-pad.t-pad.b;
    c.font='11px system-ui'; c.lineWidth=1; c.strokeStyle='#26303d'; c.fillStyle='#8b97a7';
    for(let g=0;g<=4;g++){ const y=pad.t+ph*g/4; c.beginPath(); c.moveTo(pad.l,y); c.lineTo(w-pad.r,y); c.stroke(); c.fillText(String(Math.round(hi-(hi-lo)*g/4)),4,y+4); }
    for(let g=0;g<=4;g++){ const x=pad.l+pw*g/4; c.fillText(tlabel((N-1)*g/4), Math.min(x-12,w-40), h-5); }
    [s1,s2].forEach((s,si)=>{
      if(!s) return;
      c.setLineDash(si?[6,4]:[]); c.strokeStyle=s.color; c.lineWidth=1.6; c.lineJoin='round'; c.beginPath(); let pen=false;
      for(let i=0;i<N;i++){
        const v=s.arr[i]; if(v==null){ pen=false; continue; }
        const x=pad.l+pw*i/Math.max(1,N-1), y=pad.t+ph*(1-(v-lo)/((hi-lo)||1));
        if(!pen){ c.moveTo(x,y); pen=true; } else c.lineTo(x,y);
      }
      c.stroke();
    });
    c.setLineDash([]);
    if(hoverI!=null){ const x=pad.l+pw*hoverI/Math.max(1,N-1); c.strokeStyle='rgba(255,255,255,.4)'; c.beginPath(); c.moveTo(x,pad.t); c.lineTo(x,pad.t+ph); c.stroke(); }
  }
  const fv=v=>v==null?'–':nf(v,o.dec)+' '+o.unit;
  cv.onmousemove=e=>{
    const r=cv.getBoundingClientRect(), pw=r.width-pad.l-pad.r;
    hoverI=Math.max(0,Math.min(N-1,Math.round((e.clientX-r.left-pad.l)/pw*(N-1))));
    ro.textContent=tlabel(hoverI)+' · '+fv(s1.arr[hoverI])+(s2?'  |  '+fv(s2.arr[hoverI]):''); draw();
  };
  cv.onmouseleave=()=>{ hoverI=null; ro.textContent=''; draw(); };
  draw(); return draw;
}

/* ---------- Anzeige ---------- */
const ZONE_COLORS=['#6c7a8d','#35c2ff','#7ddc6b','#ffb23f','#ff3b6b'];
function renderSummary(){
  const {act,opts}=current, R=analyzeActivity(act); current.R=R;
  const card=(l,v,u,cls)=>'<div class="stat'+(v==='–'?' dim':'')+(cls?' '+cls:'')+'"><div class="l">'+l+'</div><div class="v">'+v+(u?'<small>'+u+'</small>':'')+'</div></div>';
  const dateStr=new Date(R.t0).toLocaleString('de-DE',{day:'2-digit',month:'2-digit',year:'numeric',hour:'2-digit',minute:'2-digit'});
  $('sumTitle').textContent = opts.title || 'Trainingszusammenfassung';
  $('sumSub').textContent = dateStr + ' · ' + tlabel(R.timer);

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
  const zrow=(lbl,col,sec,tot)=>{ const pc=sec/tot*100; return '<div class="z"><span class="zl">'+lbl+'</span><span class="bar"><i style="width:'+pc.toFixed(1)+'%;background:'+col+'"></i></span><span class="zv">'+tlabel(sec)+' · '+nf(pc)+' %</span></div>'; };
  const ht=zoneTable('hr');
  $('sumZones').innerHTML = R.hrSecs ? ht.map((z,i)=>zrow('Z'+(i+1)+' · '+(i?(z.lo+1)+'–'+z.hi:'≤ '+z.hi)+' bpm',z.col,R.zones[i],R.hrSecs)).join('') : '<div class="muted">Keine Herzfrequenzdaten in dieser Einheit.</div>';
  if(R.pzt && R.pzones.some(x=>x>0)){
    const tot=R.pzones.reduce((a,b)=>a+b,0);
    $('sumZones').innerHTML += '<div class="muted" style="margin:14px 0 4px">Leistungszonen (FTP '+profile.ftp+' W)</div>'+R.pzt.map((z,i)=>zrow('Z'+(i+1)+' · '+(i?(z.lo+1)+'–'+z.hi:'≤ '+z.hi)+' W',z.col,R.pzones[i],tot)).join('');
  }

  if(typeof renderSegments==='function') renderSegments(act);
  renderCharts(R);
  renderCompare();
  $('sumNote').textContent='Kalorien: aus der Datei, sonst geschätzt aus der geleisteten Arbeit (1 kJ ≈ 1 kcal). TSS® wird aus Normalized Power und deiner FTP berechnet, Zonen und FTP stellst du über „Zonen & Profil“ ein.';
}
const esc=t=>String(t).replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
function renderCharts(R){
  const box=$('sumCharts'); box.innerHTML=''; sumDraws=[];
  const ov=current.ov, offMs=ov?ov.offset*1000:0;
  let tStart=R.t0, N=R.N;
  if(ov){
    tStart=Math.min(R.t0, ov.R.t0+offMs);
    const tEnd=Math.max(R.t0+(R.N-1)*1000, ov.R.t0+offMs+(ov.R.N-1)*1000);
    N=Math.floor((tEnd-tStart)/1000)+1;
  }
  const grid=(RR,f,off)=>{
    const out=new Array(N).fill(null), sh=Math.round((RR.t0+off-tStart)/1000);
    for(let i=0;i<RR.N;i++){ const k=i+sh; if(k>=0&&k<N) out[k]=RR.A[f][i]; }
    return out;
  };
  const defs=[
    ['Leistung (W, 10 s geglättet)','power',10,'--power','W',0,false],
    ['Herzfrequenz (bpm)','hr',0,'--hr','bpm',0,true],
    ['Trittfrequenz (rpm, 5 s geglättet)','cad',5,'--cad','rpm',0,false],
    ['Geschwindigkeit (km/h, 5 s geglättet)','speed',5,'--speed','km/h',1,false],
    ['Widerstand','res',0,'--accent','',0,false]
  ];
  defs.forEach(([title,f,sm,col,unit,dec,ranged])=>{
    const prep=a=>{ let r=f==='hr'?a.map(v=>v>0?v:null):a; return sm?smoothArr(r,sm):r; };
    const a1=prep(grid(R,f,0)), a2=ov?prep(grid(ov.R,f,offMs)):null;
    const has1=a1.some(v=>v!=null), has2=!!a2&&a2.some(v=>v!=null);
    if(!has1&&!has2) return;
    const color=cssVar(col);
    const el=document.createElement('div'); el.className='chartbox';
    el.innerHTML='<h3><span class="t"></span><span class="ro"></span></h3><canvas></canvas>'+(ov?'<div class="lg"><i style="border-color:'+color+'"></i><span class="la"></span><i class="b"></i><span class="lb"></span></div>':'');
    el.querySelector('.t').textContent=title;
    if(ov){ el.querySelector('.la').textContent=current.opts.title||'Datei 1'; el.querySelector('.lb').textContent=ov.name; }
    box.appendChild(el);
    sumDraws.push(makeChart(el,{arr:a1,color},has2?{arr:a2,color:'#e8edf3'}:null,{unit,dec,ranged}));
  });
}
function renderCompare(){
  const el=$('ovCompare'), ov=current.ov;
  if(!ov){ el.innerHTML=''; return; }
  const A=current.R, B=ov.R, km=r=>nf(r.dist!=null?r.dist/1000:null,2);
  const rows=[['Dauer',tlabel(A.timer),tlabel(B.timer)],['Distanz (km)',km(A),km(B)],['Kalorien (kcal)',nf(A.calories),nf(B.calories)],
    ['Ø HF (bpm)',nf(A.avgHr),nf(B.avgHr)],['Max. HF (bpm)',nf(A.maxHr),nf(B.maxHr)],
    ['Ø Leistung (W)',nf(A.avgPower),nf(B.avgPower)],['Max. Leistung (W)',nf(A.maxPower),nf(B.maxPower)],
    ['Ø Trittfrequenz (rpm)',nf(A.avgCad),nf(B.avgCad)],['Max. Geschwindigkeit (km/h)',nf(A.maxSpeed,1),nf(B.maxSpeed,1)]];
  el.innerHTML='<table class="cmp"><thead><tr><th></th><th>'+esc(current.opts.title||'Datei 1')+'</th><th>'+esc(ov.name)+'</th></tr></thead><tbody>'+
    rows.map(r=>'<tr><td>'+r[0]+'</td><td>'+r[1]+'</td><td>'+r[2]+'</td></tr>').join('')+'</tbody></table>';
}

/* ---------- Zweite Datei überlagern / zusammenführen ---------- */
function updateOvUi(){
  const on=!!(current&&current.ov);
  ['ovOffsetLbl','ovSliderLbl','btnAlignStart','btnAlignAuto','btnOvClear','mergeOut','ovCompare'].forEach(id=>{ $(id).hidden=!on; });
  if(on){ $('inOffset').value=current.ov.offset; $('rngOffset').value=Math.max(-600,Math.min(600,current.ov.offset)); }
  else{ $('ovInfo').textContent=''; $('ovInfo').className='muted'; }
}
function ovMsg(t,err){ $('ovInfo').textContent=t; $('ovInfo').className='muted'+(err?' err':''); }
async function decodeFile(file){
  const buf=await file.arrayBuffer(), b=new Uint8Array(buf);
  const isFit=b.length>12 && String.fromCharCode(b[8],b[9],b[10],b[11])==='.FIT';
  const act=isFit ? decodeFIT(buf) : decodeTCX(new TextDecoder().decode(buf));
  act.raw={kind:isFit?'fit':'tcx',bytes:b,name:file.name}; return act;
}
async function loadOverlay(file){
  if(!current||!current.R) return;
  try{
    const actB=await decodeFile(file), RB=analyzeActivity(actB), A=current.R;
    const overlap=Math.min(A.t0+(A.N-1)*1000, RB.t0+(RB.N-1)*1000)-Math.max(A.t0,RB.t0);
    let off=0, info;
    if(overlap<=0){ off=Math.round((A.t0-RB.t0)/1000); info='Die Zeitstempel überlappen nicht (Uhr falsch gestellt?). Die Starts wurden angeglichen (Versatz '+off+' s). Feinabgleich über den Versatz.'; }
    else info='Zeitstempel überlappen '+tlabel(overlap/1000)+', Versatz 0 s (gleiche Uhrzeit). Für den Feinabgleich den Versatz anpassen.';
    current.ov={act:actB,name:file.name,offset:off,R:RB};
    updateOvUi(); ovMsg(info,false); renderCharts(A); renderCompare();
  }catch(e){ ovMsg('Zweite Datei konnte nicht gelesen werden: '+e.message,true); }
}
let ovRaf=0;
function setOffset(v){
  if(!current||!current.ov) return;
  current.ov.offset=Math.round(+v||0);
  $('inOffset').value=current.ov.offset; $('rngOffset').value=Math.max(-600,Math.min(600,current.ov.offset));
  cancelAnimationFrame(ovRaf); ovRaf=requestAnimationFrame(()=>renderCharts(current.R));
}
function autoAlign(){
  const A=current.R, B=current.ov.R, base=Math.round((A.t0-B.t0)/1000);
  for(const f of ['hr','power','cad','speed']){
    const a=A.A[f], b=B.A[f];
    if(!a.some(v=>v!=null) || !b.some(v=>v!=null)) continue;
    const sa=smoothArr(a,5), sb=smoothArr(b,5);
    let best=null;
    for(let o=-300;o<=300;o++){                         // B-Zeit + o  ->  B-Index j = i + base - o
      let n=0,sx=0,sy=0,sxx=0,syy=0,sxy=0;
      for(let i=0;i<sa.length;i++){
        const j=i+base-o; if(j<0||j>=sb.length) continue;
        const x=sa[i], y=sb[j]; if(x==null||y==null) continue;
        n++; sx+=x; sy+=y; sxx+=x*x; syy+=y*y; sxy+=x*y;
      }
      if(n<60) continue;
      const den=Math.sqrt((n*sxx-sx*sx)*(n*syy-sy*sy)); if(!(den>0)) continue;
      const r=(n*sxy-sx*sy)/den;
      if(!best||r>best.r) best={o,r};
    }
    if(best && best.r>0.5){ setOffset(best.o); ovMsg('Automatisch ausgerichtet über '+({hr:'Herzfrequenz',power:'Leistung',cad:'Trittfrequenz',speed:'Geschwindigkeit'}[f])+': Versatz '+best.o+' s (Korrelation '+nf(best.r,2)+').',false); return; }
  }
  ovMsg('Keine gemeinsame Messgröße mit eindeutiger Übereinstimmung gefunden. Versatz bitte von Hand einstellen (typisch: wenige Sekunden).',true);
}
function mergedSamples(){
  const A=current.R, B=current.ov.R, off=current.ov.offset*1000, prefHr=$('chkPrefHr').checked;
  const sh=Math.round((B.t0+off-A.t0)/1000);            // Index in A  =  Index in B + sh
  const bAt=(f,k)=>{ const j=k-sh; return (j>=0&&j<B.N)?B.A[f][j]:null; };
  let d0=null; const out=[];
  for(let k=0;k<A.N;k++){
    const a=f=>A.A[f][k];
    if(['power','hr','cad','speed','dist'].every(f=>a(f)==null)) continue;   // Pause
    const hrB=bAt('hr',k);
    const hr=(prefHr&&hrB!=null&&hrB>0)?hrB:(a('hr')!=null?a('hr'):hrB);
    const dist=a('dist'); if(dist!=null&&d0==null) d0=dist;
    out.push({ts:A.t0+k*1000, power:a('power')!=null?a('power'):bAt('power',k), hr:hr,
              cad:a('cad')!=null?a('cad'):bAt('cad',k), speed:a('speed'), res:a('res'),
              dist:dist!=null?dist-d0:null});
  }
  return out;
}
function exportMerged(kind){
  const m=mergedSamples();
  if(m.length<10){ ovMsg('Zu wenige gemeinsame Datenpunkte zum Zusammenführen.',true); return; }
  const saved={startTime:state.startTime,samples:state.samples,elapsed:state.elapsed,dist:state.dist,work:state.work};
  try{
    let lastD=0; m.forEach(x=>{ if(x.dist!=null) lastD=x.dist; });
    state.startTime=m[0].ts; state.samples=m; state.elapsed=m.length; state.dist=lastD;
    state.work=m.reduce((t,x)=>t+(x.power||0),0);
    const name='yesoul_merged_'+stamp();
    if(kind==='fit') download(name+'.fit',buildFIT(),'application/octet-stream');
    else download(name+'.tcx',buildTCX(),'application/vnd.garmin.tcx+xml');
  }finally{ Object.assign(state,saved); }
}

function showSummary(act, opts){
  current={act, opts:opts||{}};
  const hasExp=!!current.opts.exp;
  $('btnDlFit').style.display=hasExp?'':'none'; $('btnDlTcx').style.display=hasExp?'':'none';
  $('summary').hidden=false; syncScrollLock(); $('summary').scrollTop=0;
  updateOvUi();
  try{ renderSummary(); }catch(e){ $('summary').hidden=true; syncScrollLock(); current=null; throw e; }
  pendingExport=hasExp;
}
function closeSummary(){
  if(pendingExport && !confirm('Diese Einheit wurde noch nicht heruntergeladen. Trotzdem schließen?')) return;
  pendingExport=false; $('summary').hidden=true; syncScrollLock();
}
function markSaved(){ pendingExport=false; try{ localStorage.removeItem('yesoul_backup'); }catch(e){} }

function liveActivity(){
  return {samples:state.samples.map(x=>({t:x.ts, power:x.power, hr:x.hr, cad:x.cad, speed:x.speed, dist:x.dist, res:x.res, alt:null})),
          meta:{calories:Math.round(state.work/1000), dist:state.dist, laps:(state.laps||[]).map(l=>Object.assign({},l))}};
}

/* ---------- Datei öffnen ---------- */
async function openFile(file){
  try{
    const act=await decodeFile(file);
    showSummary(act,{title:file.name});
    msg('');
  }catch(e){ msg('Datei konnte nicht gelesen werden: '+e.message,true); }
}

/* ---------- Events ---------- */
$('btnOpen').onclick=()=>$('fileIn').click();
$('fileIn').onchange=e=>{ const f=e.target.files[0]; if(f) openFile(f); e.target.value=''; };
window.addEventListener('dragover',e=>e.preventDefault());
window.addEventListener('drop',e=>{ e.preventDefault(); const f=e.dataTransfer&&e.dataTransfer.files[0]; if(!f) return; if(!$('summary').hidden && current) loadOverlay(f); else openFile(f); });
$('btnOverlay').onclick=()=>$('fileIn2').click();
$('fileIn2').onchange=e=>{ const f=e.target.files[0]; if(f) loadOverlay(f); e.target.value=''; };
$('inOffset').oninput=()=>setOffset($('inOffset').value);
$('rngOffset').oninput=()=>setOffset($('rngOffset').value);
$('btnAlignStart').onclick=()=>{ setOffset(Math.round((current.R.t0-current.ov.R.t0)/1000)); ovMsg('Starts angeglichen.',false); };
$('btnAlignAuto').onclick=autoAlign;
$('btnOvClear').onclick=()=>{ current.ov=null; updateOvUi(); renderCharts(current.R); renderCompare(); };
$('btnMergeFit').onclick=()=>exportMerged('fit');
$('btnMergeTcx').onclick=()=>exportMerged('tcx');
$('btnSumClose').onclick=closeSummary;
$('summary').addEventListener('click',e=>{ if(e.target===$('summary')) closeSummary(); });
document.addEventListener('keydown',e=>{ if(e.key==='Escape' && !$('summary').hidden) closeSummary(); });
$('btnDlFit').onclick=()=>{ const x=current.opts.exp; download(x.name+'.fit',x.fit,'application/octet-stream'); markSaved(); };
$('btnDlTcx').onclick=()=>{ const x=current.opts.exp; download(x.name+'.tcx',x.tcx,'application/vnd.garmin.tcx+xml'); markSaved(); };
window.addEventListener('profilechange',()=>{ if(current && !$('summary').hidden) renderSummary(); });
window.addEventListener('resize',()=>{ if(!$('summary').hidden) sumDraws.forEach(d=>d()); });
window.addEventListener('beforeunload',e=>{ if(pendingExport){ e.preventDefault(); e.returnValue=''; } });
