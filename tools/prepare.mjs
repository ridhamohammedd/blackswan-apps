// Build both owner-signed outputs from immutable templates on an offline PC.
import {fileURLToPath} from 'node:url';
import {resolve,join,relative,isAbsolute} from 'node:path';
import {existsSync,readFileSync,mkdirSync,writeFileSync,mkdtempSync,rmSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {check,digest} from '../server/trust.mjs';
const root=fileURLToPath(new URL('../',import.meta.url)),home=resolve(process.argv[2]||'.');
const rel=relative(root,home);
check(process.argv[2]&&(isAbsolute(rel)||rel.startsWith('..')),'Select a private signing directory outside the developer package');
mkdirSync(home,{recursive:true,mode:0o700});
const sign=(...args)=>execFileSync(process.execPath,[join(root,'tools/sign.mjs'),...args],{cwd:home,stdio:'inherit'});
const dir=join(root,'templates'),location=join(dir,'payload.json'),setup=join(dir,'Setup.template');
const sums=readFileSync(join(root,'SHA256SUMS.txt'),'utf8');
for(const path of [location,setup])check(sums.includes(digest(readFileSync(path))+'  '+relative(root,path).replaceAll('\\','/')),'Template checksum mismatch');
const {offset,length,hash}=JSON.parse(readFileSync(location));
const app=readFileSync(setup).subarray(offset,offset+length);
check(app.length===length&&digest(app)===hash,'Invalid desktop template');
if(!existsSync(join(home,'update-private.pem')))sign('init');
const temp=mkdtempSync(join(home,'template-'));
try{
 const desktop=join(temp,'Desktop.template');
 writeFileSync(desktop,app);
 sign('prepare',desktop,setup);
}finally{rmSync(temp,{recursive:true,force:true})}
console.log('Signed files in',join(home,'out'));
console.log('Copy only update-public.pem to your host. Never transfer the private signing directory.');
