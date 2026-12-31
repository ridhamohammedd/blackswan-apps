import assert from 'node:assert/strict';
import {spawn,execFileSync} from 'node:child_process';
import {once} from 'node:events';
import {mkdtempSync,rmSync,readdirSync,mkdirSync} from 'node:fs';
import {randomBytes} from 'node:crypto';
import {DatabaseSync} from 'node:sqlite';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
const src=fileURLToPath(new URL('../server/',import.meta.url));
const tmp=mkdtempSync(join(tmpdir(),'bs-test-'));
const env={BLACKSWAN_PORT:'0',SystemRoot:process.env.SystemRoot||'',PATH:process.env.PATH};
const child=spawn(process.execPath,['--import',new URL('./lab/deny.mjs',import.meta.url).href,join(src,'app.mjs')],{cwd:tmp,env,stdio:['ignore','pipe','inherit']});
const timer=setTimeout(()=>child.kill(),65000);
let reg,ws;
try {
 const first=await Promise.race([once(child.stdout,'data'),once(child,'exit').then(()=>{throw Error('premature exit')})]);
 const origin=String(first[0]).match(/http:\/\/127\.0\.0\.1:\d+/)?.[0];
 assert(origin);
 let cookie='';
 async function request(path,form){
 const headers={origin,cookie};
 const r=await fetch(origin+path,{headers,method:form?'POST':'GET',body:form?new URLSearchParams(form):undefined,redirect:'manual'});
 if(r.headers.has('set-cookie'))cookie=r.headers.get('set-cookie').split(';')[0];
 const text=await r.text();
 assert(r.status<400,path+' HTTP '+r.status);return text;
 }
 assert.equal(await request('/blackswan-team-status'),'BlackSwan-Team/5.6');
 const user={username:'testowner',password:randomBytes(25).toString('hex')+'aA!'};
 await request('/setup',user);assert(cookie.startsWith('bs_session='));
 cookie='';await request('/login',user);assert(cookie.startsWith('bs_session='));
 const list=await request('/clients');
 assert(!list.includes('action="/switch-client"'),'unexpected initial client');
 let csrf=(await request('/settings')).match(/name="csrf" value="([^"]+)"/)?.[1];
 assert(csrf,'owner settings');
 await request('/add-client',{name:'Synthetic Studio',csrf});
 assert((await request('/clients')).includes('Synthetic Studio'),'card missing');
 console.log('PASS version, owner setup, login, empty grid, new client');
 reg=new DatabaseSync(join(tmp,'data/profiles.db'));
 const profile_id=reg.prepare('SELECT id FROM profiles').get().id;
 await request('/switch-client',{client:profile_id,csrf});
 const post=(route,params)=>request(route,{csrf,profile_id,tab:'settings',...params});
 assert.match(await request('/?tab=settings'),/Import contacts/);
 assert.doesNotMatch(await request('/?tab=campaigns'),/Import contacts/);
 const epoch=(await request('/?tab=settings')).match(/name="access-epoch" content="([^"]+)"/)[1];
 const response=(route,data)=>fetch(origin+route,{headers:{cookie,origin},redirect:'manual',method:'POST',body:new URLSearchParams({csrf,profile_id,...data})});
 assert.equal((await response('/presence',{epoch})).status,204);
 assert.equal((await response('/brand',{access_epoch:'obsolete',accent:'#336699'})).status,409);
 await post('/brand',{accent:'#336699',access_epoch:epoch});
 assert.match(await request('/?tab=settings'),/#336699/);
 await post('/configure',{token:'fake-token-no-send',version:'v23.0',sender:'12345678',limit:200});
 await post('/import',{filename:'Denied',phones:'07701234569'});
 await post('/import',{consent:'on',filename:'A',notes:'city',phones:'07701234561\n07701234562\n07701234563'});
 await post('/import',{consent:'on',filename:'B',phones:'07701234563\n07701234564\n07701234565'});
 await post('/import',{consent:'on',filename:'C',phones:'07701234566'});
 await post('/suppress',{phones:'07701234562'});
 ws=new DatabaseSync(join(tmp,'data/client-'+profile_id+'.db'));
 const summary=JSON.parse(await post('/import-preview',{phones:'07701234562\n07701234562\ninvalid'}));
 assert.deepEqual([summary.valid,summary.existing,summary.suppressed,summary.invalid,summary.within_file],[1,1,1,1,1]);
 await post('/contact-tag',{phone:'07701234561',tag:'East'});
 assert.equal(JSON.parse(await post('/audience-preview',{tag:'East',audience:0})).selected,1);
 assert.match(await request('/?tab=settings&find=East'),/9647701234561/);
 assert.equal(ws.prepare('SELECT count(*) n FROM members').get().n,7);
 await request('/create',new URLSearchParams([['csrf',csrf],['profile_id',profile_id],['label','Pilot'],['template','hello'],['lang','en'],['audience','3'],['source','A'],['source','B']]));
 const phones=()=>ws.prepare('SELECT phone FROM jobs ORDER BY phone').all().map(r=>r.phone.slice(-1)).join('');
 assert.equal(phones(),'134');
 const {campaign,token}=ws.prepare('SELECT * FROM waves').get();
 assert.match(await request('/?tab=campaigns&settings='+campaign+'&source=A&source=B'),/Applied lists/);
 await post('/queue-wave',{id:campaign,previous:token,source:'B',audience:300});
 assert.equal(phones(),'1345');
 assert.match(await request('/?tab=campaigns'),/name="lang" value="ar"/);
 await post('/import',{consent:'on',filename:'Names',phones:'phone,name\n07701234561,"Ali, Omar"\n07701234567,سمر'});
 await post('/import',{consent:'on',filename:'Extra',phones:'Name,Phone\nAda,07701234568\n,07701234561'});
 const csv=await request('/contacts.csv?profile='+profile_id);
 assert.match(csv,/"Ali, Omar"/);assert.match(csv,/سمر/);assert.match(csv,/Ada/);
 await post('/import',{filename:'leads_0770_123_4561.csv',consent:'on',phones:'٠٧٧٠١٢٣٤٥٦١,علي ٤٥٦١'});
 ws.prepare("INSERT INTO messages(mid,phone,sender,outgoing,body,stamp) VALUES(?,?,?,0,?,?)").run('first','9647701234561','12345678','０７７０１２３４５６１ Ref 4561, 09:30. موعد ٤٥٦١، ٢٠٢٦. Call 0770 123 4561 or ٠٧٧٠١٢٣٤٥٦١',Date.now()-3600000);
 reg.exec("INSERT OR REPLACE INTO controls VALUES('mask',0)");
 const testButtons=[{type:'QUICK_REPLY',text:'Info 07٧۰1234561',response:'Call 9647701234561',tag:'private-07701234561'},{type:'URL',text:'Web',url:'https://example.invalid/07701234561'},{type:'PHONE_NUMBER',text:'Business',phone_number:'+9647701234561'}]
 const editId=ws.prepare("INSERT INTO compositions(name,lang,body,buttons,status,created) VALUES('privacy_case','ar','Hello',?,'DRAFT',1)").run(JSON.stringify(testButtons)).lastInsertRowid
 const editPath='/?tab=templates&edit='+editId
 assert((await request(editPath)).includes('+9647701234561'))
 const base=['contacts','monitor','send','tab_campaigns','tab_clients','tab_conversations','tab_profile','tab_templates','templates'];
 const paths=['/contacts.csv?profile='+profile_id,'/report?profile='+profile_id+'&id='+campaign];
 for(const p of paths)assert.match(await request(p),/9647701234561/);
 const failures=[];
 const ownerCookie=cookie,ownerCsrf=csrf;
 const ref='owner-review-fixture';
 reg.prepare("INSERT INTO dispatch_log VALUES(?,?,1,'batch',?,'preparing',NULL)").run(ref,profile_id,Date.now());
 assert((await request('/security')).includes(ref));
 const review={op:'reviewDispatch',id:'0',ref,confirm:'REVIEWED'};
 await post('/security',{...review,confirm:'no'});
 const state=()=>reg.prepare('SELECT state FROM dispatch_log WHERE ref=?').get(ref).state;
 assert.equal(state(),'preparing');
 let priorKeys;
 for(const name of ['adminuser','publisher','staffuser','sameruser']){
   const role=['adminuser','publisher'].includes(name)?'admin':'employee';
   const cap=name==='sameruser'?base:[...base,'tab_settings','tab_history','manageInbox',...(name==='publisher'?['updates']:[])];
   reg.prepare("INSERT INTO users(username,name,role,cap,clients,password,temporary) SELECT ?,?,?,?,?,password,0 FROM users WHERE role='owner'").run(name,name,role,JSON.stringify([...cap,'navigation563']),JSON.stringify([profile_id]));
   cookie='';await request('/login',{...user,username:name,remember:1});assert(cookie);
   csrf=(await request('/clients')).match(/name="bs-csrf" content="([^"]+)"/)[1];
   await request('/switch-client',{client:profile_id,csrf});
   for(const p of paths)assert.equal((await fetch(origin+p,{headers:{cookie},redirect:'manual'})).status,403);
   for(const p of ['/contact-tag','/import','/import-preview'])assert.equal((await response(p,{})).status,403);
   await post('/alert-policy',{minutes:15});
   const edits=await request(editPath)
   assert(edits.includes('Your team replies manually.'))
   assert(edits.includes('privacy_case')&&edits.includes('name="button_phone"'))
   assert(!/07701234561|07٧۰1234561|9647701234561|private-/.test(edits))
   console.log(name,'masked draft button HTML incl hidden fields, tag, URL, response, phone and label PASS')
   const page=await request('/?tab=campaigns');
   const keys=[...page.matchAll(/name="source" value="(list-[a-f0-9]{64})"/g)].map(m=>m[1]);
   if(role==='admin'){
     assert.equal(new Set(keys).size,6);
     if(priorKeys)assert.deepEqual(keys,priorKeys);
     priorKeys=keys;
   }else assert.equal(keys.length,0);
   assert.equal((await response('/security',review)).status,403);
   assert.equal(state(),'preparing');
   assert(!page.includes('leads_')&&!page.includes('4561.csv'));
   assert.equal((await response('/audience-preview',{source:'A'})).status,role==='admin'?409:403);
   assert.equal((await response('/create',{source:'list-'+'0'.repeat(64)})).status,role==='admin'?409:403);
   assert.equal((await response('/audience-preview',{exclude:'invalid'})).status,role==='admin'?409:403);
   for(const route of ['/chat-media','/sent-image'])assert.equal((await fetch(origin+route+'?profile='+profile_id+'&seq=1',{headers:{cookie},redirect:'manual'})).status,403);
   if(role==='admin'){
   const picked=await request('/?tab=campaigns&settings='+campaign+'&source='+keys.at(-1));
   assert(picked.includes('name="source" value="'+keys.at(-1)+'"')&&!picked.includes('leads_')&&!picked.includes('4561.csv'));
   assert.equal(JSON.parse(await post('/audience-preview',{source:keys.at(-1),exclude:keys[0],audience:0})).selected,0);
   }else assert.doesNotMatch(await request('/?tab=campaigns&settings='+campaign+'&source='+priorKeys[0]),/list-[a-f0-9]{64}|Customer lists|Audience preview/);
   const settings=await request('/?tab=campaigns&settings='+campaign+'&source=leads_0770_123_4561.csv');
   if(/type="hidden" name="source" value="leads_0770_123_4561.csv"/.test(settings))failures.push(name+' hidden source');
   const chat=await request('/?tab=conversations'), sync=await post('/inbox-sync',{}), campaigns=await request('/?tab=campaigns');
   const first=JSON.parse(await post('/inbox-sync',{thread:1}));
   const second=JSON.parse(await post('/inbox-sync',{thread:1,cursor:first.cursor}));
   assert(second.order.length&&second.html.length<first.html.length);
   if((chat+sync).includes('０７７０１２３４５６１')) failures.push(name+' unmasked formatted mobile');if(chat.includes('Ref 4561')&&sync.includes('Ref 4561'))failures.push(name+' suffix plus time')
   if(chat.includes('موعد ٤٥٦١')&&sync.includes('موعد ٤٥٦١'))failures.push(name+' Arabic suffix plus year')
   assert(!second.html.includes('٤٥٦١'));
   console.log(name,chat.match(/.{0,25}Unanswered.{0,35}/g)?.slice(-2));
   assert(chat.includes('علي')&&sync.includes('علي')&&chat.includes('name="reply"'));
   assert(!/0770 123 4561|٠٧٧٠١٢٣٤٥٦١|9647701234561/.test(chat+sync));
   if(name!=='sameruser')assert(!/9647701234561/.test(await request('/history')));
   if(role==='admin'){
   const preview=JSON.parse(await post('/audience-preview',{source:keys[0],audience:1}));
   assert.equal(preview.selected,1);
   await post('/create',{label:name,template:'hello',lang:'ar',audience:1,source:keys[0]});
   assert(ws.prepare('SELECT id FROM campaigns WHERE label=?').get(name));
   }else {
     assert.match(page,/Number of recipients/);
     assert.equal((await response('/create',{source:priorKeys[0],audience:1})).status,403);
   }
   console.log(name,'contact restrictions, masking and role-specific audience access PASS');
   if(campaigns.includes('0770_123_4561'))failures.push(name+' filename in campaign');
 }
 cookie=ownerCookie;csrf=ownerCsrf;
 await post('/security',review);
 assert.equal(state(),'reviewed');
 assert.equal(reg.prepare('SELECT count(*) n FROM charges').get().n,0);
 assert.equal(ws.prepare('SELECT count(*) n FROM jobs WHERE attempted IS NOT NULL').get().n,0);
 console.log('PASS owner-only dispatch acknowledgment, no charge or attempt generated');
 console.log('remembered sessions',reg.prepare('select count(*) n from sessions where remember=1').get().n);
 console.log(failures);assert.equal(failures.length,0);
} finally {
 clearTimeout(timer);
 if(child.exitCode===null && child.signalCode===null){const closed=once(child,'close');child.kill();await closed;}
 reg?.close();ws?.close();rmSync(tmp,{recursive:true,force:true,maxRetries:5});
}


