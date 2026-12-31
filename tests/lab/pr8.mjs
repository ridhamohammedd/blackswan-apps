import './deny.mjs';
import {spawnSync} from 'node:child_process';
import {openDashboards} from '../../server/dashboard.mjs';
import {DatabaseSync} from 'node:sqlite';
import assert from 'node:assert/strict';
import {mkdtempSync,mkdirSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
const folder=resolve(process.argv[2]);
const file=join(folder,'dashboard.mjs');
assert.equal(createHash('sha256').update(readFileSync(file)).digest('hex'),'d53d8fb2316bb9de761dc336d13e662387d0f24f6f5bd67a4d3f2bcef025f348');

const base=process.cwd(),tmp=mkdtempSync(join(tmpdir(),'pr8-schema-'));
process.chdir(tmp);
mkdirSync('data');
const reg=new DatabaseSync('data/profiles.db');
const svc={limit:()=>1000,loadSender:()=> 'synthetic',actorName:()=> 'Fixture',staff:()=>[],audit(){},notify(){}};
try{
 // The immutable 5.6.5 module has no workspace.close(). Scope its handles to a child.
 const child=spawnSync(process.execPath,['--import',new URL('./deny.mjs',import.meta.url).href,'--input-type=module','-e',`
 import {DatabaseSync} from 'node:sqlite';
 const old=await import(process.argv[1]);
 const reg=new DatabaseSync('data/profiles.db');
 const svc={limit:()=>1000,loadSender:()=> 'synthetic',actorName:()=> 'Fixture',staff:()=>[],audit(){},notify(){}};
 const previous=old.openDashboards(reg,svc);
 reg.exec("INSERT INTO profiles(id,name,version,sender,attempt_limit,waba) VALUES('12345678-0000-4000-8000-000000000001','Samer','v24.0','123456',200,'765432')");
 previous.workspace('12345678-0000-4000-8000-000000000001');
 reg.close();
 `,pathToFileURL(file).href],{timeout:15000,encoding:'utf8'});
 assert.equal(child.status,0,child.stderr);
 const db=new DatabaseSync('data/client-12345678-0000-4000-8000-000000000001.db');
 const query=sql=>db.prepare(sql).all();
 const phone=n=>'964770000000'+n;
 db.exec("INSERT INTO campaigns(id,label,template,lang,sender) VALUES(1,'prior','offer','ar','123456'),(2,'other','offer','ar','123457'),(3,'demo','offer','ar','123456'); UPDATE campaigns SET demo=1 WHERE id=3");
 for(const [i,status] of ['pending','sending','uncertain','accepted','rejected','accepted','accepted','pending'].entries()){
  db.prepare("INSERT INTO contacts VALUES(?,'fixture')").run(phone(i));
  db.prepare('INSERT INTO jobs(campaign,phone,status) VALUES(?,?,?)').run(i===5?2:i===6?3:1,phone(i),status);
 }
 db.prepare('INSERT INTO suppressed VALUES(?)').run(phone(7));
 db.exec("INSERT INTO messages(mid,phone,sender,outgoing,body,stamp) VALUES('fixture','9647700000000','123456',0,'مرحبا',1)");
 const wanted=['contacts','suppressed','messages','campaigns'];
 const capture=()=>wanted.map(t=>query('SELECT * FROM '+t));
 const before=capture();
 assert.equal(query("SELECT name FROM sqlite_master WHERE name IN ('jobs_by_phone','contact_names','batch_info')").length,0);
 const ws=openDashboards(reg,svc).workspace('12345678-0000-4000-8000-000000000001');
 assert.deepEqual(capture(),before);
 assert.equal(query("SELECT name FROM sqlite_master WHERE name IN ('jobs_by_phone','contact_names','batch_info')").length,3);
 assert.deepEqual(query('pragma index_info(jobs_by_phone)').map(x=>x.name),['phone','campaign','status']);
 assert.equal(query("SELECT status FROM jobs WHERE phone='9647700000001'")[0].status,'uncertain');
 db.exec("UPDATE jobs SET status='sending' WHERE phone='9647700000001'");
 const form=new URLSearchParams({label:'ضيوف',template:'offer',lang:'ar',batch_name:'جديد',audience:'2',exclude_prior:'on'});
 const plan=ws.preview(form);
 assert.deepEqual([plan.unique,plan.prior,plan.suppressed,plan.eligible,plan.selected],[8,4,1,3,2]);
 form.set('preview_id',plan.preview_id);
 await ws.action('/create',form,1,'fixture');
 assert.deepEqual(query('SELECT phone FROM jobs WHERE campaign=4 ORDER BY phone').map(x=>x.phone),[phone(4),phone(5)]);
 assert.equal(query('SELECT title FROM batch_info')[0].title,'جديد');
 for(let i=1;i<=6;i++)db.prepare("INSERT INTO compositions(name,lang,body,status,meta_id,waba) VALUES(?,'ar','hello','PENDING',?,'765432')").run('test'+i,String(i));
 let calls=0;
 globalThis.fetch=async url=>{assert(url.endsWith('?fields=status'));calls++;return Response.json({status:'APPROVED'})};
 await Promise.all([ws.checkReviews(),ws.checkReviews()]);
 await ws.checkReviews();
 assert.equal(calls,4);
 assert.equal(query("SELECT * FROM compositions WHERE status='APPROVED'").length,4);
 const persisted=capture();assert.deepEqual(persisted[3].slice(0,3),before[3]);
 ws.close();
 for(let i=0;i<2;i++){
  const w=openDashboards(reg,svc).workspace('12345678-0000-4000-8000-000000000001');
  assert.deepEqual(capture(),persisted);
  assert.equal(query('PRAGMA integrity_check')[0].integrity_check,'ok');
  assert.equal(query('SELECT count(*) n FROM batch_info')[0].n,1);
  assert.equal(query('SELECT count(*) n FROM jobs')[0].n,10);
  w.close();
 }
 db.close();
 console.log('PASS archived 5.6.5 schema, repeated opens, integrity, pending/sending/uncertain/accepted exclusions, demo and other sender isolation, limits, history and bounded mocked reviews');
}finally{reg.close();process.chdir(base);rmSync(tmp,{recursive:true,force:true})}
