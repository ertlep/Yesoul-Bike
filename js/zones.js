"use strict";
/* ============================================================
   Profil & Zonen: Schwellen, Editor, Live-Streifen
   ============================================================ */
const HR_COL=['#6c7a8d','#35c2ff','#7ddc6b','#ffb23f','#ff3b6b'];
const PW_COL=['#6c7a8d','#35c2ff','#7ddc6b','#c6e04b','#ffb23f','#ff6b35','#ff3b6b'];
const DEF_HR=[['Z1 Locker',138],['Z2 Grundlage',147],['Z3 Tempo',157],['Z4 Schwelle',166],['Z5 Maximal',191]];
const DEF_PW=[['Z1 Aktive Erholung',55],['Z2 Ausdauer',75],['Z3 Tempo',90],['Z4 Schwelle',105],['Z5 VO₂max',120],['Z6 Anaerob',150],['Z7 Sprint',250]];
const mkZones=a=>a.map(([n,max])=>({n,max}));

const profile=(()=>{
  let s={}; try{ s=JSON.parse(localStorage.getItem('yesoul_profile')||'{}'); }catch(e){}
  const ok=(z,len)=>Array.isArray(z)&&z.length===len&&z.every(x=>x&&Number.isFinite(x.max)&&typeof x.n==='string');
  return {ftp:Number(s.ftp)>0?Number(s.ftp):0, hrZones:ok(s.hrZones,5)?s.hrZones:mkZones(DEF_HR), pwZones:ok(s.pwZones,7)?s.pwZones:mkZones(DEF_PW)};
})();
function saveProfile(){ try{ localStorage.setItem('yesoul_profile',JSON.stringify(profile)); }catch(e){} window.dispatchEvent(new Event('profilechange')); }
const hrMax=()=>profile.hrZones[profile.hrZones.length-1].max;

/* Zonentabelle: [{i,n,lo,hi,col}] (lo = obere Grenze der Vorzone, Zone gilt für lo < Wert <= hi) */
function zoneTable(kind){
  if(kind==='hr'){ let prev=0; return profile.hrZones.map((z,i)=>{ const r={i,n:z.n,lo:prev,hi:z.max,col:HR_COL[i]}; prev=z.max; return r; }); }
  if(!(profile.ftp>0)) return null;
  let prev=0;
  return profile.pwZones.map((z,i)=>{ const hi=Math.round(z.max/100*profile.ftp); const r={i,n:z.n,lo:prev,hi,col:PW_COL[i]}; prev=hi; return r; });
}
function zoneIndex(kind,v){
  const t=zoneTable(kind); if(!t||v==null) return -1;
  for(const z of t){ if(v<=z.hi) return z.i; }
  return t.length-1;
}
const zoneShort=n=>n.replace(/^Z\d+\s*/,'');
function hexA(hex,a){ const n=parseInt(hex.slice(1),16); return 'rgba('+(n>>16)+','+((n>>8)&255)+','+(n&255)+','+a+')'; }
function syncScrollLock(){ document.body.style.overflow=document.querySelector('.modal:not([hidden])')?'hidden':''; }

/* gleitender Mittelwert über die letzten k Sekunden des Live-Puffers */
function liveAvg(key,k){
  const a=state.buf.slice(-k).map(x=>x[key]).filter(v=>v!=null);
  return a.length?a.reduce((p,q)=>p+q,0)/a.length:null;
}

/* ---------- Live-Streifen ---------- */
if(settings.zoneStrip===undefined) settings.zoneStrip=true;
let zsRefs={}, zsIdx={hr:null,pw:null};
function stripRange(kind,t){
  return kind==='hr' ? [Math.round(t[0].hi*0.7), t[t.length-1].hi] : [0, Math.round(t[t.length-2].hi*1.25)];
}
function buildStrip(){
  const el=$('zoneStrip'); el.innerHTML=''; zsRefs={}; zsIdx={hr:null,pw:null};
  el.hidden=!settings.zoneStrip;
  [['hr','HF','bpm'],['pw','Leistung','W']].forEach(([kind,lab,unit])=>{
    const t=zoneTable(kind); if(!t) return;
    const [mn,mx]=stripRange(kind,t);
    const segs=t.map(z=>{ const a=Math.max(z.lo,mn), b=Math.min(z.hi,mx); const w=(b-a)/(mx-mn)*100; return w>0?'<i style="width:'+w.toFixed(2)+'%;background:'+z.col+'"></i>':''; }).join('');
    const d=document.createElement('div'); d.className='zs';
    d.innerHTML='<span class="zk">'+lab+'</span><span class="zbadge">–</span><span class="zname"></span>'+
      '<span class="zbar">'+segs+'<b class="zmark"></b></span><span class="zdiff"><span class="dn"></span><span class="up"></span></span><span class="zval">–</span><small>'+unit+'</small>';
    el.appendChild(d);
    zsRefs[kind]={d,mn,mx,badge:d.querySelector('.zbadge'),name:d.querySelector('.zname'),mark:d.querySelector('.zmark'),
      up:d.querySelector('.up'),dn:d.querySelector('.dn'),val:d.querySelector('.zval')};
  });
  updateStrip();
}
function hystIndex(kind,v,t){
  let idx=zoneIndex(kind,v); const cur=zsIdx[kind];
  if(cur!=null && cur<t.length && idx!==cur){
    const h=kind==='hr'?2:5;
    if(idx>cur && v<=t[cur].hi+h) idx=cur;
    else if(idx<cur && v>t[cur].lo-h) idx=cur;
  }
  zsIdx[kind]=idx; return idx;
}
function updateStrip(){
  ['hr','pw'].forEach(kind=>{
    const r=zsRefs[kind]; if(!r) return;
    const t=zoneTable(kind); if(!t) return;
    const v=kind==='hr'?liveAvg('hr',3):liveAvg('power',5);
    if(v==null){ r.val.textContent='–'; r.badge.textContent='–'; r.badge.style.background='#3a4350'; r.name.textContent=''; r.up.textContent=''; r.dn.textContent=''; r.mark.style.left='0%'; return; }
    const idx=hystIndex(kind,v,t), z=t[idx], rv=Math.round(v);
    r.val.textContent=rv;
    r.badge.textContent='Z'+(idx+1); r.badge.style.background=z.col; r.name.textContent=zoneShort(z.n);
    r.up.textContent = idx<t.length-1 ? '▲ +'+Math.max(1,z.hi-rv+1)+' bis Z'+(idx+2) : '';
    r.dn.textContent = idx>0 ? '▼ −'+Math.max(1,rv-z.lo)+' bis Z'+idx : '';
    r.up.style.color = idx<t.length-1 ? t[idx+1].col : ''; r.dn.style.color = idx>0 ? t[idx-1].col : '';
    r.mark.style.left=(Math.max(0,Math.min(1,(v-r.mn)/(r.mx-r.mn)))*100).toFixed(1)+'%';
  });
}
tickHooks.push(updateStrip);

/* ---------- Editor ---------- */
function fixOrder(arr){ for(let j=1;j<arr.length;j++){ if(arr[j].max<=arr[j-1].max) arr[j].max=arr[j-1].max+1; } }
function buildZoneEditor(){
  [['hr','zedHr',profile.hrZones,HR_COL,'bpm'],['pw','zedPw',profile.pwZones,PW_COL,'% FTP']].forEach(([kind,id,arr,col,unit])=>{
    const box=$(id); box.innerHTML='';
    arr.forEach((z,i)=>{
      const row=document.createElement('div'); row.className='zed';
      row.innerHTML='<span class="sw"></span><input class="zn" type="text" maxlength="24"><label>bis <input class="zm" type="number" step="1"> '+unit+'</label><span class="zp"></span>';
      row.querySelector('.sw').style.background=col[i];
      const zn=row.querySelector('.zn'), zm=row.querySelector('.zm'); zn.value=z.n; zm.value=z.max;
      zn.onchange=()=>{ z.n=zn.value.trim()||z.n; saveProfile(); };
      zm.onchange=()=>{ z.max=Math.max(1,Math.round(+zm.value||z.max)); fixOrder(arr); saveProfile(); refreshZoneEditor(); };
      box.appendChild(row);
    });
  });
  $('inFtp').value=profile.ftp||'';
  refreshZoneEditor();
}
function refreshZoneEditor(){
  document.querySelectorAll('#zedHr .zed').forEach((row,i)=>{
    const a=profile.hrZones, prev=i?a[i-1].max:0;
    row.querySelector('.zm').value=a[i].max;
    row.querySelector('.zp').textContent=(i?(prev+1)+'–'+a[i].max:'≤ '+a[i].max)+' bpm · bis '+Math.round(a[i].max/hrMax()*100)+' % HFmax';
  });
  document.querySelectorAll('#zedPw .zed').forEach((row,i)=>{
    const a=profile.pwZones, prev=i?a[i-1].max:0;
    row.querySelector('.zm').value=a[i].max;
    row.querySelector('.zp').textContent=profile.ftp>0 ? (i?(Math.round(prev/100*profile.ftp)+1)+'–'+Math.round(a[i].max/100*profile.ftp):'≤ '+Math.round(a[i].max/100*profile.ftp))+' W' : 'FTP eintragen';
  });
}
function openZones(){ buildZoneEditor(); $('zonesModal').hidden=false; syncScrollLock(); }
function closeZones(){ $('zonesModal').hidden=true; syncScrollLock(); }

(function initZones(){
  $('btnZones').onclick=openZones; $('btnZones2').onclick=openZones; $('btnZonesClose').onclick=closeZones;
  $('zonesModal').addEventListener('click',e=>{ if(e.target===$('zonesModal')) closeZones(); });
  $('inFtp').onchange=()=>{ profile.ftp=Math.max(0,Math.min(900,parseInt($('inFtp').value)||0)); $('inFtp').value=profile.ftp||''; saveProfile(); refreshZoneEditor(); };
  $('btnZHrDef').onclick=()=>{ profile.hrZones=mkZones(DEF_HR); saveProfile(); buildZoneEditor(); };
  $('btnZPwDef').onclick=()=>{ profile.pwZones=mkZones(DEF_PW); saveProfile(); buildZoneEditor(); };
  $('chkStrip').checked=!!settings.zoneStrip;
  $('chkStrip').onchange=()=>{ settings.zoneStrip=$('chkStrip').checked; saveSettings(); $('zoneStrip').hidden=!settings.zoneStrip; };
  window.addEventListener('profilechange',()=>{ buildStrip(); });
  buildStrip();
})();
