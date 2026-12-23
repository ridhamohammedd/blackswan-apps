// Private offline packaging. No network, server configuration or employee accounts.
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {createPublicKey,createPrivateKey} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {createInterface} from 'node:readline/promises';
import {digest,check,key64,verifyBinary} from './server/trust.mjs';
const root=path.dirname(fileURLToPath(import.meta.url));
const ready=path.join(root,'Ready-5.6.5');
const bin='BlackSwanTeam-5.6.5.exe', installer='BlackSwan-Team-Setup-5.6.5.exe';
const read=fs.readFileSync, exists=fs.existsSync;
const inside=(a,b)=>{const rel=path.relative(a,b);return !path.isAbsolute(rel)&&rel!=='..'&&!rel.startsWith('..'+path.sep)};
const real=p=>fs.realpathSync(p);
async function main(){
 console.log('BlackSwan Team 5.6.5   |   OWNER ONLY\nOffline Windows release preparation for app.blackswansystem.tech\n');
 for(const [name,sum] of Object.entries(JSON.parse(read(path.join(root,'inputs.json'))))){
  check(digest(read(path.join(root,name)))===sum,'Kit verification failed for '+name);
 }
 check(!exists(ready),'Ready-5.6.5 exists. Keep it safe. To re-export, use a clean extraction with your original key folder.');
 const rl=createInterface({input:process.stdin,output:process.stdout});
 let folder;
 try{
  console.log('Reuse your original offline signing folder. Never paste key contents. No server changes.');
  const input=(await rl.question('Path to the folder containing both original PEM files (not out): ')).trim().replace(/^"(.+)"$/,'$1');
  check(path.isAbsolute(input)&&!/^[/\\]{2}/.test(input)&&exists(input),'Enter an existing local folder path.');
  folder=real(input);
  check(!inside(real(root),folder)&&!inside(folder,real(root)),'Keep the extracted kit separate from the signing directory.');
 }finally{rl.close()}
 const secret=path.join(folder,'update-private.pem'),pub=path.join(folder,'update-public.pem');
 const app=path.join(folder,'out',bin),setup=path.join(folder,'out',installer);
 check(exists(secret)&&exists(pub),'Both original key files are required. No replacement was generated.');
 check(digest(read(pub))==='c2f0a544d9e02bda1d9ba82a0873cd2a0f53d6031f2fb1e1d08215f70ab67c3f','This key does not match the public key on your VPS. Select the original 5.6.1 signing folder.');
 {
  const a=createPrivateKey(read(secret)),b=createPublicKey(read(pub));
  check(a.asymmetricKeyType==='ed25519'&&key64(a)===key64(b),'Mismatched keys. Preserve the originals.');
 }
 if(!exists(app)&&!exists(setup))execFileSync(process.execPath,[path.join(root,'tools/prepare.mjs'),folder],{cwd:root,stdio:'inherit'});
 check(exists(app)&&exists(setup),'Missing one signed output. Retain both key files and ask the developer to inspect.');
 const key=read(pub);
 check(/^-----BEGIN PUBLIC KEY-----[\r\n]+[A-Za-z0-9+/=\r\n]+-----END PUBLIC KEY-----\s*$/.test(key.toString()),'Expected just a public key.');
 const file=read(app), outer=read(setup), info=verifyBinary(file,key);
 const template=read(path.join(root,'templates/Setup.template'));
 const {offset,length,hash}=JSON.parse(read(path.join(root,'templates/payload.json')));
 check(info.version==='5.6.5'&&file.length===length,'Wrong desktop version or size.');
 const {inspect}=await import('./server/trust.mjs');
 const normalized=Buffer.from(file),id=inspect(normalized);
 normalized.fill(95,id.keyOffset,id.keyOffset+60); normalized.fill(95,id.sigOffset,id.sigOffset+88);
 check(digest(normalized)===hash,'A different 5.6.5 build is already signed. Do not overwrite it.');
 file.copy(template,offset);
 const needle=Buffer.from(hash.toUpperCase(),'utf16le'),replacement=Buffer.from(info.sha256.toUpperCase(),'utf16le');
 check(template.includes(needle),'Installer digest slot missing.');
 for(let i=template.indexOf(needle);i>=0;i=template.indexOf(needle,i+needle.length))replacement.copy(template,i);
 check(template.equals(outer),'Installer does not match this kit and verified desktop.');
 const tmp=fs.mkdtempSync(path.join(root,'preparing-'));
 try{
  const save=(name,value)=>{const dest=path.join(tmp,name);fs.mkdirSync(path.dirname(dest),{recursive:true});fs.writeFileSync(dest,value,{flag:'wx'})};
  const hashes=[];
  for(const [name,bytes] of [['Employees/'+installer,outer],['Update-Center/'+bin,file]]){
   save(name,bytes);hashes.push(digest(bytes)+'  '+name);
  }
  save('SHA256SUMS.txt',hashes.join('\n')+'\n');
  fs.renameSync(tmp,ready);
 }finally{if(exists(tmp))fs.rmSync(tmp,{recursive:true,force:true})}
 console.log('\nVerified installer, desktop and public key.\nPublic PEM SHA-256 '+digest(key)+'\nInstaller SHA-256  '+digest(outer)+'\nBack up your signing folder separately. Share only the installer inside Employees after approval and Windows testing.');
}
main().catch(e=>{console.error('STOP: '+e.message);process.exitCode=1});
