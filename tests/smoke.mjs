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
const child=spawn(process.execPath,[join(src,'app.mjs')],{cwd:tmp,env,stdio:['ignore','pipe','inherit']});
const timer=setTimeout(()=>child.kill(),30000);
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
 const csrf=(await request('/settings')).match(/name="csrf" value="([^"]+)"/)?.[1];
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
 await post('/configure',{token:'fake-token-no-send',version:'v23.0',sender:'12345678',limit:200});
 await post('/import',{filename:'A',notes:'city',phones:'07701234561\n07701234562\n07701234563'});
 await post('/import',{filename:'B',phones:'07701234563\n07701234564\n07701234565'});
 await post('/import',{filename:'C',phones:'07701234566'});
 await post('/suppress',{phones:'07701234562'});
 ws=new DatabaseSync(join(tmp,'data/client-'+profile_id+'.db'));
 assert.equal(ws.prepare('SELECT count(*) n FROM members').get().n,7);
 await request('/create',new URLSearchParams([['csrf',csrf],['profile_id',profile_id],['label','Pilot'],['template','hello'],['lang','en'],['audience','3'],['source','A'],['source','B']]));
 const phones=()=>ws.prepare('SELECT phone FROM jobs ORDER BY phone').all().map(r=>r.phone.slice(-1)).join('');
 assert.equal(phones(),'134');
 const {campaign,token}=ws.prepare('SELECT * FROM waves').get();
 assert.match(await request('/?tab=campaigns&settings='+campaign+'&source=A&source=B'),/Applied lists/);
 await post('/queue-wave',{id:campaign,previous:token,source:'B',audience:300});
 assert.equal(phones(),'1345');
 assert.match(await request('/?tab=campaigns'),/name="lang" value="ar"/);
 await post('/import',{filename:'Names',phones:'phone,name\n07701234561,"Ali, Omar"\n07701234567,سمر'});
 await post('/import',{filename:'Extra',phones:'Name,Phone\nAda,07701234568\n,07701234561'});
 const csv=await request('/contacts.csv?profile='+profile_id);
 assert.match(csv,/"Ali, Omar"/);assert.match(csv,/سمر/);assert.match(csv,/Ada/);
 ws.exec("UPDATE jobs SET status='accepted',detail='fake-mid' WHERE phone LIKE '%1'");
 await post('/create',{label:'Next',template:'hello',lang:'ar',audience:2,batch_name:'Second <group>',exclude_prior:1});
 const second=ws.prepare('SELECT * FROM waves WHERE campaign<>?').get(campaign);
 const recipients=()=>ws.prepare('SELECT phone FROM jobs WHERE campaign=? ORDER BY phone').all(second.campaign).map(r=>r.phone.slice(-1)).join('');
 assert.equal(recipients(),'67');
 await post('/queue-wave',{id:second.campaign,previous:second.token,exclude_prior:1,audience:0,batch_name:'Next group',expected:1});
 assert.equal(recipients(),'678');
 assert.match(await request('/?tab=campaigns'),/Second &lt;group&gt;/);
 await post('/create',{label:'Repeat',template:'hello',lang:'ar',audience:1});
 assert.equal(ws.prepare('SELECT count(*) n FROM jobs WHERE phone LIKE \'%1\'').get().n,2);
 const initial=JSON.parse(await post('/inbox-sync',{}));
 assert.match(initial.html,/live-inbox/);
 ws.prepare("INSERT INTO messages(mid,phone,sender,outgoing,body,stamp) VALUES ('m1','9647701234561','12345678',0,'Live test',?)").run(Date.now());
 const updated=JSON.parse(await post('/inbox-sync',{revision:initial.revision}));
 assert.match(updated.html,/Live test/);assert.match(updated.html,/Ali, Omar/);
 assert.deepEqual(JSON.parse(await post('/review-status',{})),[]);
 assert.deepEqual(JSON.parse(await post('/audience-preview',{source:'A'})),{eligible:2,prior:2,blocked:1});
 if(process.env.BS_TEST_BROWSER){
 const {chromium}=await import('playwright');
 const browser=await chromium.launch({channel:process.env.BS_TEST_BROWSER,headless:true});
 try{
  const page=await browser.newPage();
  page.setDefaultTimeout(9000);
  page.on('pageerror',err=>console.log('ERROR',err.message));
  await page.context().addCookies([{url:origin,name:'bs_session',value:cookie.split('=')[1]}]);
  await page.goto(origin+'/?tab=campaigns');
  await page.getByText('0 selected · 0 available',{exact:false}).waitFor();
  await page.uncheck('form[action="/create"] [name=exclude_prior]');
  assert.match(await page.innerText('#batch-preview'),/7 selected/);
  await page.goto(origin+'/?tab=conversations');
  await page.fill('[name=reply]','keep my draft');
  ws.prepare("INSERT INTO messages(mid,phone,sender,outgoing,body,stamp) VALUES ('m2','9647701234561','12345678',0,'Second message',?)").run(Date.now());
  await page.getByText('Second message',{exact:true}).waitFor();
  assert.equal(await page.inputValue('[name=reply]'),'keep my draft');
  ws.exec("INSERT INTO compositions(name,lang,body,status) VALUES('local','ar','demo','PENDING')");
  await page.goto(origin+'/?tab=templates');
  await page.fill('#compose-body','unsaved');
  ws.exec("UPDATE compositions SET status='APPROVED'");
  await page.evaluate(()=>window.dispatchEvent(new Event('focus')));
  await page.waitForSelector('[data-status=APPROVED]');
  assert.equal(await page.inputValue('#compose-body'),'unsaved');
  reg.exec("UPDATE profiles SET name='samer'");
  await page.goto(origin+'/team');
  await page.selectOption('#employee-preset','samer');
  assert.equal(await page.locator('form[action="/create-user"] [name=client_id]:checked').inputValue(),profile_id);
  assert.equal(await page.locator('form[action="/create-user"] [value=connection]:checked').count(),0);
  console.log('PASS live chat and template updates preserve drafts, Samer employee preset');
 }finally{await browser.close()}
 }
 for(const [key,status] of [['profile_id',409],['csrf',303]]){
   const r=await fetch(origin+'/inbox-sync',{redirect:'manual',headers:{cookie,origin},method:'POST',body:new URLSearchParams({csrf,profile_id,[key]:'wrong'})});
   assert.equal(r.status,status);
 }
 console.log('PASS Arabic, names, batch history and exclusions, inbox revision and stale requests');
 assert.match(await request('/security'),/Management Suite/);
 await post('/import',{filename:'PrivateAudience.xlsx',phones:'07701234569\n07701234570\n07701234571'});
 const role=(name,cap)=>reg.prepare('UPDATE users SET role=?,cap=?,clients=?').run(name,JSON.stringify(cap),JSON.stringify([profile_id]));
 const access=['navigation563','tab_campaigns','tab_settings','send'];
 const campaignPage='/?tab=campaigns', wavePage=campaignPage+'&settings='+campaign;
 assert.match(await request(campaignPage),/PrivateAudience.xlsx/);
 role('admin',access);
 assert.match(await request(wavePage),/PrivateAudience.xlsx/);
 assert.match(await request(wavePage),/A \+ B/);
 assert.equal(JSON.parse(await post('/audience-preview',{source:'PrivateAudience.xlsx'})).eligible,3);
 await post('/import',{filename:'CountFixture.xlsx',phones:Array.from({length:200},(_,n)=>String(7702000000+n).padStart(11,'0')).join('\n')});
 role('employee',['navigation563','tab_campaigns','monitor']);
 assert.doesNotMatch(await request(campaignPage),/Number of recipients|PrivateAudience|CountFixture/);
 assert.equal((await fetch(origin+'/create',{method:'POST',headers:{cookie,origin},body:new URLSearchParams({csrf,profile_id,audience:1})})).status,403);
 role('employee',access);
 for(const page of [campaignPage,wavePage+'&source=PrivateAudience.xlsx']){
   const html=await request(page);
   assert.match(html,/Number of recipients<input name="audience" type="number" value="" min="1"/);
   assert.doesNotMatch(html,/PrivateAudience|Customer lists|across all lists|A \+ B|name="(?:source|order|move_pending|expected|exclude_prior)"|id="(?:batch-preview|preview-counts|wave-available)"|use 0 for all/i);
 }
 assert.doesNotMatch(await request('/?tab=settings'),/PrivateAudience|Customer lists/);
 const status=async(path,params)=>(await fetch(origin+path,{method:'POST',redirect:'manual',headers:{cookie,origin},body:new URLSearchParams([['csrf',csrf],['profile_id',profile_id],...params])})).status;
 assert.equal(await status('/audience-preview',[['source','A']]),403);
 for(const path of ['/create','/queue-wave']){
   for(const key of ['source','exclude_source','tag','order','move_pending','expected','exclude_prior'])
     assert.equal(await status(path,[['audience','1'],[key,'A']]),403);
   for(const n of ['','0','-1','1.5','1e3','999999999999999999999'])
     assert.equal(await status(path,[['audience',n]]),400);
   assert.equal(await status(path,[['audience','1'],['audience','0']]),400);
 }
 const staff={label:'Staff',template:'hello',lang:'ar'};
 await post('/create',{...staff,audience:204});
 assert.equal(ws.prepare("SELECT count(*) n FROM campaigns WHERE label='Staff'").get().n,0);
 await post('/create',{...staff,audience:2});
 const wave=ws.prepare("SELECT w.* FROM waves w JOIN campaigns c ON c.id=w.campaign WHERE c.label='Staff'").get();
 const waveInput={id:wave.campaign,previous:wave.token,from_settings:1};
 await post('/queue-wave',{...waveInput,audience:202});
 assert.equal(ws.prepare('SELECT count(*) n FROM waves WHERE campaign=?').get(wave.campaign).n,1);
 await post('/queue-wave',{...waveInput,audience:1});
 assert.deepEqual(ws.prepare('SELECT phone,wave FROM jobs WHERE campaign=? ORDER BY phone').all(wave.campaign).map(j=>[j.phone.slice(-2),j.wave]),[['69',1],['70',1],['71',2]]);
 await post('/create',{...staff,label:'Two hundred',audience:200});
 const queued=ws.prepare("SELECT count(DISTINCT phone) n FROM jobs JOIN campaigns ON campaigns.id=jobs.campaign WHERE label='Two hundred' AND status='pending' AND attempted IS NULL").get();
 assert.equal(queued.n,200);
 console.log('PASS owner/admin list visibility, employee count-only campaigns and waves, preview denial, exact counts and exclusions');
 reg.prepare("UPDATE users SET role='employee',cap=?,clients=?").run(JSON.stringify(['tab_clients','tab_profile','tab_settings']),JSON.stringify([profile_id]));
 for(const path of ['/?tab=templates','/?tab=conversations','/?tab=campaigns','/security','/contacts.csv?profile='+profile_id])assert.equal((await fetch(origin+path,{headers:{cookie},redirect:'manual'})).status,403,path);
 assert.equal((await fetch(origin+'/inbox-sync',{method:'POST',headers:{cookie,origin},body:new URLSearchParams({csrf,profile_id})})).status,403);
 assert.doesNotMatch(await request('/?tab=settings'),/Import contacts/);
 reg.prepare("UPDATE users SET cap=?").run(JSON.stringify(['tab_templates']));
 assert.match(await request('/?tab=templates'),/Templates/);
 reg.close();ws.close();reg=ws=null;
 console.log('PASS lists, deduplication, suppression, recipient cap, wave, employee tab restrictions');
 const backup=join(tmp,'backups',readdirSync(join(tmp,'backups')).find(x=>x.startsWith('snapshot-')));
 const dest=join(tmp,'restore-test'); mkdirSync(dest);
 execFileSync(process.execPath,[join(src,'restore.mjs'),backup,'--server-stopped'],{cwd:dest,env});
 const db=new DatabaseSync(join(dest,'data','profiles.db'),{readOnly:true});
 assert.equal(db.prepare('select count(*) n from users').get().n,1);
 assert.equal(db.prepare('pragma quick_check').get().quick_check,'ok');db.close();
 console.log('PASS automatic initial backup and offline restore into separate empty folder');
} finally {
 clearTimeout(timer);
 if(child.exitCode===null && child.signalCode===null){const closed=once(child,'close');child.kill();await closed;}
 reg?.close();ws?.close();rmSync(tmp,{recursive:true,force:true,maxRetries:5});
}
