"use strict";
/* ============================================================
   Trainingsprogramme: Vorlagen, Editor, Ablauf, Band, Runden
   Der Widerstand wird weiterhin manuell am Bike eingestellt.
   ============================================================ */
const seg=(name,min,hrZ,pw,cad)=>({name,dur:Math.round(min*60),hrZ,pw,cad:cad||null});
function blocks(T,wu,cd,hard,rec,label){
  const out=[seg('Aufwärmen',wu,[1,2],[0,75])];
  const n=Math.max(1,Math.floor((T-wu-cd+rec.min)/(hard.min+rec.min)));
  for(let i=1;i<=n;i++){
    out.push(Object.assign(seg(label+' '+i,hard.min,hard.hrZ,hard.pw,hard.cad)));
    if(i<n) out.push(seg('Pause',rec.min,[1,2],[0,60]));
  }
  const used=out.reduce((a,x)=>a+x.dur/60,0);
  out.push(seg('Ausklingen',Math.max(cd,T-used),[1,1],[0,60]));
  return out;
}
function mkSteady(T,name,hrZ,pw){
  const wu=Math.max(5,Math.min(10,Math.round(T/6))), cd=wu;
  return [seg('Aufwärmen',wu,[1,1],[0,60]), seg(name,T-wu-cd,hrZ,pw), seg('Ausklingen',cd,[1,1],[0,60])];
}
function pyramid(T){
  const out=[seg('Aufwärmen',Math.max(5,Math.round(T/6)),[1,2],[0,75])]; const wu=out[0].dur/60, cd=wu;
  const steps=[1,2,3,4,3,2,1]; let left=T-wu-cd, i=0;
  while(left>=2){ const m=steps[i%steps.length]; if(left<m*2) break; out.push(seg('Stufe '+m+' min',m,[4,5],[91,120])); out.push(seg('Pause',m,[1,2],[0,60])); left-=m*2; i++; }
  const used=out.reduce((a,x)=>a+x.dur/60,0); out.push(seg('Ausklingen',T-used,[1,1],[0,60])); return out;
}
function thirty(T){
  const wu=Math.max(5,Math.round(T/6)), out=[seg('Aufwärmen',wu,[1,2],[0,75])]; let left=T-wu*2;
  let set=1;
  while(left>=10){ out.push(seg('Satz '+set+' hart',0.5,[4,5],[120,150])); out.push(seg('Satz '+set+' locker',0.5,[1,2],[0,60]));
    out.push(seg('Satz '+set+' hart',0.5,[4,5],[120,150])); out.push(seg('Satz '+set+' locker',0.5,[1,2],[0,60]));
    left-=2; if(left>=10 && (set%5===0)){ out.push(seg('Satzpause',4,[1,2],[0,60])); left-=4; } if(out.length>200) break; set++; if(left<2) break; }
  const used=out.reduce((a,x)=>a+x.dur/60,0); out.push(seg('Ausklingen',Math.max(wu,T-used),[1,1],[0,60])); return out;
}
const TEMPLATES=[
  {id:'ausdauer',name:'Ausdauer (Grundlage, Z2)',durs:[30,45,60,90],build:T=>mkSteady(T,'Grundlage Z2',[2,2],[56,75])},
  {id:'tempo',name:'Tempo (Z3)',durs:[30,45,60,90],build:T=>mkSteady(T,'Tempo Z3',[3,3],[76,90])},
  {id:'sweet',name:'Sweet Spot / Schwelle (10-Min-Blöcke)',durs:[45,60,90],build:T=>blocks(T,Math.max(8,Math.round(T/8)),5,{min:10,hrZ:[3,4],pw:[88,100]},{min:3},'Block')},
  {id:'vo2',name:'Intervalle 4×4 (VO₂max)',durs:[45,60,90],build:T=>blocks(T,10,5,{min:4,hrZ:[4,5],pw:[106,120]},{min:3},'Intervall')},
  {id:'thirty',name:'30/30-Intervalle',durs:[30,45,60],build:thirty},
  {id:'pyr',name:'Pyramide (1-2-3-4-3-2-1 min)',durs:[45,60,90],build:pyramid},
  {id:'regen',name:'Regeneration (Z1)',durs:[30,45,60],build:T=>[seg('Locker Z1',T,[1,1],[0,60])]}
];
/* eigene Programme */
function loadCustom(){ try{ return JSON.parse(localStorage.getItem('yesoul_programs')||'[]'); }catch(e){ return []; } }
function saveCustom(a){ try{ localStorage.setItem('yesoul_programs',JSON.stringify(a)); }catch(e){} }

/* Ziele aus aktuellem Profil auflösen */
function resolveTarget(sg){
  const o={hr:null,pw:null,cad:sg.cad};
  const ht=zoneTable('hr');
  if(sg.hrZ){ const a=Math.max(1,sg.hrZ[0]), b=Math.min(ht.length,sg.hrZ[1]); o.hr=[a===1?0:ht[a-1].lo+1, ht[b-1].hi]; }
  if(sg.pw && profile.ftp>0) o.pw=[Math.round(sg.pw[0]/100*profile.ftp), Math.round(sg.pw[1]/100*profile.ftp)];
  return o;
}

/* ---------- Ablauf ---------- */
let prog=null; // {name,segs,start,idx,done,armed}
const progActive=()=>!!(prog && !prog.armed && !prog.done);
const progTotal=p=>p.segs.reduce((a,s)=>a+s.dur,0);
function segAt(p,e){ let t=0; for(let i=0;i<p.segs.length;i++){ if(e<t+p.segs[i].dur) return {i,off:e-t,left:t+p.segs[i].dur-e}; t+=p.segs[i].dur; } return null; }
function progTargetAt(elapsed){
  if(!prog||prog.armed||prog.done) return null;
  const r=segAt(prog,elapsed-prog.start); if(!r) return null;
  const t=resolveTarget(prog.segs[r.i]); return {hr:t.hr,pw:t.pw};
}
function selectProgram(name,segs){
  prog={name,segs,start:0,idx:-1,done:false,armed:true};
  if(state.started) beginProg();
  refreshProgUi(); $('progLabel').textContent='Programm: '+name+(state.started?'':' (startet mit dem Training)');
}
function clearProgram(){ prog=null; $('progLabel').textContent='kein Programm'; refreshProgUi(); }
function beginProg(){
  prog.armed=false; prog.start=state.elapsed; prog.idx=-1;
  if(state.elapsed<=5){ prog.start=0; }
  enterSeg(0,true);
}
function enterSeg(i,first){
  const s=prog.segs[i], tg=resolveTarget(s); prog.idx=i;
  const lap={ts:Date.now(),name:s.name,tgt:{hr:tg.hr,pw:tg.pw}};
  if(first && state.elapsed<=5 && state.laps.length){ lap.ts=state.laps[0].ts; state.laps[0]=lap; }
  else state.laps.push(lap);
  if(!first){ beep(1000,0.35,0.22); }
  const parts=[]; if(tg.hr) parts.push('Herzfrequenz '+tg.hr[0]+' bis '+tg.hr[1]); if(tg.pw) parts.push('Leistung '+tg.pw[0]+' bis '+tg.pw[1]+' Watt');
  speak(s.name+'. '+(Math.round(s.dur/60)>=1?Math.round(s.dur/60)+' Minuten. ':s.dur+' Sekunden. ')+parts.join(', '));
}
function progTick(){
  if(!prog){ return; }
  if(prog.armed){ if(state.started) beginProg(); else return; }
  if(prog.done||!state.started) { updateBand(); return; }
  const r=segAt(prog,state.elapsed-prog.start);
  if(!r){ prog.done=true; beep(1200,0.2); setTimeout(()=>beep(1200,0.2),250); setTimeout(()=>beep(1500,0.4),500); speak('Programm beendet'); updateBand(); return; }
  if(r.i!==prog.idx) enterSeg(r.i,false);
  else if(state.running && r.left<=3 && r.left>=1 && r.i<prog.segs.length-1) beep(660,0.1,0.15);
  updateBand();
}
tickHooks.push(progTick);
function skipSeg(){
  if(!progActive()) return;
  const r=segAt(prog,state.elapsed-prog.start); if(!r) return;
  prog.start-=r.left; // Segment endet jetzt
  progTick();
}

/* ---------- Band ---------- */
const band=document.createElement('div'); band.className='progBand'; band.id='progBand'; band.hidden=true;
band.innerHTML='<div class="pbTop"><span class="pbSeg"></span><span class="pbLeft"></span><span class="pbTgt"></span><span class="pbFb"></span><button class="pbSkip" title="Abschnitt überspringen">⏭</button></div><div class="pbTl"></div><div class="pbNext"></div>';
$('stage').appendChild(band);
band.querySelector('.pbSkip').onclick=skipSeg;
const mmss=s=>String(Math.floor(s/60)).padStart(2,'0')+':'+String(s%60).padStart(2,'0');
const intensityCol=s=>{ const z=s.hrZ?s.hrZ[1]:1; return HR_COL[Math.min(4,z-1)]; };
function updateBand(){
  const show=!!prog && !prog.armed;
  $('stage').classList.toggle('hasProg',show); band.hidden=!show; if(!show) return;
  const tot=progTotal(prog);
  if(prog.done){ band.querySelector('.pbSeg').textContent='✔ Programm beendet'; band.querySelector('.pbLeft').textContent=''; band.querySelector('.pbTgt').textContent=''; band.querySelector('.pbFb').textContent=''; band.querySelector('.pbNext').textContent=''; return; }
  const rel=Math.max(0,state.elapsed-prog.start), r=segAt(prog,rel); if(!r) return;
  const s=prog.segs[r.i], tg=resolveTarget(s);
  band.querySelector('.pbSeg').textContent=(r.i+1)+'/'+prog.segs.length+' · '+s.name;
  band.querySelector('.pbLeft').textContent=mmss(r.left);
  const tp=[]; if(tg.hr) tp.push('HF '+(tg.hr[0]||'≤')+(tg.hr[0]?'–':' ')+tg.hr[1]); if(tg.pw) tp.push(tg.pw[0]+'–'+tg.pw[1]+' W'); if(tg.cad) tp.push(tg.cad[0]+'–'+tg.cad[1]+' rpm');
  band.querySelector('.pbTgt').textContent=tp.join(' · ');
  const fb=[], chk=(lbl,v,rg)=>{ if(v==null||!rg) return; const lo=rg[0]||0; fb.push('<span class="'+(v<lo-2?'lo':v>rg[1]+2?'hi':'ok')+'">'+lbl+' '+(v<lo-2?'▲ höher':v>rg[1]+2?'▼ niedriger':'✓')+'</span>'); };
  chk('HF',liveAvg('hr',5),tg.hr); chk('Leistung',liveAvg('power',5),tg.pw);
  band.querySelector('.pbFb').innerHTML=fb.join(' ');
  const tl=band.querySelector('.pbTl');
  if(!tl.childElementCount || tl.dataset.n!==String(prog.segs.length)+prog.name){
    tl.dataset.n=String(prog.segs.length)+prog.name;
    tl.innerHTML=prog.segs.map(x=>'<i style="flex:'+x.dur+';background:'+intensityCol(x)+'"></i>').join('')+'<b></b>';
  }
  tl.querySelector('b').style.left=(rel/tot*100).toFixed(2)+'%';
  const nx=prog.segs[r.i+1];
  band.querySelector('.pbNext').textContent=nx?'Danach: '+nx.name+' ('+mmss(nx.dur)+')':'Letzter Abschnitt';
}
function refreshProgUi(){ updateBand(); }

/* ---------- Auswahl-Dialog ---------- */
let pgSel=null, pgDur=45;
function tlHtml(segs){ return '<div class="pbTl static">'+segs.map(x=>'<i title="'+x.name+' '+mmss(x.dur)+'" style="flex:'+x.dur+';background:'+intensityCol(x)+'"></i>').join('')+'</div>'; }
function describe(segs){
  const rows=segs.map(s=>{ const t=resolveTarget(s); return '<tr><td>'+s.name+'</td><td>'+mmss(s.dur)+'</td><td>'+(t.hr?(t.hr[0]||'≤')+(t.hr[0]?'–':' ')+t.hr[1]+' bpm':'–')+'</td><td>'+(t.pw?t.pw[0]+'–'+t.pw[1]+' W':(s.pw?'FTP fehlt':'–'))+'</td></tr>'; });
  // gleiche Folgen zusammenfassen wäre schön, hier kompakt: max. 40 Zeilen
  return '<table class="cmp"><tr><th>Abschnitt</th><th>Dauer</th><th>HF</th><th>Leistung</th></tr>'+rows.slice(0,40).join('')+(rows.length>40?'<tr><td colspan="4">… '+(rows.length-40)+' weitere</td></tr>':'')+'</table>';
}
function buildPgList(){
  const box=$('pgList'); box.innerHTML='';
  const items=TEMPLATES.map(t=>({k:'t:'+t.id,name:t.name,durs:t.durs,build:t.build}));
  loadCustom().forEach((c,i)=>items.push({k:'c:'+i,name:'★ '+c.name,custom:i,build:()=>c.segs}));
  items.forEach(it=>{
    const b=document.createElement('button'); b.className='pgItem'+(pgSel&&pgSel.k===it.k?' on':''); b.textContent=it.name;
    b.onclick=()=>{ pgSel=it; if(it.durs&&!it.durs.includes(pgDur)) pgDur=it.durs.includes(60)?60:it.durs[0]; buildPgList(); buildPgDetail(); }; box.appendChild(b);
  });
}
function currentSegs(){ return pgSel?(pgSel.custom!=null?loadCustom()[pgSel.custom].segs:pgSel.build(pgDur)):null; }
function buildPgDetail(){
  const d=$('pgDetail'); if(!pgSel){ d.innerHTML='<div class="muted">Programm links wählen.</div>'; return; }
  const segs=currentSegs();
  let h='<h3>'+pgSel.name+'</h3>';
  if(pgSel.durs) h+='<div class="durs">'+pgSel.durs.map(x=>'<button class="dur'+(x===pgDur?' on':'')+'" data-d="'+x+'">'+x+' min</button>').join('')+'</div>';
  h+=tlHtml(segs)+'<div class="muted" style="margin:6px 0">Gesamt '+Math.round(progTotal({segs})/60)+' min · Ziele aus deinen Zonen'+(profile.ftp>0?'':' (ohne FTP nur HF-Ziele)')+'. Widerstand stellst du selbst am Bike ein.</div>';
  h+='<div class="btns"><button class="primary" id="pgGo">Programm wählen</button><button id="pgCopy">Als eigenes Programm bearbeiten</button>'+(pgSel.custom!=null?'<button id="pgDel" class="danger">Löschen</button>':'')+'</div>'+describe(segs);
  d.innerHTML=h;
  d.querySelectorAll('.dur').forEach(b=>b.onclick=()=>{ pgDur=+b.dataset.d; buildPgDetail(); });
  $('pgGo').onclick=()=>{ selectProgram(pgSel.name.replace('★ ','')+(pgSel.durs?' · '+pgDur+' min':''),JSON.parse(JSON.stringify(segs))); closeProg(); };
  $('pgCopy').onclick=()=>openEditor({name:pgSel.name.replace('★ ','')+' (eigen)',segs:JSON.parse(JSON.stringify(segs)),idx:pgSel.custom});
  if($('pgDel')) $('pgDel').onclick=()=>{ if(!confirm('Programm löschen?')) return; const a=loadCustom(); a.splice(pgSel.custom,1); saveCustom(a); pgSel=null; buildPgList(); buildPgDetail(); };
}
/* Editor */
function openEditor(p){
  const d=$('pgDetail'); let ed=p;
  const row=(s,i)=>'<tr data-i="'+i+'"><td><input class="e n" value="'+s.name.replace(/"/g,'')+'"></td><td><input class="e m" type="number" min="0.5" step="0.5" value="'+(s.dur/60)+'"></td>'+
    '<td><input class="e z1" type="number" min="1" max="5" value="'+(s.hrZ?s.hrZ[0]:'')+'"> – <input class="e z2" type="number" min="1" max="5" value="'+(s.hrZ?s.hrZ[1]:'')+'"></td>'+
    '<td><input class="e p1" type="number" min="0" value="'+(s.pw?s.pw[0]:'')+'"> – <input class="e p2" type="number" min="0" value="'+(s.pw?s.pw[1]:'')+'"></td><td><button class="x">✕</button></td></tr>';
  d.innerHTML='<h3>Eigenes Programm</h3><label class="muted">Name <input id="edName" type="text" value="'+ed.name.replace(/"/g,'')+'"></label>'+
    '<table class="cmp ed"><tr><th>Abschnitt</th><th>Min.</th><th>HF-Zone von–bis</th><th>% FTP von–bis</th><th></th></tr>'+ed.segs.map(row).join('')+'</table>'+
    '<div class="btns"><button id="edAdd">＋ Abschnitt</button><button id="edSave" class="primary">Speichern</button><button id="edCancel">Abbrechen</button></div>';
  const collect=()=>[...d.querySelectorAll('tr[data-i]')].map(tr=>{ const g=c=>tr.querySelector('.'+c).value;
    const z1=parseInt(g('z1')),z2=parseInt(g('z2')),p1=parseFloat(g('p1')),p2=parseFloat(g('p2'));
    return {name:g('n')||'Abschnitt',dur:Math.max(10,Math.round((parseFloat(g('m'))||1)*60)),hrZ:z1>0?[z1,Math.max(z1,z2||z1)]:null,pw:p2>0?[p1||0,p2]:null,cad:null}; });
  d.querySelectorAll('.x').forEach(b=>b.onclick=()=>{ ed.segs=collect(); ed.segs.splice(+b.closest('tr').dataset.i,1); ed.name=$('edName').value; openEditor(ed); });
  $('edAdd').onclick=()=>{ ed.segs=collect(); ed.segs.push(seg('Neu',5,[2,2],[56,75])); ed.name=$('edName').value; openEditor(ed); };
  $('edCancel').onclick=()=>buildPgDetail();
  $('edSave').onclick=()=>{ const a=loadCustom(), item={name:$('edName').value||'Eigenes Programm',segs:collect()}; if(ed.idx!=null) a[ed.idx]=item; else a.push(item); saveCustom(a); pgSel={k:'c:'+(ed.idx!=null?ed.idx:a.length-1),name:'★ '+item.name,custom:ed.idx!=null?ed.idx:a.length-1}; buildPgList(); buildPgDetail(); };
}
function openProg(){ buildPgList(); buildPgDetail(); $('progModal').hidden=false; syncScrollLock(); }
function closeProg(){ $('progModal').hidden=true; syncScrollLock(); }

/* ---------- Auswertung der Abschnitte (Zusammenfassung) ---------- */
function renderSegments(act){
  const H=$('segH'), box=$('sumSegs'); box.innerHTML=''; H.hidden=true;
  const laps=act.meta&&act.meta.laps; if(!laps||laps.length<2) return;
  const S=act.samples, last=S[S.length-1].t+1000;
  const rows=laps.map((l,i)=>{
    const a=l.ts, b=i+1<laps.length?laps[i+1].ts:last, sm=S.filter(x=>x.t>=a&&x.t<b); if(!sm.length) return null;
    const av=k=>{ const v=sm.map(x=>x[k]).filter(x=>x!=null); return v.length?v.reduce((p,q)=>p+q,0)/v.length:null; };
    const inR=(k,rg)=>{ if(!rg) return null; const v=sm.filter(x=>x[k]!=null); if(!v.length) return null; return v.filter(x=>x[k]>=(rg[0]||0)&&x[k]<=rg[1]).length/v.length*100; };
    return {l,n:sm.length,hr:av('hr'),pw:av('power'),cad:av('cad'),ihr:inR('hr',l.tgt&&l.tgt.hr),ipw:inR('power',l.tgt&&l.tgt.pw)};
  }).filter(Boolean);
  if(rows.length<2) return;
  const f=(v,d=0)=>v==null?'–':v.toFixed(d), rg=r=>r?((r[0]||'≤')+(r[0]?'–':' ')+r[1]):'';
  const pc=v=>v==null?'–':'<span class="'+(v>=70?'ok':v>=40?'mid':'lo')+'">'+Math.round(v)+' %</span>';
  const hasT=rows.some(r=>r.l.tgt);
  box.innerHTML='<table class="cmp"><tr><th>#</th><th>Abschnitt</th><th>Dauer</th>'+(hasT?'<th>Ziel HF</th><th>Ø HF</th><th>im Ziel</th><th>Ziel W</th><th>Ø W</th><th>im Ziel</th>':'<th>Ø HF</th><th>Ø W</th>')+'<th>Ø rpm</th></tr>'+
    rows.map((r,i)=>'<tr><td>'+(i+1)+'</td><td style="text-align:left">'+(r.l.name||'')+'</td><td>'+mmss(r.n)+'</td>'+
      (hasT?'<td>'+rg(r.l.tgt&&r.l.tgt.hr)+'</td><td>'+f(r.hr)+'</td><td>'+pc(r.ihr)+'</td><td>'+rg(r.l.tgt&&r.l.tgt.pw)+'</td><td>'+f(r.pw)+'</td><td>'+pc(r.ipw)+'</td>':'<td>'+f(r.hr)+'</td><td>'+f(r.pw)+'</td>')+
      '<td>'+f(r.cad)+'</td></tr>').join('')+'</table>';
  H.hidden=false;
}

/* ---------- Verdrahtung ---------- */
(function initProg(){
  if(settings.speech===undefined) settings.speech=false;
  $('btnProg').onclick=openProg; $('btnProgClose').onclick=closeProg;
  $('progModal').addEventListener('click',e=>{ if(e.target===$('progModal')) closeProg(); });
  $('btnProgClear').onclick=clearProgram;
  $('chkSpeech').checked=!!settings.speech;
  $('chkSpeech').onchange=()=>{ settings.speech=$('chkSpeech').checked; saveSettings(); if(settings.speech) speak('Ansagen aktiv'); };
  $('btnProgExport').onclick=()=>download('yesoul_programme.json',JSON.stringify(loadCustom(),null,1),'application/json');
  $('btnProgImport').onclick=()=>$('progFile').click();
  $('progFile').onchange=async e=>{ const f=e.target.files[0]; e.target.value=''; if(!f) return; try{ const a=JSON.parse(await f.text()); if(!Array.isArray(a)) throw 0; saveCustom(loadCustom().concat(a.filter(x=>x&&x.name&&Array.isArray(x.segs)))); buildPgList(); }catch(err){ alert('Datei nicht lesbar.'); } };
  window.addEventListener('profilechange',()=>{ if(!$('progModal').hidden) buildPgDetail(); });
})();
