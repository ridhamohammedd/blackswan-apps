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

 ws=new DatabaseSync(join(tmp,'data/client-'+profile_id+'.db'));
 const {chromium}=(await import('node:module')).createRequire(import.meta.url)('playwright');
 const browser=await chromium.launch({executablePath:process.env.CHROME_BIN});
 try{
 const p=await browser.newPage();p.setDefaultTimeout(12500);
 let pause=false,nav=0;
 await p.route('**/*',r=>r.request().url().startsWith(origin+'/')&&!(pause&&r.request().url().endsWith('/inbox-sync'))?r.continue():r.abort());
 await p.context().addCookies([{url:origin,name:'bs_session',value:cookie.split('=')[1]}]);
 await p.goto(origin+'/?tab=conversations&state=unread');
 p.on('framenavigated',()=>nav++);
 const insert=ws.prepare("INSERT INTO messages(mid,phone,sender,outgoing,body,stamp) VALUES(?,?,?,0,?,?)");
 const focus=()=>p.evaluate(()=>window.dispatchEvent(new Event('focus')));
 insert.run('one','9647701234561','12345678','مرحبا',Date.now());
 await focus(); await p.getByText('مرحبا',{exact:true}).first().waitFor();
 console.log('initial empty inbox, main navigation count',nav);
 await p.fill('[name=reply]','مسودة');pause=true;await focus();
 await p.getByText(/Live updates paused/).waitFor();
 insert.run('two','9647701234561','12345678','رسالة',Date.now());
 pause=false; await focus();await p.getByText('رسالة',{exact:true}).first().waitFor();
 assert.equal(await p.inputValue('[name=reply]'),'مسودة');
 console.log('PASS resync after interrupted poll with Arabic draft',nav);
 assert.equal(nav,0);
 await p.getByRole('button',{name:'Mark as read',exact:true}).click(); await p.locator('.pane[data-stale="1"]').waitFor();assert.equal(ws.prepare("SELECT count(*) n FROM messages WHERE seen=0").get().n,0);
 insert.run('three','9647701234562','12345678','other chat',Date.now());
 await focus();await p.locator('.pane[data-stale="1"]').waitFor();
 assert.equal(await p.inputValue('[name=reply]'),'مسودة');
 assert(await p.locator('.reply button').first().isDisabled());
 assert.equal(nav,0);
 await p.locator('a.thread').first().click();
 await p.getByText('other chat',{exact:true}).first().waitFor();
 assert.equal(await p.inputValue('[name=reply]'),'');
 console.log('PASS filtered out draft remains, stale send disabled, different conversation clean')
 }finally{await browser.close()}
} finally {
 clearTimeout(timer);
 if(child.exitCode===null && child.signalCode===null){const closed=once(child,'close');child.kill();await closed;}
 reg?.close();ws?.close();rmSync(tmp,{recursive:true,force:true,maxRetries:5});
}


