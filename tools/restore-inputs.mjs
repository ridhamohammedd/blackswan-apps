import {readFileSync,existsSync,mkdirSync,writeFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {join,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
const root=fileURLToPath(new URL('../',import.meta.url));
if(!process.argv[2]) throw Error('Supply extracted BlackSwan_Master_565 path');
const manifest=readFileSync(join(root,'docs/ORIGINAL_565_SHA256.txt'),'utf8').split(/\r?\n/);
for(const name of ['release/BlackSwan_Team_Setup_5_5.exe','rollout/suite/base/node.gz']){
 const dest=join(root,name);
 const data=readFileSync(existsSync(dest)?dest:join(process.argv[2],name));
 if(!manifest.includes(createHash('sha256').update(data).digest('hex')+'  '+name))throw Error('Checksum mismatch '+name);
 if(!existsSync(dest)){mkdirSync(dirname(dest),{recursive:true});writeFileSync(dest,data,{flag:'wx'});}
 console.log('Verified '+name);
}
