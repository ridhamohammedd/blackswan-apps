// Offline fixtures only. Requires two locally signed test desktop builds, 5.6.1 and 5.6.2.
import {readFileSync as read,writeFileSync as write,existsSync,mkdtempSync,rmSync,mkdirSync,copyFileSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {tmpdir} from 'node:os';
import {spawn,execFileSync} from 'node:child_process';
import {once} from 'node:events';
import http from 'node:http';
import {createHmac,randomBytes,createPublicKey,scryptSync} from 'node:crypto';
import {DatabaseSync} from 'node:sqlite';
import assert from 'node:assert/strict';
import {verifyBinary,key64,eligible,digest} from '../server/trust.mjs';
import {offer,report,receive,replace} from '../server/client.mjs';
const here=process.cwd(),kit=resolve(process.argv[2]||'build/test'),root=mkdtempSync(join(tmpdir(),'bs-center-'));
const bin=v=>join(kit,'out','BlackSwanTeam-'+v+'.exe'),a=process.argv[3]||'5.6.1',b=process.argv[4]||'5.6.2',x=read(bin(a)),y=read(bin(b)),pub=read(join(kit,'update-public.pem')),trust=key64(createPublicKey(pub));
const first=verifyBinary(x,pub),second=verifyBinary(y,pub);
const test=read(join(kit,'out','BlackSwan-Team-Setup-'+a+'.exe'));
assert(test.includes(x)&&test.includes(Buffer.from(first.sha256.toUpperCase(),'utf16le')));
assert.throws(()=>verifyBinary(test,pub));
console.log('PASS installer embeds the signed desktop and pins its checksum, setup is not a desktop release');
const origin='https://team.invalid',name='synthetic',pwd=randomBytes(24).toString('hex'),salt=randomBytes(16);
write(join(root,'owner.json'),JSON.stringify({username:name,name,password_hash:salt.toString('hex')+':'+scryptSync(pwd,salt,64).toString('hex')}));
write(join(root,'update-public.pem'),pub);
const port=18897;
const clock=join(root,'offset-ms');
let ms=0,owner;
write(clock,'0');
const child=spawn(process.execPath,['--import',resolve('tests/clock.mjs'),resolve('server/app.mjs')],{cwd:root,env:{PATH:process.env.PATH,BLACKSWAN_PORT:String(port),BLACKSWAN_PUBLIC_URL:origin,BLACKSWAN_OWNER_FILE:'owner.json',BLACKSWAN_DATA_KEY:randomBytes(32).toString('base64')},stdio:['ignore','pipe','inherit']});
let db;
async function call(path,body,actor={},type='application/x-www-form-urlencoded'){
 const payload=body===undefined?null:Buffer.isBuffer(body)?body:Buffer.from(new URLSearchParams(body).toString());
 return new Promise((ok,no)=>{
  const r=http.request({hostname:'127.0.0.1',port,path,method:payload?'POST':'GET',headers:{...actor.headers,Host:'team.invalid',Origin:origin,Cookie:actor.cookie||'','X-CSRF-Token':actor.csrf||'','Content-Type':type,'Content-Length':payload?.length||0}},res=>{
   const arr=[];res.on('data',b=>arr.push(b));res.on('error',no);res.on('end',()=>ok({status:res.statusCode,body:Buffer.concat(arr),headers:res.headers}));
  });r.on('error',no);r.end(payload);
 });
}
function nextCode(secret){
 ms+=30000;write(clock,String(ms));
 const bits=[...secret].map(c=>'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'.indexOf(c).toString(2).padStart(5,'0')).join('');
 const key=Buffer.from(bits.match(/.{8}/g).map(x=>parseInt(x,2)));
 const buf=Buffer.alloc(8);buf.writeBigUInt64BE(BigInt(Math.floor((new Date().getTime()+ms)/30000)));
 const mac=createHmac('sha1',key).update(buf).digest();
 return String((mac.readUInt32BE(mac.at(-1)&15)&0x7fffffff)%1000000).padStart(6,'0');
}
async function login(username){
 const args={username,password:pwd};
 let r=await call('/login',args);
 const pc=r.headers['set-cookie'][0].split(';')[0];
 if(owner){
  assert.match(r.body.toString(),/Approval requested/);
  const {id}=db.prepare("SELECT d.id FROM devices d JOIN users u ON d.uid=u.id WHERE u.username=? AND d.state='pending'").get(username);
  assert.equal((await call('/security',{op:'approve',id,csrf:owner.csrf},owner)).status,303);
  r=await call('/login',args,{cookie:pc});
  assert.equal(r.status,303);
  const sessionCookie=r.headers['set-cookie'][0].split(';')[0];
  return {cookie:pc+'; '+sessionCookie,sessionCookie};
 }
 const page=r.body.toString(),secret=page.match(/<code[^>]*>([A-Z2-7]{32})</)[1],challenge=page.match(/name="challenge" value="([^"]+)/)[1];
 const otp=nextCode(secret);
 r=await call('/factor',{challenge,otp},{cookie:pc});
 assert.equal(r.status,200);
 const sessionCookie=r.headers['set-cookie'][0].split(';')[0],cookie=pc+'; '+sessionCookie;
 const csrf=(await call('/choose',undefined,{cookie})).body.toString().match(/name="bs-csrf" content="([^"]+)/)?.[1];
 return {cookie,csrf,secret,otp,sessionCookie};
}
function packet(exe,v){
 const meta=Buffer.from(JSON.stringify({version:v,notes:'Test release',changes:'Fixture',mandatory:false}));
 const size=Buffer.alloc(4);size.writeUInt32BE(meta.length);return Buffer.concat([size,meta,exe]);
}
const feed='/desktop-release/v2';
try{
 await once(child.stdout,'data');
 db=new DatabaseSync(join(root,'data/profiles.db'));
 db.exec('UPDATE users SET temporary=0');
 owner=await login(name);assert(owner.csrf);
 for(const [username,role] of [['employee','employee'],['admin','admin'],['publisher','admin']]){
  await call('/create-user',{username,name:username,password:pwd,role,cap:username==='admin'?'monitor':'updates',csrf:owner.csrf},owner);
 }
 db.exec('UPDATE users SET temporary=0');
 const emp=await login('employee'),admin=await login('admin'),publisher=await login('publisher');
 publisher.csrf=(await call('/updates',undefined,publisher)).body.toString().match(/name="bs-csrf" content="([^"]+)/)?.[1];
 assert(publisher.csrf);
 assert.equal(db.prepare('select count(*) n from factors').get().n,1);
 assert.equal((await call('/resume?afterUpdate=1',undefined,emp)).status,303);
 for(const who of [emp,admin,{}]){
  assert.equal((await call('/updates',undefined,who)).status,403);
  assert.equal((await call('/updates/upload',Buffer.from('fixture'),who,'application/octet-stream')).status,403);
 }
 assert.equal((await call('/updates/withdraw',{version:a},{cookie:owner.cookie})).status,400);
 console.log('PASS owner permission grant, authorized admin, restricted admin, employee, anonymous and CSRF checks');
 const upload=async(file,v,expect)=>{const r=await call('/updates/upload',packet(file,v),publisher,'application/octet-stream');assert.equal(r.status,expect,r.body.toString().slice(0,140))};
 const rev=()=>db.prepare("SELECT coalesce(max(id),0) n FROM desktop_events WHERE operation!='upload'").get().n;
 const action=async(op,v,status=200,extra={})=>{const r=await call('/updates/'+op,{scope:"all",version:v,revision:rev(),otp:nextCode(owner.secret),...extra},owner);assert.equal(r.status,status,r.body.toString().slice(0,160))};
 const bad=Buffer.from(x);bad[500000]^=3;
 await upload(bad,a,400);await upload(x,b,400);await upload(x,a,200);await upload(x,a,400);
 assert.equal((await call(feed)).status,204);
 for(const otp of ['',owner.otp]){
  assert.equal((await call('/updates/publish',{version:a,revision:rev(),otp},owner)).status,400);
  assert.equal((await call(feed)).status,204);
 }
 assert.equal((await call('/updates',undefined,{cookie:owner.sessionCookie})).status,403);
 assert.equal((await call('/security',undefined,publisher)).status,403);
 console.log('PASS device binding, owner-only security, missing and reused release codes denied');
 await action('publish',a);
 assert.equal(JSON.parse((await call(feed)).body).mandatory,false);
 await upload(y,b,200);assert.equal(JSON.parse((await call(feed)).body).version,a);
 if(process.env.CHROME_BIN){
  for(const [file,who] of [['owner',owner],['admin',publisher]])write(join(root,file),(await call('/updates',undefined,who)).body);
  for(const file of ['updates.js','launch.js','desktop-entry','resume'])write(join(root,file),(await call('/'+file,undefined,file==='updates.js'?owner:{})).body);
  write(join(root,'login'),(await call('/resume')).body);
  execFileSync('python3',['tests/dialog565.py',root],{stdio:'inherit'});
 }
 assert.equal((await call('/resume',undefined,emp)).status,200);
 assert.equal((await call('/resume?afterUpdate=1',undefined,emp)).status,200);
 const publishCode='123456';
 const publish=await call('/updates/publish',{version:b,revision:rev(),scope:'all',password:pwd,mode:'required'},publisher);
 assert.equal(publish.status,200);
 assert.equal((await call('/updates/withdraw',{version:b,revision:rev(),otp:publishCode},publisher)).status,400);
 assert.equal(JSON.parse((await call(feed)).body).version,b);
 const device=db.prepare("SELECT d.id FROM devices d JOIN users u ON d.uid=u.id WHERE u.username='publisher'").get();
 await call('/security',{op:'revoke',id:device.id,csrf:owner.csrf},owner);
 assert.equal((await call('/updates/upload',Buffer.from('x'),publisher,'application/octet-stream')).status,403);
 assert.equal((await call(feed+'/'+first.sha256+'.exe')).status,404);
 console.log('PASS staged isolation, invalid bytes, wrong version, duplicates, optional and mandatory publication');
 mkdirSync(join(root,'pc'));process.chdir(join(root,'pc'));
 const target=resolve('BlackSwanTeam.exe'),source=resolve('download.tmp');
 write(target,x);write('team-server-address.txt',origin);write('preferences','keep');
 const native=globalThis.fetch;Date.now=()=>new Date().getTime()+ms;
 globalThis.fetch=async(url,opts={})=>{
  assert(url.startsWith(origin+'/'));
  const r=await call(url.slice(origin.length),opts.body,{headers:opts.headers});
  return new Response(r.status===204?null:r.body,{status:r.status});
 };
 await report(origin,a,'ready');
 const targetID=db.prepare('SELECT device FROM desktop_fleet').get().device;
 await action('withdraw',b);
 await action('publish',b,200,{scope:'selected',target:targetID,mode:'required'});
 assert.equal((await call(feed)).status,204);
 const pilot=await offer(origin,a,trust);
 assert.equal(pilot.version,b);assert(!pilot.targets);
 assert.equal((await call(feed+'/'+pilot.sha256+'.exe')).status,204);
 const original=read('installation.pem');rmSync('installation.pem');
 await report(origin,a,'ready');assert.equal(await offer(origin,a,trust),null);
 write('installation.pem',original);
 console.log('PASS selected PC, excluded PC, anonymous feed and binary denial');
 const m=await offer(origin,a,trust);assert.equal(m.version,b);assert.equal(m.mandatory,true);
 assert(await report(origin,a,'pending',b));
 assert.match((await call('/updates',undefined,owner)).body.toString(),/class="Pending"/);
 const liveFetch=globalThis.fetch;
 for(const corrupt of [false,true]){
  globalThis.fetch=async()=>new Response(corrupt?bad:y.subarray(0,65536));
  await assert.rejects(receive(origin,m,source,()=>{},trust));assert(!existsSync(source));assert.equal(digest(read(target)),first.sha256);
 }
 globalThis.fetch=liveFetch;
 const progress=[];await receive(origin,m,source,p=>progress.push(p.percent),trust);
 assert.equal(progress.at(-1),100);
 const job={target,source,m,current:a};
 const starts=[];
 assert.equal(await replace(job,async(file,v)=>{starts.push(v);if(v===b)throw Error('Simulated startup failure')},trust),false);
 assert.deepEqual(starts,[b,a]);assert.equal(digest(read(target)),first.sha256);
 assert(await report(origin,a,'failed',b));
 assert.match((await call('/updates',undefined,owner)).body.toString(),/class="Failed"/);
 await receive(origin,m,source,()=>{},trust);
 assert(await replace(job,async(file,v)=>assert.equal(v,b),trust));
 assert.equal(digest(read(target)),second.sha256);
 assert.equal(await offer(origin,b,trust),null);
 assert(await report(origin,b,'ready'));
 assert.match((await call('/updates',undefined,owner)).body.toString(),/class="Updated"/);
 console.log('PASS download, interruption, corruption, rollback on simulated launch failure, replacement, status reports');
 await action('publish',b,200,{mode:'required'});assert.equal(JSON.parse((await call(feed)).body).version,b); await action('publish',a,400);await action('rollback',a,400,{approval:'bad'});
 const approval=execFileSync(process.execPath,[join(here,'tools/sign.mjs'),'rollback',b,bin(a)],{cwd:kit}).toString().trim();
 await action('rollback',a,200,{approval});
 const back=await offer(origin,b,trust);assert.equal(back.version,a);assert(!eligible({...back,rollback:null},b));
 await receive(origin,back,source,()=>{},trust);
 assert(await replace({...job,current:b,m:back},async()=>{},trust));
 assert.equal(digest(read(target)),first.sha256);
 await action('withdraw',a);assert.equal((await call(feed)).status,204);
 assert.equal(read('preferences','utf8'),'keep');assert.equal(read('team-server-address.txt','utf8'),origin);
 assert.equal(db.prepare('select count(*) n from users').get().n,4);
 assert.equal(db.prepare('pragma quick_check').get().quick_check,'ok');
 assert(db.prepare("select count(*) n from audit where action like 'desktop-%'").get().n>=10);
 console.log('PASS signed rollback, downgrade rejection, withdrawal, permissions and audit history');
 globalThis.fetch=native;
}finally{process.chdir(here);db?.close();child.kill();await once(child,'close');rmSync(root,{recursive:true,force:true})}
