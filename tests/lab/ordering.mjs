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
const api=openDashboards(registry,{notify(){},audit(){},loadSender(){},saveSender(){},canStillSend:()=>allowed,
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
 const event=(event,time)=>ws.templateEvent({message_template_id:'123456',event},time)
 const status=()=>ws.draftById(1).status
 event('PAUSED');event('APPROVED')
 const missing=status()
 event('PAUSED',100);event('APPROVED',100)
 const tied=status()
 globalThis.fetch=async()=>{event('PAUSED',101);return Response.json({status:'APPROVED'})}
 await act('refresh-draft',{draft_id:1}).catch(()=>{})
 const raced=status()
 console.log({missing,tied,raced})
 assert.deepEqual([missing,tied,raced],['PAUSED','PAUSED','PAUSED'])
}finally{ws.close();db.close();registry.close();process.chdir(base);rmSync(tmp,{recursive:true,force:true})}
