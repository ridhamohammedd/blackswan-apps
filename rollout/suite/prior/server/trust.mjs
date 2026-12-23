// Shared between the offline publisher, hosted API and desktop verifier.
import {createPublicKey,createHash,verify} from 'node:crypto';
export const product='BlackSwan-Team-Windows-x64/1';
export const MAX=160*1024*1024;
export const digest=b=>createHash('sha256').update(b).digest('hex');
export const valid=v=>typeof v==='string'&&/^(?:[1-9]\d{0,3})\.(?:0|[1-9]\d{0,3})\.(?:0|[1-9]\d{0,3})$/.test(v);
export const compare=(a,b)=>a.split('.').reduce((d,n,i)=>d||Number(n)-Number(b.split('.')[i]),0);
export function check(ok,why='Release validation failed'){if(!ok)throw Error(why)}
export function key64(key){
 const pub=key.type==='public'?key:createPublicKey(key);
 check(pub.asymmetricKeyType==='ed25519','Expected Ed25519 public key');
 return pub.export({type:'spki',format:'der'}).toString('base64');
}
export const publicFrom=b64=>createPublicKey({key:Buffer.from(b64,'base64'),format:'der',type:'spki'});
const marker='BS-DESKTOP-'+'IDENTITY-v1|';
export function identity(version){
 check(valid(version)&&compare(version,'5.6.0')>=0,'Use version 5.6.0 or newer');
 return marker+version+'|'+'_'.repeat(60)+'|'+'_'.repeat(88)+'|END-BS';
}
export function inspect(file){
 check(file.length>10000000&&file.length<=MAX&&file.toString('ascii',0,2)==='MZ','Choose a BlackSwan desktop EXE');
 const pe=file.readUInt32LE(60);
 check(pe+32<file.length&&file.readUInt32LE(pe)===17744&&file.readUInt16LE(pe+4)===0x8664&&file.readUInt16LE(pe+24)===523,'Expected an x64 Windows executable');
 const start=file.indexOf(marker);
 check(start>0&&start===file.lastIndexOf(marker),'Missing or ambiguous desktop identity');
 const [version,key,signature,end]=file.toString('latin1',start+marker.length,start+240).split('|');
 check(valid(version)&&compare(version,'5.6.0')>=0&&key.length===60&&signature.length===88&&end.startsWith('END-BS'),'Invalid build identity');
 const keyOffset=start+marker.length+version.length+1,sigOffset=keyOffset+61;
 const [major,minor,build]=version.split('.').map(Number);
 const fixed=Buffer.alloc(16);
 [0xfeef04bd,65536,major*65536+minor,build*65536].forEach((x,i)=>fixed.writeUInt32LE(x,i*4));
 check(file.includes(fixed)&&file.includes(Buffer.from('BlackSwanTeam.exe','utf16le'))&&file.includes(Buffer.from("const VERSION='"+version+"'")),'Resource and Windows versions must match');
 return {version,key,signature,keyOffset,sigOffset};
}
export function unsignedHash(bytes,offset){
 return createHash('sha256').update(bytes.subarray(0,offset)).update('_'.repeat(88)).update(bytes.subarray(offset+88)).digest('hex');
}
export const proof=(version,bytes,hash)=>Buffer.from(JSON.stringify([product,version,bytes,hash]));
export const rollbackProof=(from,to,sha)=>Buffer.from(JSON.stringify([product,'rollback',from,to,sha]));
export function verifyBinary(file,publicKey){
 const key=publicKey.type==='public'?publicKey:createPublicKey(publicKey);
 const info=inspect(file),{version,signature,sigOffset}=info;
 check(key64(key)===info.key,'Wrong update signing key');
 const hash=unsignedHash(file,sigOffset);
 check(verify(null,proof(version,file.length,hash),key,Buffer.from(signature,'base64')),'Invalid desktop signature');
 return {product,version,bytes:file.length,sha256:digest(file),hash,signature};
}
export function verifyOffer(m,key){
 check(m?.product===product&&valid(m.version)&&compare(m.version,'5.6.0')>=0&&Number.isInteger(m.bytes)&&m.bytes>10000000&&m.bytes<=MAX&&typeof m.mandatory==='boolean'&&/^[a-f0-9]{64}$/.test(m.sha256)&&/^[a-f0-9]{64}$/.test(m.hash),'Incompatible version');
 check(verify(null,proof(m.version,m.bytes,m.hash),key,Buffer.from(m.signature,'base64')),'Invalid offer signature');
 if(m.rollback){
  check(valid(m.rollback.from)&&compare(m.rollback.from,m.version)>0&&verify(null,rollbackProof(m.rollback.from,m.version,m.sha256),key,Buffer.from(m.rollback.signature,'base64')),'Invalid rollback approval');
 }
 return m;
}
export function eligible(m,current,highest=current){
 if(m.version===current)return false;
 if(compare(m.version,current)<0)return m.rollback?.from===current;
 return compare(m.version,highest)>=0;
}
