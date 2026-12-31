import './deny.mjs';
import {openDashboards} from '../../server/dashboard.mjs';
import {DatabaseSync} from 'node:sqlite';
import {mkdtempSync,mkdirSync,rmSync,existsSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {spawnSync} from 'node:child_process';
import assert from 'node:assert/strict';
const cwd=mkdtempSync(join(tmpdir(),'r3-after-')),base=process.cwd()
process.chdir(cwd)
const start=true,point='post'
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

  let calls=0;
  globalThis.fetch=async()=>Response.json({messages:[{id:'mock-'+(++calls)}]});
  db.exec("CREATE TRIGGER fail_local BEFORE INSERT ON messages WHEN NEW.outgoing=1 BEGIN SELECT RAISE(ABORT,'failed local log'); END");
  await assert.rejects(act('test',common),/failed local log/);
  db.exec('DROP TRIGGER fail_local');
  console.log('after accepted provider result and failed local write',registry.prepare('SELECT state FROM dispatch_log').get().state);
  const error=await act('test',{...common,operation_id:'bbbbbbbbbbbbbbbbbbbb'}).then(()=>'',e=>e.message);
  console.log('mock calls',calls,'charges',registry.prepare('SELECT COUNT(*) n FROM charges').get().n,'guard',error);
  ws.close();db.close();registry.close();
  process.chdir(base);rmSync(cwd,{recursive:true,force:true});
  assert.equal(calls,1);
  assert.match(error,/owner review/);
 }
