"use strict";
/* ============================================================
   Verlauf: Einheiten in IndexedDB, Wochen-Trends, Backup
   ============================================================ */
const DB_NAME='yesoul-dashboard', STORE='sessions';
let dbP=null;
function db(){
  if(!dbP) dbP=new Promise((res,rej)=>{
    const r=indexedDB.open(DB_NAME,1);
    r.onupgradeneeded=()=>r.result.createObjectStore(STORE,{keyPath:'id'});
    r.onsuccess=()=>res(r.result); r.onerror=()=>rej(r.error);
  });
  return dbP;
}
const tx=async(mode,fn)=>{ const d=await db(); return new Promise((res,rej)=>{ const t=d.transaction(STORE,mode), o=fn(t.objectStore(STORE)); t.oncomplete=()=>res(o&&o.result); t.onerror=()=>rej(t.error); }); };
const hAll=()=>tx('readonly',s=>s.getAll());
const hPut=x=>tx('readwrite',s=>s.put(x));
const hDel=id=>tx('readwrite',s=>s.delete(id));

function summarize(act){
  const R=analyzeActivity(act);
  return {id:R.t0, sum:{dur:R.timer,dist:R.dist,kcal:R.calories,avgHr:R.avgHr,maxHr:R.maxHr,avgP:R.avgPower,np:R.np,work:R.work,avgCad:R.avgCad,zones:R.zones,hrSecs:R.hrSecs,tss:R.tss}};
}
async function historySave(act,exp,title){
  try{
    const s=summarize(act);
    const rec={id:s.id,title:title||(exp?exp.name:act.raw&&act.raw.name)||'Einheit',program:(typeof prog!=='undefined'&&prog&&exp)?prog.name:null,
      kind:exp?'fit':act.raw.kind, bytes:exp?exp.fit:act.raw.bytes, meta:{laps:(act.meta&&act.meta.laps)||[]}, sum:s.sum, saved:Date.now()};
    await hPut(rec);
    try{ if(navigator.storage&&navigator.storage.persist) navigator.storage.persist(); }catch(e){}
    msg('Im Verlauf gespeichert.'); setTimeout(()=>{ if($('msg').textContent==='Im Verlauf gespeichert.') msg(''); },4000);
    return true;
  }catch(e){ console.warn('Verlauf:',e); msg('Verlauf konnte nicht gespeichert werden: '+e.message,true); return false; }
}

/* ---------- Anzeige ---------- */
const WK=7*86400000;
const weekStart=t=>{ const d=new Date(t); d.setHours(0,0,0,0); d.setDate(d.getDate()-((d.getDay()+6)%7)); return d.getTime(); };
const METR={
  dur:{l:'Dauer (h)',f:s=>s.dur/3600,d:1},
  dist:{l:'Distanz (km)',f:s=>(s.dist||0)/1000,d:0},
  work:{l:'Arbeit (kJ)',f:s=>s.work||0,d:0},
  tss:{l:'TSS®',f:s=>s.tss||0,d:0},
  hr:{l:'Ø Herzfrequenz (bpm)',f:null,d:0},
  pw:{l:'Ø Leistung (W)',f:null,d:0},
  zones:{l:'Zeit in HF-Zonen (min)',f:null,d:0}
};
let hData=[];
function weekAgg(){
  const cur=weekStart(Date.now()), weeks=[];
  for(let i=11;i>=0;i--) weeks.push({t:cur-i*WK,items:[]});
  hData.forEach(x=>{ const w=weeks.find(w=>x.id>=w.t&&x.id<w.t+WK); if(w) w.items.push(x.sum); });
  return weeks;
}
function metricVal(k,items){
  if(!items.length) return 0;
  if(k==='hr'||k==='pw'){ const key=k==='hr'?'avgHr':'avgP'; let a=0,w=0; items.forEach(s=>{ if(s[key]!=null){ a+=s[key]*s.dur; w+=s.dur; } }); return w?a/w:0; }
  return items.reduce((a,s)=>a+METR[k].f(s),0);
}
function drawHist(){
  const cv=$('histChart'), w=cv.clientWidth, h=cv.clientHeight; if(!w) return;
  const dpr=window.devicePixelRatio||1; cv.width=w*dpr; cv.height=h*dpr; const c=cv.getContext('2d'); c.scale(dpr,dpr);
  const k=$('histMetric').value, weeks=weekAgg(), pad={l:44,r:8,t:10,b:24}, pw=w-pad.l-pad.r, ph=h-pad.t-pad.b, bw=pw/weeks.length;
  let vals, max;
  if(k==='zones'){ vals=weeks.map(wk=>{ const z=[0,0,0,0,0]; wk.items.forEach(s=>(s.zones||[]).forEach((v,i)=>z[i]+=v/60)); return z; }); max=Math.max(10,...vals.map(z=>z.reduce((a,b)=>a+b,0))); }
  else{ vals=weeks.map(wk=>metricVal(k,wk.items)); max=Math.max(1e-9,...vals); }
  max=niceMax(max);
  c.font='11px system-ui'; c.fillStyle='#8b97a7'; c.strokeStyle='#26303d';
  for(let i=0;i<=4;i++){ const y=pad.t+ph*i/4; c.beginPath(); c.moveTo(pad.l,y); c.lineTo(w-pad.r,y); c.stroke(); c.fillText((max*(1-i/4)).toFixed(max<10?1:0),4,y+4); }
  weeks.forEach((wk,i)=>{
    const x=pad.l+i*bw+bw*0.15, bww=bw*0.7, d=new Date(wk.t);
    if(k==='zones'){ let y=pad.t+ph; vals[i].forEach((v,zi)=>{ const hh=v/max*ph; c.fillStyle=HR_COL[zi]; c.fillRect(x,y-hh,bww,hh); y-=hh; }); }
    else{ const hh=vals[i]/max*ph; c.fillStyle='#ffd24a'; c.fillRect(x,pad.t+ph-hh,bww,hh); if(vals[i]>0){ c.fillStyle='#e8edf3'; c.textAlign='center'; c.fillText(vals[i].toFixed(METR[k].d),x+bww/2,pad.t+ph-hh-3); c.textAlign='left'; } }
    c.fillStyle='#8b97a7'; c.textAlign='center'; c.fillText(d.getDate()+'.'+(d.getMonth()+1)+'.',x+bww/2,h-6); c.textAlign='left';
  });
}
function niceMax(v){ const p=Math.pow(10,Math.floor(Math.log10(v))), n=v/p; return (n<=1?1:n<=2?2:n<=5?5:10)*p; }
function periodCards(){
  const now=new Date(), ws=weekStart(now), ms=new Date(now.getFullYear(),now.getMonth(),1).getTime();
  const agg=a=>{ const it=a.map(x=>x.sum); return {n:it.length,dur:it.reduce((t,s)=>t+s.dur,0),dist:it.reduce((t,s)=>t+(s.dist||0),0),tss:it.reduce((t,s)=>t+(s.tss||0),0)}; };
  const row=(l,a)=>'<div class="stat"><div class="l">'+l+'</div><div class="v">'+a.n+'<small>Einheiten</small></div><div class="muted">'+tlabel(a.dur)+' · '+nf(a.dist/1000,0)+' km'+(a.tss?' · TSS '+nf(a.tss):'')+'</div></div>';
  $('histCards').innerHTML=row('Diese Woche',agg(hData.filter(x=>x.id>=ws)))+row('Letzte Woche',agg(hData.filter(x=>x.id>=ws-WK&&x.id<ws)))+row('Dieser Monat',agg(hData.filter(x=>x.id>=ms)))+row('Gesamt',agg(hData));
}
async function openHist(){
  hData=(await hAll()).sort((a,b)=>b.id-a.id);
  $('histModal').hidden=false; syncScrollLock();
  periodCards(); drawHist(); buildHistList();
}
function buildHistList(){
  const f=(v,d=0)=>v==null?'–':nf(v,d);
  $('histList').innerHTML=hData.length?'<table class="cmp"><tr><th>Datum</th><th>Titel</th><th>Dauer</th><th>km</th><th>Ø HF</th><th>Ø W</th><th>TSS</th><th>Programm</th><th></th></tr>'+hData.map(x=>{ const s=x.sum;
    return '<tr><td>'+new Date(x.id).toLocaleString('de-DE',{day:'2-digit',month:'2-digit',year:'2-digit',hour:'2-digit',minute:'2-digit'})+'</td><td style="text-align:left">'+(x.title||'').replace(/[<>&]/g,'')+'</td><td>'+tlabel(s.dur)+'</td><td>'+f((s.dist||0)/1000,1)+'</td><td>'+f(s.avgHr)+'</td><td>'+f(s.avgP)+'</td><td>'+f(s.tss)+'</td><td>'+(x.program||'').replace(/[<>&]/g,'')+'</td><td><button data-o="'+x.id+'">Öffnen</button><button data-d="'+x.id+'" class="danger">✕</button></td></tr>'; }).join('')+'</table>':'<div class="muted">Noch keine Einheiten gespeichert.</div>';
  $('histList').querySelectorAll('[data-o]').forEach(b=>b.onclick=()=>openStored(+b.dataset.o));
  $('histList').querySelectorAll('[data-d]').forEach(b=>b.onclick=async()=>{ if(!confirm('Einheit aus dem Verlauf löschen?')) return; await hDel(+b.dataset.d); hData=hData.filter(x=>x.id!==+b.dataset.d); periodCards(); drawHist(); buildHistList(); });
}
function openStored(id){
  const x=hData.find(h=>h.id===id); if(!x) return;
  const b=x.bytes instanceof Uint8Array?x.bytes:new Uint8Array(x.bytes);
  const act=x.kind==='fit'?decodeFIT(b.buffer.slice(b.byteOffset,b.byteOffset+b.byteLength)):decodeTCX(new TextDecoder().decode(b));
  if(x.meta&&x.meta.laps&&x.meta.laps.length>1) act.meta.laps=x.meta.laps;
  act.raw={kind:x.kind,bytes:b,name:x.title,stored:true};
  $('histModal').hidden=true; showSummary(act,{title:x.title,fromHistory:true});
}
function closeHist(){ $('histModal').hidden=true; syncScrollLock(); }

/* ---------- Backup ---------- */
const b64=u=>{ let s=''; for(let i=0;i<u.length;i+=0x8000) s+=String.fromCharCode.apply(null,u.subarray(i,i+0x8000)); return btoa(s); };
const unb64=t=>Uint8Array.from(atob(t),c=>c.charCodeAt(0));
async function exportBackup(){
  const all=await hAll();
  const out={app:'yesoul-dashboard',version:1,exported:Date.now(),profile,programs:loadCustom(),sessions:all.map(x=>Object.assign({},x,{bytes:b64(x.bytes instanceof Uint8Array?x.bytes:new Uint8Array(x.bytes))}))};
  download('yesoul_backup_'+new Date().toISOString().slice(0,10)+'.json',JSON.stringify(out),'application/json');
}
async function importBackup(file){
  try{
    const d=JSON.parse(await file.text()); if(d.app!=='yesoul-dashboard') throw new Error('keine Backup-Datei');
    let n=0; for(const x of d.sessions||[]){ x.bytes=unb64(x.bytes); await hPut(x); n++; }
    if(d.programs&&d.programs.length){ const have=loadCustom().map(p=>p.name); saveCustom(loadCustom().concat(d.programs.filter(p=>!have.includes(p.name)))); }
    if(d.profile&&confirm('Profil (FTP, Zonen) aus dem Backup übernehmen?')){ Object.assign(profile,{ftp:d.profile.ftp,hrZones:d.profile.hrZones,pwZones:d.profile.pwZones}); saveProfile(); }
    alert(n+' Einheiten importiert.'); openHist();
  }catch(e){ alert('Backup konnte nicht gelesen werden: '+e.message); }
}

/* ---------- Verdrahtung ---------- */
(function initHist(){
  $('histMetric').innerHTML=Object.entries(METR).map(([k,m])=>'<option value="'+k+'">'+m.l+'</option>').join('');
  $('histMetric').onchange=drawHist;
  $('btnHist').onclick=openHist; $('btnHistClose').onclick=closeHist;
  $('histModal').addEventListener('click',e=>{ if(e.target===$('histModal')) closeHist(); });
  $('btnHistExport').onclick=exportBackup; $('btnHistImport').onclick=()=>$('histFile').click();
  $('histFile').onchange=e=>{ const f=e.target.files[0]; e.target.value=''; if(f) importBackup(f); };
  $('btnHistSave').onclick=async()=>{ if(!current) return; const a=current.act; const ok=await historySave(a,null,current.opts.title); if(ok) $('btnHistSave').hidden=true; };
  window.addEventListener('resize',()=>{ if(!$('histModal').hidden) drawHist(); });
  // Button nur für geöffnete Dateien, die noch nicht im Verlauf sind
  const orig=showSummary;
  window.showSummary=function(act,opts){ orig(act,opts); $('btnHistSave').hidden=!(act.raw&&!act.raw.stored&&!(opts&&opts.exp)); };
})();
