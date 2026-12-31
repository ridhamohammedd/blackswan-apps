// The hosted release catalogue is additive. No launcher, shell, or import of uploaded files here.
import {mkdirSync,readFileSync,writeFileSync,renameSync,rmSync,existsSync,createReadStream,statSync} from 'node:fs';
import {join} from 'node:path';
import {createPublicKey,verify,randomUUID} from 'node:crypto';
import {valid,compare,verifyBinary,verifyOffer,publicFrom,check,digest,MAX,eligible} from './trust.mjs';
export const permitted=s=>!!s&&!s.user.temporary&&(s.user.role==='owner'||(s.user.role==='admin'&&JSON.parse(s.user.cap).includes('updates')));
export function center({verifyFactor,matches,alertOwner,db,audit,esc,session,origin,layout,body,allowedAttempt}){
 const dir='releases/team-v1';
 mkdirSync(dir,{recursive:true,mode:0o700});
 db.exec(`CREATE TABLE IF NOT EXISTS desktop_operations(actor INTEGER,ref TEXT,kind TEXT,fingerprint TEXT,state TEXT,stamp INTEGER,PRIMARY KEY(actor,ref));
 CREATE TABLE IF NOT EXISTS desktop_builds(version TEXT PRIMARY KEY,sha TEXT UNIQUE,manifest TEXT,created INTEGER,author INTEGER);
 CREATE TABLE IF NOT EXISTS desktop_events(id INTEGER PRIMARY KEY,operation TEXT,version TEXT,stamp INTEGER,actor INTEGER,offer TEXT);
 CREATE TABLE IF NOT EXISTS desktop_fleet(device TEXT PRIMARY KEY,label TEXT,version TEXT,stage TEXT,target TEXT,seen INTEGER,stamp INTEGER);`);
 const one=(sql,...a)=>db.prepare(sql).get(...a),all=(sql,...a)=>db.prepare(sql).all(...a),run=(sql,...a)=>db.prepare(sql).run(...a);
 const key=()=>{
  const pem=readFileSync(process.env.BLACKSWAN_UPDATE_PUBLIC_KEY||'update-public.pem','utf8');
  check(pem.trimStart().startsWith('-----BEGIN PUBLIC KEY-----'),'Expected a public verification key');
  return createPublicKey(pem);
 };
 const path=sha=>{check(/^[0-9a-f]{64}$/.test(sha));return join(dir,sha+'.exe')};
 const latest=()=>one("SELECT * FROM desktop_events WHERE operation!='upload' ORDER BY id DESC LIMIT 1");
 const live=()=>JSON.parse(latest()?.offer||'null');
 const build=v=>one('SELECT * FROM desktop_builds WHERE version=?',v);
 const highest=()=>all("SELECT version FROM desktop_events WHERE operation='publish'").map(r=>r.version).sort(compare).at(-1);
 function tx(fn){db.exec('BEGIN IMMEDIATE');try{fn();db.exec('COMMIT')}catch(e){db.exec('ROLLBACK');throw e}}
 const emit=(s,op,v,m=null,ref)=>{
  if(ref)run("UPDATE desktop_operations SET state='accepted' WHERE actor=? AND ref=?",s.user.id,ref);
  run('INSERT INTO desktop_events(operation,version,stamp,actor,offer) VALUES(?,?,?,?,?)',op,v,Date.now(),s.user.id,m?JSON.stringify(m):null);
  alertOwner(s.user.id,'desktop-'+op,v);
 };
 const json=(res,code,data)=>res.writeHead(code,{'Content-Type':'application/json'}).end(JSON.stringify(data));
 function upload(s,file,meta,ref){
  const m=verifyBinary(file,key());
  check(m.version===meta.version,'Version must match the signed EXE');
  check(!build(m.version)&&!one('SELECT 1 FROM desktop_builds WHERE sha=?',m.sha256),'Version or file already exists');
  check(!highest()||compare(m.version,highest())>0,'Upload a newer version');
  check(typeof meta.notes==='string'&&meta.notes.trim()&&meta.notes.length<=500&&typeof meta.changes==='string'&&meta.changes.length<=4000&&typeof meta.mandatory==='boolean','Check release notes and changelog');
  Object.assign(m,{notes:meta.notes.trim(),changes:meta.changes.trim(),mandatory:meta.mandatory});
  const target=path(m.sha256),tmp=join(dir,randomUUID()+'.partial');
  try{
   writeFileSync(tmp,file,{mode:0o600,flag:'wx',flush:true});
   check(digest(readFileSync(tmp))===m.sha256);
   renameSync(tmp,target);
   tx(()=>{run('INSERT INTO desktop_builds VALUES(?,?,?,?,?)',m.version,m.sha256,JSON.stringify(m),Date.now(),s.user.id);emit(s,'upload',m.version,null,ref)});
  }finally{rmSync(tmp,{force:true})}
 }
 function change(s,op,data,ref){

  const v=data.get('version'),row=build(v),current=live(),high=highest();
  check(row&&String(latest()?.id||0)===data.get('revision'),'Release state changed. Refresh first.');
  if(op==='withdraw'){
   check(current?.version===v,'Only the published release can be withdrawn');
   return tx(()=>emit(s,op,v,null,ref));
  }
  const m=JSON.parse(row.manifest),pub=key();
  check(m.sha256===row.sha&&m.version===v&&verifyBinary(readFileSync(path(row.sha)),pub).sha256===row.sha,'Stored package failed integrity check');
  if(op==='rollback'){
   const from=current?.version||high;
   check(from&&compare(v,from)<0&&one("SELECT 1 FROM desktop_events WHERE operation='publish' AND version=?",v),'Select an earlier published version');
   m.rollback={from,signature:(data.get('approval')||'').trim()};m.mandatory=true;
  }else{
   check(op==='publish'&&(current?.version!==v||current.targets)&&(!high||compare(v,high)>=0),'Only the highest or a newer version can be published');
   if(data.get('scope')==='selected'){
    m.targets=[...new Set(data.getAll('target'))];
    check(m.targets.length>0&&m.targets.every(id=>compare(one('SELECT version FROM desktop_fleet WHERE device=?',id)?.version||'0.0.0','5.6.3')>=0),'Select registered devices running 5.6.3 or newer');
   }else check(data.get('scope')==='all','Choose a rollout scope');
   m.mandatory=data.get('mode')==='required';
  }
  verifyOffer(m,pub);tx(()=>emit(s,op,v,m,ref));
 }
 function feed(req,res,route){
  res.setHeader('Cache-Control','private, no-store');
  const m=live();
  if(m?.targets){
   const {'x-bs-device':device,'x-bs-stamp':stamp,'x-bs-proof':proof}=req.headers;
   if(!device||!proof||!m.targets.includes(digest(device))||!(Math.abs(Date.now()-Number(stamp))<120000)||
      !verify(null,Buffer.from('BlackSwan GET '+route+' '+stamp),publicFrom(device),Buffer.from(proof,'base64')))return res.writeHead(204).end();
   delete m.targets;
  }
  if(!m)return res.writeHead(204).end();
  verifyOffer(m,key());
  if(route==='/desktop-release/v2')return json(res,200,m);
  if(route!=='/desktop-release/v2/'+m.sha256+'.exe')return res.writeHead(404).end();
  const file=path(m.sha256);
  check(statSync(file).size===m.bytes);
  res.writeHead(200,{'Content-Type':'application/octet-stream','Content-Disposition':'attachment; filename="BlackSwanTeam.exe"','Content-Length':m.bytes});
  const stream=createReadStream(file);stream.on('error',()=>res.destroy());res.on('close',()=>stream.destroy());stream.pipe(res);
 }
 async function report(req,res){
  const f=await body(req,2048),raw=f.get('payload'),sig=f.get('signature');
  const {device,label,version,stage,target,stamp}=JSON.parse(raw);
  check(typeof label==='string'&&label.length<=64&&typeof device==='string'&&device.length===60&&valid(version)&&(!target||valid(target))&&Number.isSafeInteger(stamp)&&Math.abs(Date.now()-stamp)<600000);
  check(['ready','pending','installing','failed','downloading'].includes(stage));
  const pub=publicFrom(device);
  check(pub.asymmetricKeyType==='ed25519'&&verify(null,Buffer.from(raw),pub,Buffer.from(sig,'base64')));
  const id=digest(device);
  if(!one('SELECT 1 FROM desktop_fleet WHERE device=?',id))check(allowedAttempt('fleet-new',300));
  run('INSERT INTO desktop_fleet VALUES(?,?,?,?,?,?,?) ON CONFLICT(device) DO UPDATE SET label=excluded.label,version=excluded.version,stage=excluded.stage,target=excluded.target,seen=excluded.seen,stamp=excluded.stamp WHERE excluded.stamp>desktop_fleet.stamp',id,label,version,stage,target||'',Date.now(),stamp);
  return res.writeHead(204).end();
 }
 let busy=false;
 return async function routeUpdates(req,res,route,s){
  const get=req.method==='GET',op=route.slice(9);
  if(get&&route.startsWith('/desktop-release/v2')){
    try{return feed(req,res,route)}catch{return res.writeHead(503).end()}
  }
  if(req.method==='POST'&&route==='/desktop-report'){
   try{return await report(req,res)}catch{return res.writeHead(400).end()}
  }
  if(!permitted(s)){
   if(s)audit(s.user.id,'desktop-denied','',route);else if(allowedAttempt('desktop-denied',60))audit(null,'desktop-denied','','Unauthenticated request');
   return json(res,403,{error:'Update Center permission required'});
  }
  if(get&&route==='/updates.js')return res.writeHead(200,{'Content-Type':'text/javascript'}).end('('+updateUI.toString()+')()');
  if(get&&route==='/updates'){
   const published=live(),high=highest(),rev=latest()?.id||0;
   let trust=false;try{trust=key().asymmetricKeyType==='ed25519'}catch{}
   const builds=all('SELECT b.*,u.username FROM desktop_builds b LEFT JOIN users u ON u.id=b.author ORDER BY b.created DESC');
   const events=all('SELECT e.*,u.username FROM desktop_events e LEFT JOIN users u ON u.id=e.actor ORDER BY e.id DESC');
   const devices=all('SELECT * FROM desktop_fleet ORDER BY seen DESC');
   return res.writeHead(200,{'Content-Type':'text/html; charset=utf-8'}).end(layout('Update Center',page({published,high,rev,trust,builds,events,devices,esc,isOwner:s.user.role==='owner'}),s,'','updates'));
  }
  if(get&&route==='/updates/outcome'){
    const outcome=one('SELECT kind,state,stamp FROM desktop_operations WHERE actor=? AND ref=?',s.user.id,req.headers['x-operation-id']||'');
    return json(res,outcome?200:404,outcome||{state:'unknown'});
  }
  let held=false,claimed=false;
  const ref=req.headers['x-operation-id'];
  function begin(fingerprint){
   if(ref===undefined)return;
   check(/^[a-zA-Z0-9-]{16,80}$/.test(ref),'Invalid operation ID');
   const existing=one('SELECT * FROM desktop_operations WHERE actor=? AND ref=?',s.user.id,ref);
   if(existing){
    check(existing.kind===op&&existing.fingerprint===fingerprint,'Request content changed');
    if(existing.state==='accepted')return true;
    throw Error('Check previous operation before retrying.');
   }
   run("INSERT INTO desktop_operations VALUES(?,?,?,?,'pending',?)",s.user.id,ref,op,fingerprint,Date.now());claimed=true;
  }
  try{
   check(req.method==='POST'&&req.headers.origin===origin&&req.headers['x-csrf-token']===s.csrf,'Request verification failed');
   check(['upload','publish','withdraw','rollback'].includes(op));
   const reauth=()=>{const now=session(req);check(permitted(now)&&now.token===s.token&&now.csrf===s.csrf,'Authorization changed')};
   if(op==='upload'){
    check(!busy,'Another upload is in progress');
    check(req.headers['content-type']==='application/octet-stream'&&Number(req.headers['content-length'])<=MAX+32000,'Use a desktop EXE under 160 MiB');
    held=busy=true;
    const chunks=[];let n=0;
    for await(const chunk of req){n+=chunk.length;check(n<=MAX+32000);chunks.push(chunk)}
    const buf=Buffer.concat(chunks),len=buf.readUInt32BE(0);check(len<=31996&&len>0);
    const meta=JSON.parse(buf.toString('utf8',4,4+len));reauth();if(begin(digest(buf)))return json(res,200,{ok:true});upload(s,buf.subarray(4+len),meta,ref);
   }else{
    const data=await body(req,100000);
    reauth();
    if(begin(digest(JSON.stringify([...data].filter(([k])=>!['password','otp'].includes(k))))))return json(res,200,{ok:true});
    if(s.user.role==='owner'){
      check(verifyFactor(s.user.id,(data.get('otp')||'').trim()),'Use a fresh six-digit authenticator code.');
    }else{
      const password=data.get('password')||'';
      check(allowedAttempt('release-password:'+s.user.id,8),'Use a new attempt after 15 minutes.');
      check(password.length>0&&password.length<=128&&await matches(password,s.user.password),'Check your administrator password.');
      const current=session(req);
      check(permitted(current)&&current.user.role==='admin'&&current.user.password===s.user.password,'Authorization changed');
      reauth();
    }
    change(s,op,data,ref);
   }
   return json(res,200,{ok:true});
  }catch(e){
   if(claimed)run("UPDATE desktop_operations SET state='rejected' WHERE actor=? AND ref=? AND state='pending'",s.user.id,ref);
   audit(s.user.id,'desktop-rejected','',op.slice(0,32));
   return json(res,400,{error:/^(Use |Wrong |Invalid |Missing |Check |Version |Upload |Another |Only |Release |Stored |Resource |Select |Choose |Expected |Authorization |Request )/.test(e.message)&&!e.code?e.message:'Could not verify this request. Check the file, signature and server key.'});
  }finally{if(held)busy=false}
 };
}
function page({published:p,high,rev,trust,builds,events,devices,esc,isOwner}){
 const time=t=>new Date(t).toISOString().slice(0,16).replace('T',' ')+' UTC';
 const status=d=>p?.targets&&!p.targets.includes(d.device)?'Excluded':d.stage==='failed'&&(!p||!d.target||d.target===p.version)?'Failed':p&&d.version===p.version?'Updated':p&&eligible(p,d.version)?'Pending':'Other';
 const form=(op,v,title,extra='')=>`<form method="post" data-action="${op}"><input type="hidden" name="version" value="${esc(v)}"><input type="hidden" name="revision" value="${rev}">${extra}<button class="${op==='publish'?'':'remove'}">${title}</button></form>`;
 const card=(v,label)=>`<div><small>${label}</small><strong>${v}</strong></div>`;
 return `<style>
 .uc{padding-bottom:34px}.uc h1{margin-bottom:5px}.uc .row{display:flex;flex-wrap:wrap;gap:12px;align-items:center;justify-content:space-between}
 .uc .score{display:grid;grid-template-columns:repeat(4,1fr);gap:12px;margin:20px 0}.uc .score>div{padding:18px 20px;background:#ffffff;border:1px solid #dae2ec;border-radius:14px}
 .uc strong{display:block;font-size:28px;letter-spacing:-.8px;margin-top:4px}.uc .score>div:first-child{background:#fff3d9;border-color:#eed096;color:var(--gold)}
 .uc .cols{display:grid;grid-template-columns:minmax(285px,4fr) minmax(320px,6fr);gap:18px;align-items:start}.uc section{margin:0 0 18px}
 .uc textarea{min-height:70px}.uc .drop{padding:22px 14px;cursor:pointer;display:block;border:1px dashed #96703e;background:#fffaf1;border-radius:12px;text-align:center;color:var(--gold);overflow-wrap:anywhere}
 .uc .drop.over{background:#ffe5ac}.uc .drop input{padding:7px;font-size:12px;margin-top:14px}.uc progress{display:block;width:100%;accent-color:var(--gold)}
 .uc .entry{padding:17px 0;border-top:1px solid var(--line)}.uc .entry p{white-space:pre-wrap;overflow-wrap:anywhere}.uc form{margin-top:12px}.uc .entry form{display:flex;flex-wrap:wrap;gap:10px;align-items:center}
 .uc fieldset,.uc td{overflow-wrap:anywhere;min-width:0}.uc select{width:auto}.uc summary{padding:6px 10px}.uc .pill{font-size:12px}.uc .Updated{color:#076743}.uc .Failed{color:#af2139}.uc .Pending{color:var(--gold)}
 .uc .scroll{overflow:auto;max-height:395px}.uc table{min-width:470px}.uc #feedback{position:sticky;top:10px;z-index:4;margin:12px 0;padding:12px;background:#372a1c;border-radius:8px;color:#ffcf90}
 @media(max-width:850px){.uc .cols{grid-template-columns:100%}.uc .score{grid-template-columns:1fr 1fr}.uc .score>div{padding:13px}}
 #release-confirm{width:min(92vw,420px);padding:26px;border:1px solid #dbe2eb;border-radius:18px;background:white;color:#172338;box-shadow:0 16px 60px #17233833}
 #release-confirm::backdrop{background:#13233b66}
 #release-confirm input{font-size:18px;background:white;color:black}
 #release-confirm .actions{justify-content:flex-end}
 #release-confirm #dismiss{background:white;border:1px solid #cbd5e1;color:#27364b}
 </style><dialog id="release-confirm" aria-labelledby="decision-title" aria-describedby="decision-detail">
 <form method="dialog"><h2 id="decision-title"></h2><p id="decision-detail"></p>
 ${isOwner?'<label>Authenticator code<input autofocus required name="otp" pattern="[0-9]{6}" inputmode="numeric" maxlength="6" autocomplete="one-time-code" placeholder="6 digits"></label>':'<label>Administrator password<input autofocus required name="password" type="password" maxlength="128" autocomplete="current-password"></label>'}
 <div class="actions"><button id="dismiss" type="button">Cancel</button><button id="approve" type="submit" value="yes"></button></div></form></dialog><div class="uc"><div class="row"><div><h1>Update Center</h1><small>Windows desktop releases · Hosted changes deploy separately</small></div><a class="btn" href="/updates">Refresh</a></div>
 <div id="feedback" role="status" hidden></div>
 <div class="score">${card(p?esc(p.version):'None','Published version')}${['Updated','Pending','Failed'].map(k=>card(devices.filter(d=>status(d)===k).length,k)).join('')}</div>
 ${trust?'':'<p class="notice">Install the owner’s public verification key on the server before uploading releases.</p>'}
 <div class="cols"><section><h2>New release</h2><p id="draft" role="status">Upload draft · No version entered</p><small>Highest published version · ${esc(high||"None")} · Use a new signed version for each build.</small><br><small>Use the signed Windows application, not the setup installer.</small>
 <form id="upload"><label class="drop">Drop a signed EXE here or choose a file<input type="file" required accept=".exe" id="exe"></label>
 <label>Version<input required name="version" placeholder="Major.Minor.Patch" maxlength="15"></label>
 <label>Release notes<textarea required name="notes" maxlength="500" placeholder="What employees will see at startup"></textarea></label>
 <label>Changelog<textarea name="changes" maxlength="4000" placeholder="Changes and fixes"></textarea></label>
 <label>Installation <select name="mode"><option value="optional">Optional</option><option value="required">Mandatory</option></select></label>
 <progress aria-label="Upload progress" value="0" max="100"></progress><small id="validation">Files stay private until published.</small><br>
 <button ${trust?'':'disabled'}>Upload and validate</button></form></section>
 <div><section><h2>Release library</h2>
 ${builds.map(b=>{
  const m=JSON.parse(b.manifest),active=p?.version===b.version,was=events.some(e=>e.operation==='publish'&&e.version===b.version);
  const mode=active?p.mandatory:m.mandatory;
  const label=active?(p.targets?'Pilot · '+p.targets.length:'Published · All'):was?'Archived':'Verified';
  const scope='<fieldset><legend>Rollout</legend><label><input type="radio" name="scope" value="selected" checked> Selected devices only · requires desktop 5.6.3+</label>'+devices.map(d=>'<label><input type="checkbox" name="target" value="'+esc(d.device)+'" '+(compare(d.version,'5.6.3')<0?'disabled':active&&p.targets?.includes(d.device)?'checked':'')+'> PC name: '+esc(d.label)+' · Device ID: '+esc(d.device)+' · '+esc(d.version)+'</label>').join('')+'<label><input type="radio" name="scope" value="all"> Everyone including older apps</label></fieldset>';
  const action=(active?form('withdraw',b.version,'Withdraw Update'):'')+((!active||p.targets)&&(!high||compare(b.version,high)>=0)?
  form('publish',b.version,'Publish Update',scope+'<select aria-label="Update policy" name="mode"><option value="optional">Optional</option><option value="required" '+(mode?'selected':'')+'>Mandatory</option></select>'):
  !active&&was&&high&&compare(b.version,p?.version||high)<0?'<details><summary>Roll back to this release</summary><p><b>Global rollback</b> · Applies to all eligible devices. Obtain a signed rollback code for '+esc(p?.version||high)+' → '+esc(b.version)+' from the offline signer.</p>'+form('rollback',b.version,'Roll back','<input name="approval" required aria-label="Rollback code" placeholder="Signed rollback code">')+'</details>':'');
  return '<div class="entry"><div class="row"><h2>v'+esc(b.version)+'</h2><span class="pill">'+label+' · '+(mode?'Mandatory':'Optional')+'</span></div><p>'+esc(m.notes)+'</p><small>'+time(b.created)+' · '+esc(b.username)+' · '+(m.bytes/1048576).toFixed(1)+' MB</small><details><summary>Changelog and SHA-256</summary><p>'+esc(m.changes||'No additional changes recorded.')+'</p><p>'+esc(b.sha)+'</p></details>'+action+'</div>';
 }).join('')||'<p>Upload your first signed desktop release to start the release history.</p>'}</section>
 <section><h2>Device status</h2><small>Self-reported PC names and installation IDs. Older 5.5 clients and devices that have never connected are absent.</small>
 ${devices.length?'<div class="scroll"><table><tr><th>Device</th><th>Installed</th><th>Status</th><th>Last report</th></tr>'+devices.map(d=>'<tr><td>PC name: '+esc(d.label)+'<br><small>Device ID: '+esc(d.device)+'</small></td><td>'+esc(d.version)+'</td><td class="'+status(d)+'">'+status(d)+'<br><small>'+esc(d.stage)+'</small></td><td>'+time(d.seen)+'</td></tr>').join('')+'</table></div>':'<p>Waiting for desktop check-ins.</p>'}</section></div></div>
 <section><h2>Release history</h2><div class="scroll"><table><tr><th>Time</th><th>Action</th><th>Version</th><th>Policy</th><th>Administrator</th></tr>${events.map(e=>'<tr><td>'+time(e.stamp)+'</td><td>'+esc(e.operation)+'</td><td>'+esc(e.version)+'</td><td>'+(e.offer?(JSON.parse(e.offer).targets?'Pilot · '+JSON.parse(e.offer).targets.length+' · ':'Everyone · ')+(JSON.parse(e.offer).mandatory?'Mandatory':'Optional'):'—')+'</td><td>'+esc(e.username)+'</td></tr>').join('')}</table></div></section></div><script src="/updates.js"></script>`;
}
function updateUI(){
 const $=q=>document.querySelector(q),drop=$('.drop'),file=$('#exe'),progress=$('.uc progress'),status=$('#validation');
 history.scrollRestoration='manual';
 let busy=false;
 const version=$('#upload').elements.version;
 const draft=()=>$('#draft').textContent='Upload draft · '+(version.value.trim()||'No version entered')+' · Not published';
 version.addEventListener('input',draft);
 const feedback=t=>{$('#feedback').hidden=false;$('#feedback').textContent=t};
 const pending=sessionStorage.getItem('pending-release');
 if(pending)fetch('/updates/outcome',{headers:{'X-Operation-ID':pending},cache:'no-store'}).then(r=>r.ok?r.json():{state:'unknown'}).then(result=>{
  feedback('Previous release request · '+result.state+'. Check release history before retrying.');
  if(['accepted','rejected'].includes(result.state))sessionStorage.removeItem('pending-release');
 }).catch(()=>feedback('Release outcome unavailable. Check history.'));
 drop.ondragover=e=>{e.preventDefault();drop.classList.add('over')};drop.ondragleave=()=>drop.classList.remove('over');
 drop.ondrop=e=>{e.preventDefault();drop.ondragleave();if(busy)return;file.files=e.dataTransfer.files;file.onchange()};
 file.onchange=()=>{const f=file.files[0];if(f){status.textContent=f.name;const match=f.name.match(/(\d+\.\d+\.\d+)\.exe$/i);if(match)$('#upload').elements.version.value=match[1];draft()}};
 const dialog=$('#release-confirm'),field=dialog.querySelector('input');
 $('#dismiss').onclick=()=>dialog.close('cancel');
 function ask(op,v,data){
   const verb={publish:'Publish',withdraw:'Withdraw',rollback:'Roll back to'}[op];
   const all=data.get('scope')==='all',count=data.getAll('target').length;
   if(op==='publish'&&!all&&!count){feedback('Select at least one eligible device.');return false}
   $('#decision-title').textContent=verb+' version '+v+'?';
   $('#decision-detail').textContent=op==='publish'?
     (data.get('mode')==='required'?'Mandatory':'Optional')+' update for '+(all?'everyone, including older apps':count+' selected device'+(count===1?'':'s'))+'.':
     op==='withdraw'?'Stop offering this release. Installed copies stay in place.':'Global rollback changes the release for all eligible devices.';
   $('#approve').textContent=verb+' '+v;
   field.value='';dialog.returnValue='';
   return new Promise(resolve=>{
     dialog.onclose=()=>{
       const ok=dialog.returnValue==='yes';
       if(ok)data.set(field.name,field.value);
       field.value='';dialog.onclose=null;resolve(ok);
     };
     dialog.showModal();field.focus();
   });
 }
 for(const form of document.querySelectorAll('.uc form'))form.onsubmit=async e=>{
  e.preventDefault();
  const op=form.dataset.action||'upload',data=new FormData(form),v=data.get('version'),btn=form.querySelector('button');
  if(busy||btn.disabled||dialog.open)return;
  if(op!=='upload'){
   busy=true;
   let ok;
   try{ok=await ask(op,v,data)}finally{busy=false;if(op==='rollback')form.elements.approval.value=''}
   if(!ok)return;
  }
  let payload=new URLSearchParams(data);
  const xhr=new XMLHttpRequest();
  xhr.open('POST','/updates/'+op);
  const ref=crypto.randomUUID();
  xhr.setRequestHeader('X-Operation-ID',ref);
  xhr.setRequestHeader('X-CSRF-Token',$('meta[name=bs-csrf]').content);
  if(op==='upload'){
   if(!file.files[0]?.name.toLowerCase().endsWith('.exe'))return feedback('Choose an EXE file.');
   const meta=new TextEncoder().encode(JSON.stringify({version:v,notes:data.get('notes'),changes:data.get('changes'),mandatory:data.get('mode')==='required'}));
   const size=new DataView(new ArrayBuffer(4));size.setUint32(0,meta.length);
   payload=new Blob([size,meta,file.files[0]],{type:'application/octet-stream'});
   xhr.upload.onprogress=e=>{progress.value=Math.floor(100*e.loaded/e.total);status.textContent=progress.value===100?'Validating signature, checksum and version…':progress.value+'% uploaded'};
  }
  busy=true;btn.disabled=true;file.disabled=true;
  if(op==='upload'){progress.value=0;status.textContent='Uploading…'}
  xhr.onloadend=()=>{
   let r={};try{r=JSON.parse(xhr.responseText)}catch{}
   if(xhr.status&&xhr.status<500)sessionStorage.removeItem('pending-release');
   if(r.ok){sessionStorage.setItem('update-result',op==='upload'?'Verified '+v+'. Ready to publish.':'Release history updated.');location.reload();return}
   if(xhr.status===401||xhr.status===403||xhr.responseURL?.endsWith('/login')){location.replace('/updates');return}
   if(!xhr.status||xhr.status>=500||!r.error){feedback('Outcome unknown. Refresh and check release history before retrying.');return}
   busy=false;btn.disabled=false;file.disabled=false;
   const msg=r.error;
   feedback(msg);if(op==='upload')status.textContent=msg;
  };
  sessionStorage.setItem('pending-release',ref);
  xhr.send(payload);
 };
 const msg=sessionStorage.getItem('update-result');if(msg){scrollTo(0,0);feedback(msg);sessionStorage.removeItem('update-result')}
}
