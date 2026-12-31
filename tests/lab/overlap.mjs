// Local, single process. No real provider or customer data.
import './deny.mjs'
import {openDashboards} from '../../server/dashboard.mjs'
import {DatabaseSync} from 'node:sqlite'
import {mkdtempSync,mkdirSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {randomUUID} from 'node:crypto'
import assert from 'node:assert/strict'
const base=process.cwd(),dir=mkdtempSync(join(tmpdir(),'bs-overlap-'))
process.chdir(dir)
mkdirSync('data')
const registry=new DatabaseSync('data/profiles.db'),clients=[],attempts=new Set()
const token='synthetic-session'
let authorized=true,charges=0,duplicates=0,hold
const api=openDashboards(registry,{
 limit:k=>k==='rate'?7:1000,notify(){},audit(){},saveSender(){},loadSender(){},
 quota(...args){if(!authorized)throw Error('revoked');if(args[4])charges++},
 canStillSend:()=>authorized,resolveSession:()=>authorized?token:null,staff:()=>[]
})
globalThis.fetch=async(url,opt)=>{
 const sender=url.split('/').at(-2),phone=JSON.parse(opt.body).to,key=sender+'-'+phone
 if(attempts.has(key))duplicates++
 attempts.add(key)
 if(hold)await hold
 else await new Promise(setImmediate)
 return Response.json({messages:[{id:randomUUID()}]})
}
try{
 for(let n=0;n<8;n++){
  const id=randomUUID(),sender=String(100000+n)
  registry.prepare('INSERT INTO profiles(id,name) VALUES(?,?)').run(id,'Fixture '+n)
  const ws=api.workspace(id),db=new DatabaseSync('data/client-'+id+'.db')
  const one=q=>db.prepare(q).get(),act=(route,data)=>ws.action('/'+route,new URLSearchParams(data),1,token)
  const schedule=async(size=1)=>{
   const w=one('SELECT * FROM waves')
   await act('batch',{id:w.campaign,wave:w.num,wave_token:w.token,confirm:'SEND',size,time_zone:'Asia/Baghdad',local_time:'2037-01-15T10:00',offset:'+03:00',operation_id:randomUUID()})
   db.exec("UPDATE scheduled SET due=unixepoch()*1000 WHERE state='waiting'")
  }
  clients.push({ws,db,one,act,schedule})
  await act('configure',{version:'v24.0',sender,token:'offline-fixture',limit:1000,waba:sender})
  await act('import',{phones:Array.from({length:40},(_,i)=>String(7701000000+i)).join('\n'),source:'Test',consent:'on'})
  await act('create',{template:'example',label:'Synthetic',lang:'en',audience:40,operation_id:randomUUID()})
 }
 const race=()=>Promise.all(Array.from({length:32},()=>api.tick()))
 for(let i=0;i<30;i++){
  await Promise.all(clients.map(c=>c.schedule()))
  await race()
  assert.equal(attempts.size,(i+1)*clients.length)
  assert.equal(charges,attempts.size)
  for(const c of clients)assert.equal(c.one("SELECT count(*) n FROM scheduled WHERE state='finished' AND size=0").n,i+1)
 }
 assert.equal(duplicates,0)
 console.log('PASS 8 clients, 30 rounds, 960 overlapping tick calls, 240 unique sender-recipient attempts, no duplicate charges')
 const {db,act,schedule,one}=clients[0]
 const current=()=>one("SELECT * FROM scheduled ORDER BY rowid DESC LIMIT 1")
 const control=control=>act('schedule-control',{ref:current().ref,revision:current().revision,control})
 let release
 hold=new Promise(resolve=>{release=resolve})
 await schedule()
 const pending=clients[0].ws.tick()
 try{
  assert.equal(current().size,0)
  for(const op of ['pause','cancel'])await assert.rejects(control(op),/last attempt/)
 }finally{release();await pending;hold=null}
 assert.equal(current().state,'finished')
 await schedule(2)
 authorized=false
 await race()
 assert.equal(current().state,'paused')
 assert.equal(charges,241)
 authorized=true
 await control('resume')
 const rest=db.prepare("SELECT phone FROM jobs WHERE status='pending'").all()
 await act('suppress',{phones:rest.map(x=>x.phone).join('\n')})
 await race()
 assert.equal(current().state,'review')
 assert.equal(attempts.size,241)
 assert.equal(charges,241)
 console.log('PASS final in-flight controls, revoked access, opt-outs after scheduling, no empty resume loop')
}finally{
 for(const {db,ws} of clients){db.close();ws.close()}
 registry.close()
 process.chdir(base)
 rmSync(dir,{recursive:true,force:true,maxRetries:5})
}
