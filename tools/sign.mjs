// Use only on the trusted offline signing workstation. No network requests.
import {generateKeyPairSync,createPrivateKey,sign} from 'node:crypto';
import {readFileSync as read,writeFileSync as write,existsSync,mkdirSync} from 'node:fs';
import {join} from 'node:path';
import {key64,digest,inspect,valid,compare,verifyBinary,proof,unsignedHash,rollbackProof,identity,check} from '../server/trust.mjs';
const [op,file,arg]=process.argv.slice(2);
const save=(path,data)=>write(path,data,{mode:0o600,flag:'wx'});
function issue(exe,key){
 const i=inspect(exe);
 check(i.key==='_'.repeat(60)&&i.signature==='_'.repeat(88),'Select a fresh, unbound build');
 exe.write(key64(key),i.keyOffset,'ascii');
 const data=proof(i.version,exe.length,unsignedHash(exe,i.sigOffset));
 exe.write(sign(null,data,key).toString('base64'),i.sigOffset,'ascii');
 return verifyBinary(exe,read('update-public.pem'));
}
if(op==='init'){
 check(!existsSync('update-private.pem')&&!existsSync('update-public.pem'),'Do not replace the existing key pair');
 const {publicKey,privateKey}=generateKeyPairSync('ed25519');
 save('update-private.pem',privateKey.export({type:'pkcs8',format:'pem'}));
 save('update-public.pem',publicKey.export({type:'spki',format:'pem'}));
 console.log('Keep update-private.pem on the encrypted offline signing drive. Back it up separately.');
}else if(op==='identity'){
 save(arg,identity(file));
}else if(op==='verify'){
 console.log(verifyBinary(read(file),read('update-public.pem')));
}else if(op==='rollback'){
 const target=verifyBinary(read(arg),read('update-public.pem'));
 check(valid(file)&&compare(file,target.version)>0,'Specify the higher installed version and a prior signed desktop EXE');
 console.log(sign(null,rollbackProof(file,target.version,target.sha256),createPrivateKey(read('update-private.pem'))).toString('base64'));
}else if(op==='prepare'||op==='sign'){
 const app=read(file),prior=digest(app),kit=op==='prepare'?read(arg):null;
 const at=kit?.indexOf(app),pos=kit?.indexOf(Buffer.from(prior.toUpperCase(),'utf16le'));
 if(kit)check(at>0&&pos>0,'Installer and desktop templates must come from the same build');
 const info=issue(app,createPrivateKey(read('update-private.pem')));
 mkdirSync('out',{recursive:true,mode:0o700});
 if(kit){
  app.copy(kit,at);
  const previous=Buffer.from(prior.toUpperCase(),'utf16le');
  for(let off=pos;off!==-1;off=kit.indexOf(previous,off+previous.length))
   Buffer.from(info.sha256.toUpperCase(),'utf16le').copy(kit,off);
  check(kit.subarray(at,at+app.length).equals(app));
  save(join('out','BlackSwan-Team-Setup-'+info.version+'.exe'),kit);
 }
 save(join('out','BlackSwanTeam-'+info.version+'.exe'),app);
 console.log('Verified signed desktop',info.version,info.sha256);
}else throw Error('Usage: node sign.mjs init | prepare app.template setup.template | sign app.template | verify signed.exe | rollback fromVersion priorSigned.exe');
