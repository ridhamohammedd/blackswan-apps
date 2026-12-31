// Developer-only deterministic model. No I/O, timers, real identifiers or production imports.
export function laboratory() {
 const epoch=Date.parse('2027-01-15T06:00:00Z')
 const contacts=Array.from({length:1000},(_,i)=>({
   id:'stub-'+i, valid:i>=10, blocked:i>=10&&i<25, tags:[i%2?'East':'West'],
   lists:[...(i<250?['North']:[]),...(i>=150&&i<350?['South']:[]),...(i>=350?['Coast']:[])]
 }))
 const roles={owner:['security','publish','assign','report'],publisher:['publish','assign','report'],admin:['assign','report'],employee:['reply']}
 let now,revision,online,client,actor,records
 const state=()=>records[client]
 function blank(){return {jobs:new Map(),paused:false,notes:[],assigned:null,version:0,drafts:new Map(),receipts:new Set(),rule:null}}
 function reset(){now=epoch;revision=1;online=true;client='A';actor='owner';records={A:blank(),B:blank()}}
 reset()
 const can=grant=>roles[actor]?.includes(grant)
 function guard(ok){if(!ok)throw Error('Unavailable or stale. Refresh before retrying.')}
 function preview({lists=[],limit=0,tag='',exclude=[],move=false,nonresponders=false}={}){
   guard(Number.isSafeInteger(limit)&&limit>=0)
   const rows=contacts.filter(c=>(!lists.length||lists.some(l=>c.lists.includes(l)))&&(!tag||c.tags.includes(tag))&&!exclude.some(l=>c.lists.includes(l)))
   const counts={unique:rows.length,duplicates:0,invalid:0,blocked:0,attempted:0,pending:0,replied:0}
   let ids=[]
   for(const c of rows){
     counts.duplicates+=Math.max(0,c.lists.filter(l=>!lists.length||lists.includes(l)).length-1)
     const job=state().jobs.get(c.id)
     if(!c.valid)counts.invalid++
     else if(c.blocked)counts.blocked++
     else if(nonresponders&&job?.replied)counts.replied++
     else if(job&&job.stage!=='queued')counts.attempted++
     else{if(job)counts.pending++;if(!job||move)ids.push(c.id)}
   }
   return {...counts,eligible:ids.length,ids:ids.slice(0,limit||undefined),revision,client,actor}
 }
 function queue(p,at=now,rule=null){
   guard(online&&can('assign')&&p.client===client&&actor===p.actor&&p.revision===revision&&p.ids.length&&at>=now)
   guard(!rule||rule.stopOnReply&&rule.stopOnOptOut&&rule.hours>=1&&rule.max===1)
   state().rule=rule
   for(const id of p.ids)state().jobs.set(id,{stage:'queued',at,wave:revision})
   revision++
 }
 function control(action){
   const s=state()
   guard(online&&can('assign')&&totals().queued>0&&['pause','resume','cancel'].includes(action))
   if(action==='cancel')for(const [id,job] of s.jobs)if(job.stage==='queued')s.jobs.delete(id)
   s.paused=action==='pause';revision++
 }
 function estimate(p,rate,currency,basis){
   guard(p.revision===revision&&Number.isFinite(rate)&&rate>=0&&/^[A-Z]{3}$/.test(currency)&&basis==='selected')
   return p.ids.length*rate
 }
 function workload(){
   guard(can('assign'))
   const data=[{name:'Mira',minutes:[6,12],open:1},{name:'Sam',minutes:[8,14],open:0},{name:'Unassigned',minutes:[],open:0}]
   const incoming=totals().answered>0
   return data.map(row=>({...row,open:row.open+Number(incoming&&row.name===(state().assigned||'Unassigned')),
    median:row.minutes.length?(row.minutes[0]+row.minutes[1])/2:null}))
 }
 function event(id,kind,key){
   const s=state(),j=s.jobs.get(id)
   if(!online||!j||s.receipts.has(key)||now<j.at)return false
   const stages=['queued','sent','delivered','read']
   if(kind==='reply')j.replied=true
   else if(kind==='failed'&&stages.indexOf(j.stage)<2)j.stage='failed'
   else if(j.stage!=='failed'&&stages.indexOf(kind)>stages.indexOf(j.stage))j.stage=kind
   else return false
   s.receipts.add(key);revision++;return true
 }
 function advance(minutes){
   guard(minutes>=0);now+=minutes*60000
   if(!online||state().paused)return
   for(const [id,j] of state().jobs){
     if(j.stage!=='queued'||j.at>now)continue
     const n=Number(id.slice(5))
     if(n%10===0)event(id,'failed',id+'F')
     else{
       event(id,'sent',id+'S')
       if(n%3)event(id,'read',id+'R')
       event(id,'delivered',id+'D')
       event(id,'delivered',id+'D')
       if(n%5===1)event(id,'reply',id+'A')
     }
   }
 }
 function totals(){
   const rows=[...state().jobs.values()],count=f=>rows.filter(f).length
   return {queued:count(j=>j.stage==='queued'),sent:count(j=>['sent','delivered','read'].includes(j.stage)),received:count(j=>['delivered','read'].includes(j.stage)),read:count(j=>j.stage==='read'),failed:count(j=>j.stage==='failed'),answered:count(j=>j.replied)}
 }
 function edit(version,employee,note){
   guard(online&&version===state().version&&can('assign'))
   state().assigned=employee;if(note)state().notes.push({actor,note});state().version++
 }
 return {control,estimate,workload,get paused(){return state().paused},preview,contacts,roles,reset,queue,advance,event,totals,edit,can,
   get now(){return now},get version(){return state().version},
   get client(){return client},get actor(){return actor},get online(){return online},
   get notes(){return can('assign')?state().notes.map(n=>n.note):[]},
   get assigned(){return state().assigned},
   switchTo(c,a){guard(['A','B'].includes(c)&&Object.hasOwn(roles,a));client=c;actor=a;revision++},
   connect(v){online=v;revision++},
   remove(){guard(can('assign'));records[client]=blank();revision++},
   draft(thread,value){const k=actor+':'+thread;if(value!==undefined)state().drafts.set(k,value);return state().drafts.get(k)||''},
   report(){guard(can('report'));const t=totals();return Object.keys(t).join(',')+'\n'+Object.values(t).join(',')}
 }
}
