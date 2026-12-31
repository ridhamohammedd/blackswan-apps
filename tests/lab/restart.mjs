import './deny.mjs'
import {openDashboards} from '../../server/dashboard.mjs'
import {DatabaseSync} from 'node:sqlite'
import {mkdtempSync,mkdirSync,rmSync,appendFileSync,readFileSync} from 'node:fs'
import {spawnSync} from 'node:child_process'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {randomUUID} from 'node:crypto'
import assert from 'node:assert/strict'
const phase=process.argv[2]
const size=Number(process.argv[3]||2)
if(!phase){
 for(const n of [1,2,3]){
 const cwd=mkdtempSync(join(tmpdir(),'restart-'))
 try{
  for(const step of n===3?['setup','rollback']:['setup','interrupt','recover']){
   const r=spawnSync(process.execPath,[process.argv[1],step,String(n)],{cwd,stdio:'inherit',timeout:15000})
   assert.equal(r.status,step==='interrupt'?73:0)
  }
 }finally{rmSync(cwd,{recursive:true,force:true})}
 }
}else{
 if(phase==='setup')mkdirSync('data')
 const registry=new DatabaseSync('data/profiles.db')
 const id='12345678-0000-4000-8000-000000000001',session='offline-fixture'
 const api=openDashboards(registry,{limit:k=>k==='rate'?3:1000,notify(){},audit(){},saveSender(){},loadSender:()=>phase==='setup'?null:'offline-fixture',quota(){},canStillSend:()=>true,resolveSession:()=>session,staff:()=>[]})
 registry.prepare("INSERT OR IGNORE INTO profiles(id,name) VALUES(?,?)").run(id,'Fixture')
 const ws=api.workspace(id),db=new DatabaseSync('data/client-'+id+'.db')
 const one=q=>db.prepare(q).get()
 const act=(route,data)=>ws.action('/'+route,new URLSearchParams(data),1,session)
 globalThis.fetch=async(url,opt)=>{
  appendFileSync('attempts',JSON.parse(opt.body).to+'\n')
  if(phase==='interrupt')process.exit(73)
  return Response.json({messages:[{id:randomUUID()}]})
 }
 if(phase==='setup'){
  await act('configure',{version:'v24.0',sender:'123456',token:'offline-fixture',limit:1000,waba:'123456'})
  await act('import',{phones:'07701234560\n07701234561\n07701234562',source:'Test',consent:'on'})
  const input={label:'Test',template:'welcome',lang:'en',audience:3,source:'Test',operation_id:randomUUID()}
  await act('create',{...input,preview_id:ws.preview(new URLSearchParams(input)).preview_id})
  const w=one('SELECT * FROM waves ORDER BY rowid DESC')
  await act('batch',{id:w.campaign,wave:w.num,wave_token:w.token,confirm:'SEND',size,time_zone:'Asia/Baghdad',local_time:'2037-01-15T10:00',offset:'+03:00',operation_id:randomUUID()})
  db.exec("UPDATE scheduled SET due=unixepoch()*1000")
 }else if(phase==='interrupt')await api.tick()
 else if(phase==='rollback'){
  db.exec("CREATE TRIGGER fail_slot BEFORE UPDATE OF size ON scheduled BEGIN SELECT RAISE(ABORT,'fixture rollback'); END")
  let calls=0
  globalThis.fetch=async()=>{calls++;throw Error('No dispatch on aborted slot')}
  await api.tick()
  assert.equal(calls,0)
  assert.equal(one('SELECT count(*) n FROM jobs WHERE attempted IS NOT NULL').n,0)
  const row=one('SELECT state,size FROM scheduled')
  assert.deepEqual([row.state,row.size],['paused',3])
  console.log('PASS failed slot write rolls back recipient and pauses with zero mock calls')
 }else{
  const j=one('SELECT * FROM scheduled')
  assert.deepEqual([j.state,j.size],[size===1?'review':'paused',size-1])
  assert.equal(one("SELECT count(*) n FROM jobs WHERE status='uncertain'").n,1)
  const race=()=>Promise.all(Array.from({length:32},()=>api.tick()))
  const calls=()=>readFileSync('attempts','utf8').trim().split('\n')
  await race();assert.equal(calls().length,1)
  const resume=()=>act('schedule-control',{ref:j.ref,revision:j.revision,control:'resume'})
  if(size===1){await assert.rejects(resume());console.log("PASS interrupted last slot requires review");process.exit(0)}
  assert.equal(registry.prepare("UPDATE dispatch_log SET state='reviewed' WHERE state='review' AND kind='batch'").run().changes,1)
  await resume();await assert.rejects(resume(),/changed/)
  await race();assert.equal(calls().length,2);assert.equal(new Set(calls()).size,2)
  assert.equal(one('SELECT state FROM scheduled').state,'finished')
  console.log('PASS interrupted dispatch, uncertain quarantine, explicit resume, stale control and 32 overlapping ticks')
 }
}
