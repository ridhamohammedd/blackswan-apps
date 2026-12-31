import './deny.mjs'
import {openDashboards} from '../../server/dashboard.mjs'
import {DatabaseSync} from 'node:sqlite'
import {mkdtempSync,mkdirSync,rmSync} from 'node:fs'
import {randomUUID} from 'node:crypto'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import assert from 'node:assert/strict'
const base=process.cwd(),tmp=mkdtempSync(join(tmpdir(),'bs-buttons-')),id=randomUUID()
process.chdir(tmp);mkdirSync('data')
const registry=new DatabaseSync('data/profiles.db')
registry.exec("CREATE TABLE users(id INTEGER,role TEXT); INSERT INTO users VALUES(1,'owner'),(2,'employee')")
let allowed=true,charges=0,fail=false,submitted
const messages=[]
const api=openDashboards(registry,{allowAutomaticButtons:true,notify(){},audit(){},loadSender(){},saveSender(){},canStillSend:()=>allowed,
 resolveSession:()=>allowed?'session':null,quota(a,b,t,r,charge){assert(allowed);if(charge)charges++},limit:()=>1000})
registry.prepare("INSERT INTO profiles(id,name) VALUES(?,'Synthetic')").run(id)
const ws=api.workspace(id),db=new DatabaseSync('data/client-'+id+'.db')
const act=(route,data,actor=1)=>ws.action('/'+route,new URLSearchParams(data),actor,'session')
const get=sql=>db.prepare(sql).get()
globalThis.fetch=async(url,{body})=>{
 assert(url.startsWith('https://graph.facebook.com/v24.0/'));
 if(url.endsWith('/message_templates')){submitted=JSON.parse(body);return Response.json({id:'123456',status:'PENDING'})}
 if(url.endsWith('?fields=status'))return Response.json({status:'APPROVED'})
 if(url.endsWith('/media'))return Response.json({id:'fake-media'})
 assert(url.endsWith('/messages'))
 messages.push(JSON.parse(body))
 if(fail)throw Error('lost response')
 return Response.json({messages:[{id:'out'+messages.length}]})
}
try{
 await act('configure',{version:'v24.0',sender:'123456',token:'offline-fixture',limit:1000,waba:'123456'})
 const f=new URLSearchParams({template:'booking',lang:'ar',body:'مرحبا',intent:'save'})
 for(const [type,label,url,sample,phone,response,tag,image] of [
  ['QUICK_REPLY','احجز','','','','حياك','booking','data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII='],
  ['QUICK_REPLY','Details','','','','Details sent'],['QUICK_REPLY','Manual'],
  ['URL','Offer','https://example.invalid/s/{{1}}','https://example.invalid/s/demo'],
  ['PHONE_NUMBER','Call','','','+12025550123']
 ])for(const [key,val] of Object.entries({type,label,url,sample,phone,response,tag,image}))f.append('button_'+key,val||'')
 await assert.rejects(act('save-draft',f,2),/Owner/)
 for(const [key,value] of [['phone','12'],['sample','https://different.invalid/s/demo'],['url','http://bad.invalid']]){
  const bad=new URLSearchParams(f),k='button_'+key,values=bad.getAll(k)
  bad.delete(k);for(const v of values)bad.append(k,v?value:'')
  await assert.rejects(act('save-draft',bad))
 }
 await act('save-draft',f)
 assert.equal(submitted,undefined)
 await act('submit-draft',{draft_id:1})
 const buttons=submitted.components.find(x=>x.type==='BUTTONS').buttons
 assert.deepEqual(buttons[0],{type:'QUICK_REPLY',text:'احجز'})
 assert.equal(buttons[4].phone_number,'+12025550123')
 assert.equal(buttons[3].example[0],'https://example.invalid/s/demo')
 await act('refresh-draft',{draft_id:1})
 await act('import',{phones:'07701234561\n07701234562\n07701234563',consent:'on',source:'a'})
 const campaign={composition:1,label:'campaign',audience:3,button_actions:'on'}
 await assert.rejects(act('create',campaign),/suffix/)
 await act('create',{...campaign,link_value:'sale'})
 await act('batch',{id:1,size:3,confirm:'SEND'})
 for(let n=0;ws.busy()&&n<100;n++)await new Promise(r=>setTimeout(r,30))
 assert.equal(messages.length,3)
 assert.deepEqual(messages[0].template.components.at(-1),{type:'button',sub_type:'url',index:'3',parameters:[{type:'text',text:'sale'}]})
 const tap=(i,k,key,extra={})=>ws.ingest({metadata:{phone_number_id:'123456'},messages:[{id:key,from:messages[i].to,context:{id:'out'+(i+1)},timestamp:Math.floor(Date.now()/1000),type:'button',button:{text:buttons[k].text,payload:'reply_1_'+k},...extra}]})
 tap(0,0,'a',{context:{id:'out2'}});tap(0,0,'b',{type:'text',text:{body:'احجز'}})
 tap(0,0,'c');tap(0,0,'c');tap(0,0,'d')
 assert.equal(get('SELECT count(*) n FROM button_events').n,1)
 await Promise.all([api.tick(),api.tick()])
 assert.equal(messages.length,4)
 assert.equal(messages[3].image.caption,'حياك')
 assert.equal(get('SELECT tag FROM tags').tag,'booking')
 tap(0,1,'undated',{timestamp:undefined});await api.tick()
 assert.equal(get("SELECT state FROM button_events WHERE mid='undated'").state,'blocked')
 tap(1,2,'manual');await api.tick()
 tap(1,1,'revoked');allowed=false;await api.tick();allowed=true
 tap(1,0,'optout');await act('suppress',{phones:messages[1].to});await api.tick()
 assert.equal(messages.length,4)
 tap(2,1,'lost');fail=true;await api.tick();await api.tick()
 assert.equal(messages.length,5)
 assert.equal(messages[4].text.body,'Details sent')
 assert.equal(charges,5)
 assert.deepEqual(registry.prepare("select state from dispatch_log where kind='button' order by rowid").all().map(x=>x.state),['accepted','review'])
 assert.equal(db.prepare('SELECT count(*) n from dispatch_claim').get().n,5)
 assert.equal(get("SELECT count(*) n FROM button_events WHERE state='uncertain'").n,1)
 assert.equal(get("SELECT count(*) n FROM button_events WHERE state='blocked'").n,3)
 console.log('PASS isolated approval payload, dynamic link, call, image, tags, context, duplicate, manual, revoked, suppressed, uncertain and budget')
}finally{ws.close();db.close();registry.close();process.chdir(base);rmSync(tmp,{recursive:true,force:true})}
