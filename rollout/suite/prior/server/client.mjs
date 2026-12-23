import {readFileSync,writeFileSync,renameSync,rmSync,existsSync,copyFileSync,constants} from 'node:fs';
import {open} from 'node:fs/promises';
import {hostname} from 'node:os';
import {join,dirname,basename} from 'node:path';
import {spawn} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {generateKeyPairSync,createPrivateKey,randomBytes,sign,createHash} from 'node:crypto';
import {setTimeout as wait} from 'node:timers/promises';
import {verifyOffer,verifyBinary,publicFrom,check,compare,eligible,valid,key64,digest} from './trust.mjs';
const token=()=>randomBytes(16).toString('hex');
function save(name,data){
 const part=name+'.'+token();
 writeFileSync(part,data,{mode:0o600,flag:'wx',flush:true});renameSync(part,name);
}
function highest(version){
 const value=existsSync('desktop-highest.txt')?readFileSync('desktop-highest.txt','utf8'):version;
 check(valid(value));
 if(compare(value,version)<0||!existsSync('desktop-highest.txt'))save('desktop-highest.txt',version);
 return compare(value,version)>0?value:version;
}
export async function report(host,version,stage,target=''){
 try{
  const name='installation.pem';
  if(!existsSync(name))writeFileSync(name,generateKeyPairSync('ed25519').privateKey.export({format:'pem',type:'pkcs8'}),{flag:'wx',mode:0o600});
  const key=createPrivateKey(readFileSync(name)),device=key64(key);
  const payload=JSON.stringify({device,label:hostname().slice(0,64),version,stage,target,stamp:Date.now()});
  const signature=sign(null,Buffer.from(payload),key).toString('base64');
  const r=await fetch(host+'/desktop-report',{method:'POST',body:new URLSearchParams({payload,signature}),redirect:'error',signal:AbortSignal.timeout(2400)});
  if(r.ok)return digest(device).slice(0,10);
 }catch{}
 return '';
}
function proofHeaders(route){
 if(!existsSync('installation.pem'))return {};
 const key=createPrivateKey(readFileSync('installation.pem')),stamp=String(Date.now());
 return {'x-bs-device':key64(key),'x-bs-stamp':stamp,'x-bs-proof':sign(null,Buffer.from('BlackSwan GET '+route+' '+stamp),key).toString('base64')};
}
export async function offer(host,version,trust=process.env.BS_TRUST){
 const r=await fetch(host+'/desktop-release/v2',{headers:proofHeaders('/desktop-release/v2'),signal:AbortSignal.timeout(9000),redirect:'error'});
 const high=highest(version);
 if(r.status===204)return null;
 check(r.ok);
 const chunks=[];let n=0;
 for await(const b of r.body){check((n+=b.length)<=40000);chunks.push(b)}
 const m=verifyOffer(JSON.parse(Buffer.concat(chunks)),publicFrom(trust));
 return eligible(m,version,high)?m:null;
}
export async function receive(host,m,file,progress,trust=process.env.BS_TRUST){
 const key=publicFrom(trust);
 verifyOffer(m,key);
 const r=await fetch(host+'/desktop-release/v2/'+m.sha256+'.exe',{headers:proofHeaders('/desktop-release/v2/'+m.sha256+'.exe'),signal:AbortSignal.timeout(600000),redirect:'error'});
 check(r.ok&&r.body);
 let f,n=0,last=-1;
 try{
  f=await open(file,'wx',0o600);
  const hash=createHash('sha256');
  for await(const chunk of r.body){
   n+=chunk.length;check(n<=m.bytes);
   await f.writeFile(chunk);hash.update(chunk);
   const percent=Math.floor(n*100/m.bytes);
   if(percent>last){last=percent;progress({received:n,percent})}
  }
  await f.sync();await f.close();
  check(n===m.bytes&&hash.digest('hex')===m.sha256);
  const actual=verifyBinary(readFileSync(file),key);
  check(actual.sha256===m.sha256&&actual.version===m.version);
 }catch(e){if(f){await f.close().catch(()=>{});rmSync(file,{force:true})}throw e}
}
export async function handoff(file,m,current){
 check(process.platform==='win32'&&process.env.BS_EXE);
 // Verify the installed baseline before asking the launcher to exit.
 const old=verifyBinary(readFileSync(process.env.BS_EXE),publicFrom(process.env.BS_TRUST));
 check(old.version===current&&basename(process.env.BS_EXE)==='BlackSwanTeam.exe');
 const {notes,changes,...offer}=m;
 const args={target:process.env.BS_EXE,source:file,current,m:offer,parent:process.ppid};
 const child=spawn(process.execPath,[fileURLToPath(import.meta.url),'--replace'],{
  detached:true,windowsHide:true,stdio:'ignore',env:{...process.env,BS_JOB:JSON.stringify(args)}
 });
 await new Promise((resolve,reject)=>{child.once('error',reject);child.once('spawn',resolve)});
 child.unref();
 process.stdout.write('BlackSwan verified update ready\n');
}
async function boot(target,version){
 const id=token(),ready='ready-'+id;
 const env={...process.env,BS_BOOT_ID:id,BS_NEW:version};
 delete env.BS_JOB;
 const child=spawn(target,[],{cwd:dirname(target),detached:true,stdio:'ignore',env});
 await new Promise((resolve,reject)=>{child.once('spawn',resolve);child.once('error',reject)});
 child.unref();
 for(let i=0;i<180;i++){
  if(existsSync(ready)){try{rmSync(ready,{force:true})}catch{}return}
  if(child.exitCode!==null||child.signalCode!==null)throw Error('Startup failed');
  await wait(500);
 }
 // Only the newly spawned, pre-login window is eligible for timeout recovery.
 if(child.exitCode===null)child.kill();
 await wait(1500);throw Error('Startup timeout');
}
async function retry(fn){
 for(let n=0;;n++)try{return fn()}catch(e){if(n>=24)throw e;await wait(400)}
}
export async function replace(job,start=boot,trust=process.env.BS_TRUST){
 const {target,source,m,current,parent}=job;
 const key=publicFrom(trust),part=target+'.'+token()+'.new',prior=target+'.'+token()+'.previous';
 let changed=false,closed=false;
 try{
  check(basename(target)==='BlackSwanTeam.exe');
  if(parent)for(let n=0;n<100;n++){
   try{process.kill(parent,0)}catch(e){if(e.code==='ESRCH')break;throw e}
   if(n===99)throw Error('Window still open');await wait(300);
  }
  const old=verifyBinary(readFileSync(target),key);
  check(old.version===current);closed=true;
  verifyOffer(m,key);check(eligible(m,current,highest(current)));
  copyFileSync(source,part,constants.COPYFILE_EXCL);
  const verifyNext=()=>{const b=verifyBinary(readFileSync(part),key);check(b.version===m.version&&b.sha256===m.sha256)};
  verifyNext();
  copyFileSync(target,prior,constants.COPYFILE_EXCL);
  check(digest(readFileSync(prior))===old.sha256);
  await retry(()=>renameSync(part,target));changed=true;
  check(digest(readFileSync(target))===m.sha256);
  await start(target,m.version);
  try{rmSync(prior,{force:true})}catch{}return true;
 }catch(e){
  try{save('update-error.txt',m.version+'\nInstallation failed. Previous desktop requested.')}catch{}
  if(changed){
   check(verifyBinary(readFileSync(prior),key).version===current);
   await retry(()=>renameSync(prior,target));
  }
  if(closed&&verifyBinary(readFileSync(target),key).version===current)await start(target,current);
  return false;
 }finally{rmSync(part,{force:true});rmSync(source,{force:true})}
}
if(process.argv[2]==='--replace'&&process.argv[1]===fileURLToPath(import.meta.url)){
 replace(JSON.parse(process.env.BS_JOB)).catch(()=>{process.exitCode=1});
}
