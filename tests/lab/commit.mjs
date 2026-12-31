import './deny.mjs';
import {openDashboards} from '../../server/dashboard.mjs';
import {DatabaseSync} from 'node:sqlite';
import {mkdtempSync,mkdirSync,rmSync,existsSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {spawnSync} from 'node:child_process';
import assert from 'node:assert/strict';
const [kind,point,phase]=process.argv.slice(2);
if(!phase){
 for(const kind of ['batch','test','reply'])for(const point of ['inside','between','after']){
  const cwd=mkdtempSync(join(tmpdir(),'r3-commit-'));
  try{
   for(const step of ['crash','verify']){
    const r=spawnSync(process.execPath,[process.argv[1],kind,point,step],{cwd,stdio:'inherit',timeout:12000});
    assert.equal(r.status,step==='crash'?73:0);
   }
   console.log('PASS',kind,point);
  }finally{rmSync(cwd,{recursive:true,force:true})}
 }
}else{
 const start=phase==='crash';
 if(start)mkdirSync('data');
 const registry=new DatabaseSync('data/profiles.db'),id='default';
 registry.exec('CREATE TABLE IF NOT EXISTS charges(actor INTEGER)');
 const api=openDashboards(registry,{limit:()=>1000,notify(){},audit(){},saveSender(){},loadSender:()=>start?null:'offline-fixture',resolveSession:()=>'session',canStillSend:()=>true,staff:()=>[],
 quota(actor,client,token,request,charge){
  if(!charge)return;
  const row=registry.prepare('INSERT INTO charges VALUES(?)').run(actor);
  if(start&&point==='inside')process.exit(73);
  return {chargeRow:row.lastInsertRowid};
 }});
 registry.exec("INSERT OR IGNORE INTO profiles(id,name) VALUES('default','Example')");
 const ws=api.workspace(id),db=new DatabaseSync('data/campaigns.db');
 const act=(route,body)=>ws.action('/'+route,new URLSearchParams(body),1,'session');
 const common={template:'offer',lang:'en',phone:'07701234560',operation_id:'aaaaaaaaaaaaaaaaaaaa'};
 globalThis.fetch=async()=>{writeFileSync('calls','unexpected');throw Error('unreachable')};
 if(start){
  await act('configure',{version:'v24.0',sender:'123456',token:'offline-fixture',limit:1000,waba:'123456'});
  await act('import',{phones:'07701234560\n07701234561',source:'A',consent:'on'});
  ws.ingest({metadata:{phone_number_id:'123456'},messages:[{id:'one',from:'9647701234560',type:'text',text:{body:'Hello'},timestamp:String(Math.floor(Date.now()/1000))}]});
  if(kind==='batch'){
   await act('create',{label:'Test',template:'offer',lang:'en',audience:2});
   const w=db.prepare('SELECT * FROM waves ORDER BY rowid DESC LIMIT 1').get();
   await act('batch',{id:w.campaign,wave:w.num,wave_token:w.token,confirm:'SEND',size:2,time_zone:'Asia/Baghdad',local_time:'2037-01-15T10:00',offset:'+03:00',operation_id:'bbbbbbbbbbbbbbbbbbbb'});
   db.exec("UPDATE scheduled SET due=unixepoch()*1000");
  }
  const exec=registry.exec.bind(registry);
  registry.exec=sql=>{
   if(sql==='COMMIT'&&point==='between')process.exit(73);
   exec(sql);
   if(sql==='COMMIT'&&point==='after')process.exit(73);
  };
  if(kind==='batch')await api.tick();
  else await act(kind,{...common,thread:db.prepare("SELECT seq FROM messages WHERE mid='one'").get().seq,reply:'Synthetic reply'});
  throw Error('No interruption');
 }else{
  const count=(conn,table)=>conn.prepare('SELECT count(*) n FROM '+table).get().n;
  assert.equal(count(registry,'charges'),Number(point==='after'));
  assert.equal(count(db,'dispatch_claim'),Number(point!=='inside'));
  const log=registry.prepare('SELECT * FROM dispatch_log').get();
  assert.equal(log.kind,kind);
  assert.equal(log.state,point==='after'?'review':'preparing');
  if(point!=='inside')assert.equal(db.prepare('SELECT ref FROM dispatch_claim').get().ref,log.ref);
  if(kind==='batch'){
   const row=db.prepare('SELECT * FROM scheduled').get();
   assert.equal(row.state,'paused');assert.equal(row.size,point==='inside'?2:1);
  }
  await api.tick();
  await assert.rejects(act('test',common),/owner review/);
  assert(!existsSync('calls'));
 }
}
