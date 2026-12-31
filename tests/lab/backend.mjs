import './deny.mjs'
import {laboratory} from './model.mjs'
import {openDashboards} from '../../server/dashboard.mjs'
import {DatabaseSync} from 'node:sqlite'
import {mkdtempSync,mkdirSync,rmSync} from 'node:fs'
import {randomUUID,createHash} from 'node:crypto'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import assert from 'node:assert/strict'
const root=process.cwd(),form=fields=>new URLSearchParams(fields)
const phone=i=>'0770'+String(i).padStart(7,'0')
const start=performance.now()
let previous
for(let pass=1;pass<=2;pass++){
 const dir=mkdtempSync(join(tmpdir(),'bs-lab-'))
 process.chdir(dir);mkdirSync('data')
 const registry=new DatabaseSync('data/profiles.db')
 const id=randomUUID(), calls=new Set()
 const session='opaque-fixture'
 let allowed=true
 const services={limit:k=>k==='rate'?3:1000,notify(){},audit(){},saveSender(){},loadSender(){},
  quota(){assert(allowed)},canStillSend:()=>allowed,resolveSession:()=>allowed?session:null,
  staff:()=>[{id:1,name:'Synthetic'}],seal:()=>'<ciphertext>'}
 const api=openDashboards(registry,services)
 registry.prepare('INSERT INTO profiles(id,name) VALUES(?,?)').run(id,'Fixture')
 const ws=api.workspace(id),db=new DatabaseSync('data/client-'+id+'.db')
 const action=(route,f)=>ws.action('/'+route,f instanceof URLSearchParams?f:form(f),1,session)
 const one=sql=>db.prepare(sql).get()
 assert.equal(api.busy(),false)
 try{
  await action('configure',{version:'v24.0',sender:'123456',token:'offline-fixture',limit:1000,waba:'123456'})
  await assert.rejects(action('import',{phones:phone(2)}),/consent/)
  const lab=laboratory()
  const rows=lab.contacts.map((c,i)=>({...c,number:c.valid?phone(i):'invalid-'+i}))
  for(const source of ['North','South','Coast']){
   const payload={source,phones:rows.filter(c=>c.lists.includes(source)).map(c=>c.number).join('\n'),consent:'on'}
   await action('import',payload)
   await assert.rejects(action('import',payload),/already/)
  }
  await action('suppress',{phones:rows.filter(c=>c.blocked).map(c=>c.number).join('\n')})
  await action('import',{source:'Later',consent:'on',phones:phone(10)})
  assert.equal(one('SELECT count(*) n FROM suppressed').n,15)
  const input=form({label:'Fixture',template:'welcome',lang:'en',audience:300,source:'North',operation_id:randomUUID()})
  input.append('source','South')
  const p=ws.preview(input),invalid=rows.length-one('SELECT count(*) n FROM contacts').n
  assert.deepEqual([p.unique+invalid,p.duplicates,invalid,p.suppressed,p.eligible,p.selected,p.cost],[350,100,10,15,325,300,900])
  const excluded=new URLSearchParams(input);excluded.append('exclude','North')
  assert.equal(ws.preview(excluded).eligible,100)
  input.set('preview_id','stale')
  await assert.rejects(action('create',input),/changed/)
  input.set('preview_id',p.preview_id)
  await Promise.all([action('create',input),action('create',input)])
  assert.equal(one('SELECT count(*) n FROM campaigns').n,1)
  input.set('label','different')
  await assert.rejects(action('create',input),/changed/)
  const batch={id:1,wave:1,wave_token:one('SELECT token FROM waves').token,confirm:'SEND',size:1}
  const timed={...batch,time_zone:'Asia/Baghdad',local_time:'2037-01-15T10:00',offset:'+03:00'}
  await assert.rejects(action('batch',{...timed,offset:'+02:00'}),/offset/)
  await assert.rejects(action('batch',{...timed,time_zone:'America/New_York',local_time:'2037-03-08T02:30',offset:'-05:00'}))
  await action('batch',timed)
  const j=one('SELECT * FROM scheduled')
  assert.equal(j.due,Date.parse('2037-01-15T07:00Z'))
  const control=control=>action('schedule-control',{control,ref:j.ref,revision:one('SELECT revision FROM scheduled').revision})
  await control('pause');await api.tick();assert(!calls.size)
  await control('resume');await control('cancel')
  await action('batch',{...timed,operation_id:randomUUID()})
  db.prepare("UPDATE scheduled SET due=? WHERE state='waiting'").run(Date.now()-100)
  allowed=false;await api.tick();assert.equal(one("SELECT count(*) n FROM scheduled WHERE state='paused'").n,1)
  allowed=true
  globalThis.fetch=async(url,opt)=>{
   const {to}=JSON.parse(opt.body)
   if(calls.has(to))throw Error('Duplicate')
   calls.add(to)
   return calls.size>270?Response.json({error:{code:400}},{status:400}):Response.json({messages:[{id:'m'+calls.size}]})
  }
  await action('schedule-control',{ref:one("SELECT ref FROM scheduled WHERE state='paused'").ref,revision:one("SELECT revision FROM scheduled WHERE state='paused'").revision,control:'resume'})
  await api.tick();assert.equal(calls.size,1)
  for(let i=1;i<300;i++){await action('batch',batch);while(ws.busy())await new Promise(setImmediate)}
  assert.equal(calls.size,300)
  const jobs=db.prepare('SELECT * FROM jobs ORDER BY rowid').all()
  assert.equal(jobs.filter(j=>j.attempted).length,300)
  const event={metadata:{phone_number_id:'123456'},statuses:[],messages:[]}
  for(const [i,j] of jobs.slice(0,270).entries()){
   event.statuses.push({id:j.detail,status:i<180?'read':'delivered'},{id:j.detail,status:'sent'},{id:j.detail,status:'failed'})
   if(i<60)event.messages.push({id:'r'+i,from:j.phone,context:{id:j.detail},text:{body:'yes'}})
  }
  ws.ingest(event);ws.ingest(event)
  const report=ws.report(1)
  const m=ws.metrics(form({campaign_ids:1}))
  assert.deepEqual([m.people,m.entries,m.sent,m.received,m.opened,m.answered,m.rejected,m.uncertain,m.response_pct,m.read_pct,m.estimated_usd],[300,300,270,270,180,60,30,0,20,66.67,9])
  assert.equal(ws.metrics(form({until:'2000-01-01'})).read_pct,null)
  assert.equal(ws.outcome(1,input.get('operation_id')),300)
  assert.equal(ws.outcome(2,input.get('operation_id')),null)
  const totals=['sent','received','opened','answered'].map(k=>report.reduce((a,r)=>a+r[k],0))
  totals.push(report.filter(r=>r.status==='rejected').length,p.eligible-calls.size)
  assert.deepEqual(totals,[270,270,180,60,30,25])
  assert.equal(one('SELECT count(*) n FROM receipts WHERE failed IS NOT NULL').n,0)
  assert.equal(one('SELECT count(*) n FROM messages WHERE outgoing=0').n,60)
  const thread=one('SELECT min(seq) n FROM messages').n
  const edit={thread,assignee:1,note:'Staff only',draft:'Unsent',revision:0,quick:'Welcome'}
  await action('manage-chat',edit)
  await assert.rejects(action('manage-chat',edit),/changed/)
  assert.equal(one("SELECT count(*) n FROM messages WHERE body IN ('Staff only','Unsent')").n,0)
  assert.equal(one('SELECT count(*) n FROM notes').n,1)
  const originalQuota=services.quota,originalFetch=globalThis.fetch
  let charges=0,attempts=0
  services.quota=(...args)=>{if(args[4])charges++}
  globalThis.fetch=async()=>{attempts++;throw Error('mock lost response')}
  const reply={thread,reply:'Synthetic response',thread_revision:1,operation_id:randomUUID()}
  await assert.rejects(action('reply',{...reply,thread_revision:0}),/changed/)
  assert.equal(charges,0)
  await assert.rejects(action('reply',reply))
  await assert.rejects(action('reply',reply),/owner review/)
  assert.equal(registry.prepare("UPDATE dispatch_log SET state='reviewed' WHERE state='review' AND kind='reply'").run().changes,1)
  await assert.rejects(action('reply',reply),/prior reply/)
  assert.deepEqual(ws.outcome(1,reply.operation_id),{state:'unconfirmed'})
  assert.equal(ws.outcome(2,reply.operation_id),null)
  assert.deepEqual([attempts,charges],[1,1])
  const test={template:'offer',lang:'en',phone:phone(990),operation_id:randomUUID()}
  await action('test',test)
  await assert.rejects(action('test',test),/owner review/)
  assert.equal(registry.prepare("UPDATE dispatch_log SET state='reviewed' WHERE state='review' AND kind='test'").run().changes,1)
  await assert.rejects(action('test',test),/already/)
  assert.deepEqual(ws.outcome(1,test.operation_id),{state:'uncertain'})
  assert.deepEqual([attempts,charges],[2,2])
  services.quota=originalQuota;globalThis.fetch=originalFetch
  const at=offset=>ws.schedulePreview(form({time_zone:'America/New_York',local_time:'2037-11-01T01:30',offset})).due
  assert.equal(at('-05:00')-at('-04:00'),3600000)
  console.log('PASS assignment change, lost reply and test response, one attempt and charge per operation, DST overlap')
  const draft={intent:'save',lang:'en',template:'test',body:'Hi {{1}}',footer:'Team'}
  await assert.rejects(action('save-draft',draft),/sequential/)
  await action('save-draft',{...draft,samples:'Sam'})
  assert.equal(ws.draftById(1).status,'DRAFT')
  db.exec("UPDATE compositions SET status='APPROVED',meta_id='12345',waba='123456' WHERE id=1")
  const follow=form({parent:1,label:'One reminder',composition:1,params:'Sam',audience:1,reminder:'on'})
  assert.equal(ws.preview(follow).eligible,210)
  follow.set('preview_id',ws.preview(follow).preview_id)
  await action('create',follow)
  await assert.rejects(action('create',follow),/existing reminder/)
  const target=one('SELECT phone FROM jobs WHERE campaign=2').phone
  ws.ingest({metadata:event.metadata,messages:[{id:'late',from:target,text:{body:'answered late'}}]})
  globalThis.fetch=async url=>{assert(url.endsWith('?fields=status'));return Response.json({status:'APPROVED'})}
  await action('batch',{id:2,size:1,confirm:'SEND'})
  while(ws.busy())await new Promise(setImmediate)
  assert.equal(one('SELECT status FROM jobs WHERE campaign=2').status,'suppressed')
  assert.equal(one('SELECT attempted FROM jobs WHERE campaign=2').attempted,null)
  console.log('PASS separate one-time reminder, 210 nonresponders, late response stops dispatch')
  // A delayed approval response must not override a more recent webhook.
  let sentAfterChange=false
  globalThis.fetch=async url=>{
    if(url.endsWith('?fields=status')){
      ws.templateEvent({message_template_id:'12345',event:'PAUSED'})
      return Response.json({status:'APPROVED'})
    }
    sentAfterChange=true
    throw Error('unexpected simulated send')
  }
  await assert.rejects(action('test',{phone:phone(990),composition:1,params:'Sam',operation_id:randomUUID()}))
  assert.equal(sentAfterChange,false)
  assert.equal(ws.draftById(1).status,'PAUSED')
  const opt=form({template:'offer',lang:'en',label:'Consent test',audience:3})
  opt.set('preview_id',ws.preview(opt).preview_id)
  await action('create',opt)
  const [a,b,c]=db.prepare('SELECT phone FROM jobs WHERE campaign=3 ORDER BY rowid').all().map(x=>x.phone)
  const inbound={metadata:event.metadata,messages:[
   {id:'stop1',from:a,text:{body:' Stop! '}},
   {id:'stop2',from:b,interactive:{button_reply:{title:'إلغَاء الاشتراك'}}},
   {id:'keep',from:c,text:{body:'Is there a bus stop?'}}]}
  ws.ingest({...inbound,metadata:{phone_number_id:'123457'}})
  assert.equal(one("SELECT count(*) n FROM jobs WHERE campaign=3 AND status='pending'").n,3)
  ws.ingest(inbound);ws.ingest(inbound)
  assert.equal(one("SELECT count(*) n FROM jobs WHERE campaign=3 AND status='suppressed'").n,2)
  assert.equal(one("SELECT count(*) n FROM jobs WHERE campaign=3 AND status='pending'").n,1)
  await action('import',{source:'Reimport',consent:'on',phones:a})
  await assert.rejects(action('test',{...test,phone:a,operation_id:randomUUID()}),/opt-out/)
  await assert.rejects(action('reply',{thread:one("SELECT seq FROM messages WHERE mid='stop2'").seq,reply:'Demo'}),/opted out/)
  assert.equal(sentAfterChange,false)
  console.log('PASS approval change during refresh, English/Arabic opt-outs, sender scope, duplicate callbacks, reimport and reply block')
  const fingerprint=createHash('sha256').update(JSON.stringify([...calls])).digest('hex')
  if(previous)assert.equal(fingerprint,previous)
  previous=fingerprint
  console.log('PASS',pass,'1000 contacts, 350 candidates, 100 overlaps, 10 invalid, 15 suppressed, 325 eligible, 300 attempts, sent/received/read/replies/failed/remaining',totals,'order',fingerprint)
 }finally{db.close();ws.close();registry.close();process.chdir(root);rmSync(dir,{recursive:true,force:true,maxRetries:5})}
}
console.log('Two runs ms',Math.round(performance.now()-start),'peak RSS KiB',process.resourceUsage().maxRSS)
