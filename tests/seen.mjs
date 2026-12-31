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
 const insert=ws.prepare('INSERT INTO messages(mid,phone,sender,outgoing,body,stamp,seen) VALUES(?,?,?,?,?,?,?)');
 const phone='9647701234561',sender='12345678',now=Date.now();
 const add=(mid,stamp,out=0,p=phone,s=sender)=>insert.run(mid,p,s,out,mid,stamp,out).lastInsertRowid;
 const thread=add('hello',now-10000,1);
 add('check',now-3000);
 add('delayed-image',now-4000);
 add('api-test',now-1000,1);
 add('other',now-5000,0,'9647701234562');
 add('other-sender',now-5000,0,phone,'88888888');
 const url='/?tab=conversations&thread='+thread;
 const form=async()=>{
  const html=await request(url);
  const fields=html.match(/action="\/seen">([\s\S]*?)<\/form>/)?.[1];
  assert(fields?.includes('Mark as read'));
  return Object.fromEntries([...fields.matchAll(/name="([^"]+)" value="([^"]*)"/g)].map(m=>[m[1],m[2]]));
 };
 const unseen=()=>ws.prepare("SELECT mid FROM messages WHERE outgoing=0 AND seen=0 ORDER BY seq").all().map(r=>r.mid);
 const click=async data=>{
  const res=await response('/seen',data);
  assert.equal(res.status,303);
  assert(res.headers.get('location').includes('thread='+thread));
  return request(res.headers.get('location'));
 };
 const firstForm=await form();
 const page=await click(firstForm);
 assert.deepEqual(unseen(),['other','other-sender']);
 assert(!page.includes('Mark as read'));assert(page.includes('Unread · 2')&&page.includes('Read · 1'));
 console.log('PASS delayed image, badge and counts clear for selected conversation only');
 add('visible',now);
 const stale=await form();
 add('arrived-after-render',now-8000);
 await click(stale);await click(stale);
 assert.deepEqual(unseen(),['other','other-sender','arrived-after-render']);
 const next=await form();
 assert.equal((await response('/seen',{...next,access_epoch:'obsolete'})).status,409);
 assert.equal((await response('/seen',{...next,profile_id:'other'})).status,409);
 assert.equal(unseen().length,3);
 await click({...next,state:'unread'});
 assert.deepEqual(unseen(),['other','other-sender']);
 const sync=JSON.parse(await post('/inbox-sync',{thread}));
 assert(!sync.html.includes('Mark as read'));assert(sync.html.includes('Unread · 2'));
 console.log('PASS racing inbound, repeated click, client isolation, stale epoch, unread filter and sync');
} finally {
 clearTimeout(timer);
 if(child.exitCode===null && child.signalCode===null){const closed=once(child,'close');child.kill();await closed;}
 reg?.close();ws?.close();rmSync(tmp,{recursive:true,force:true,maxRetries:5});
}


