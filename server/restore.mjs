import { readFileSync,existsSync,mkdirSync,copyFileSync,renameSync,lstatSync,readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
const packaged=process.env.BLACKSWAN_RESTORE_SNAPSHOT;
const [snapshot,confirmation]=packaged?[packaged,'--server-stopped']:process.argv.slice(2);
if(!snapshot||confirmation!=='--server-stopped'){
 console.error('Stop the BlackSwan server, then run: node restore.mjs <snapshot-directory> --server-stopped');
 process.exit(2);
}
const path=resolve(snapshot);
const manifest=JSON.parse(readFileSync(join(path,'manifest.json'),'utf8'));
const valid=/^(profiles|campaigns|client-[0-9a-f-]{36})\.db$/;
if(!Array.isArray(manifest.files)||!manifest.files.includes('profiles.db')||new Set(manifest.files).size!==manifest.files.length||
 readdirSync(path).some(name=>name.endsWith('.db')&&!manifest.files.includes(name))||
 manifest.files.some(name=>typeof name!=='string'||!valid.test(name)))throw Error('Invalid backup manifest.');
const suffix=Date.now();
const staging='data-restore-'+suffix;
const previous='data-before-restore-'+suffix;
mkdirSync(staging,{mode:0o700});
for(const name of manifest.files){
 const source=join(path,name);
 const info=lstatSync(source);
 if(!info.isFile()||info.size<100)throw Error('Missing or empty database: '+name);
 const staged=join(staging,name);
 copyFileSync(source,staged);
 const db=new DatabaseSync(staged,{readOnly:true});
 try{if(!db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' LIMIT 1").get()||db.prepare('PRAGMA quick_check').get().quick_check!=='ok')throw Error('Invalid database: '+name);}
 finally{db.close();}

}
const old=existsSync('data');
if(old)renameSync('data',previous);
try{renameSync(staging,'data');}
catch(error){if(old)renameSync(previous,'data');throw error;}
console.log('Restored '+manifest.files.length+' databases.'+(old?' Previous data preserved in '+previous+'.':''));
