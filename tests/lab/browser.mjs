// Node 24. Run from the project root. Playwright is a test-only prerequisite.
import {createRequire} from 'node:module'
import {readFileSync,mkdtempSync,rmSync,mkdirSync} from 'node:fs'
import {join,resolve} from 'node:path'
import {tmpdir} from 'node:os'
import {randomBytes} from 'node:crypto'
import {once} from 'node:events'
import {spawn} from 'node:child_process'
import {DatabaseSync} from 'node:sqlite'
import assert from 'node:assert/strict'
import {mountLab} from './panel.mjs'
import {laboratory} from './model.mjs'
const {chromium}=createRequire(import.meta.url)('playwright')
const work=mkdtempSync(join(tmpdir(),'swan-lab-')),site='https://fixture.invalid'
const child=spawn(process.execPath,['--import',new URL('./deny.mjs',import.meta.url).href,resolve('server/app.mjs')],{
 cwd:work,env:{BLACKSWAN_PORT:'0',SystemRoot:process.env.SystemRoot||'',PATH:process.env.PATH},stdio:['ignore','pipe','inherit']})
let delayed=false
let browser,db,ws,cookie='',csrf='',origin
const evidence=resolve('build/lab')
mkdirSync(evidence,{recursive:true})
const read=f=>readFileSync('server/'+f+'.mjs','utf8')
const part=(f,a,b)=>{const src=read(f);assert(src.includes(a)&&src.includes(b));return src.slice(src.indexOf(a),src.indexOf(b,src.indexOf(a)))}
const pages=new Map(),errors=[]
const collect=async(path,params,expected)=>{
 assert(/^\/(?!\/)/.test(path))
 const r=await fetch(origin+path,{redirect:'manual',headers:{cookie,origin},method:params?'POST':'GET',body:params?new URLSearchParams({...params,csrf}):undefined})
 if(r.headers.has('set-cookie'))cookie=r.headers.get('set-cookie').split(';')[0]
 const html=await r.text()
 if(expected)assert.equal(r.status,expected,path)
 else assert(r.status<400,path+' '+r.status)
 return html
}
const fixtures=async()=>{
 origin=String((await once(child.stdout,'data'))[0]).match(/http:\/\/127\.0\.0\.1:\d+/)[0]
 pages.set('/login',await collect('/'))
 const owner={username:'labowner',password:randomBytes(20).toString('hex')+'!Ab1'}
 await collect('/setup',owner)
 cookie='';await collect('/login',owner)
 const before=await collect('/clients')
 assert(before.includes('Choose a client'))
 csrf=before.match(/name="bs-csrf" content="([^"]+)"/)[1]
 db=new DatabaseSync(join(work,'data/profiles.db'))
 for(const name of ['North Studio','River House'])await collect('/add-client',{name})
 const ids=db.prepare('select id from profiles order by name').all().map(r=>r.id)
 pages.set('/clients',await collect('/clients'))
 for(const [i,id] of ids.entries()){
  await collect('/switch-client',{client:id})
  await collect('/?tab=campaigns')
  ws=new DatabaseSync(join(work,'data/client-'+id+'.db'))
  const t=Date.parse('2027-01-15T06:00:00Z')
  ws.exec("INSERT INTO messages(mid,phone,sender,outgoing,body,stamp,contact) VALUES ('m','stub-25','stub',0,'"+(i?'River only':'North only')+" · مرحبا',"+Date.now()+",'Sam')")
  if(i)pages.set('/river',await collect('/?tab=conversations'))
  else{
   ws.exec("BEGIN")
   for(const c of laboratory().contacts){
    ws.prepare('INSERT INTO contacts VALUES(?,?)').run(c.id,c.lists[0])
    for(const name of c.lists){
     ws.prepare('INSERT OR IGNORE INTO customer_lists VALUES(?,?,?)').run(name,c.tags[0],t)
     ws.prepare('INSERT INTO members VALUES(?,?)').run(c.id,name)
    }
    if(c.blocked||!c.valid)ws.prepare('INSERT INTO suppressed VALUES(?)').run(c.id)
   }
   ws.exec("INSERT INTO compositions(id,name,lang,body,status) VALUES(1,'studio_news','en','Welcome','APPROVED'),(2,'edit_me','en','Draft body','DRAFT')")
   for(const [id,title] of [[1,'Launch'],[2,'Spring'],[3,'=Sample']]){
    ws.prepare('INSERT INTO campaigns(id,label,template,lang,sender,created) VALUES(?,?,?,?,?,?)').run(id,title,'studio_news','en','stub',t-id*86400000)
    ws.prepare('INSERT INTO waves VALUES(?,1,?,?,?,?)').run(id,'North',t,'test'+id,'Oldest first')
    if(id===3)continue
    for(let n=0;n<10;n++){
     const key=id+'-'+n
     ws.prepare('INSERT INTO jobs(campaign,phone,status,detail) VALUES(?,?,?,?)').run(id,'stub-'+(26+n),n===9?'rejected':'accepted',key)
     ws.prepare('INSERT INTO receipts(mid,stage) VALUES(?,?)').run(key,n<5?3:n<8?2:1)
     if(n<id)ws.prepare('INSERT INTO messages(mid,phone,sender,campaign,outgoing,body,stamp,contact) VALUES(?,?,?,?,0,?,?,?)').run(key,'stub-'+(26+n),'stub',id,'Thanks',Date.now()-2000-n,'Guest '+n)
    }
   }
   ws.prepare("INSERT INTO messages(mid,phone,sender,outgoing,body,stamp,contact) VALUES ('opt-out','stub-12','stub',0,'STOP',?,'Blocked')").run(Date.now()-60000)
   ws.exec("COMMIT")
   for(const thread of [1,2,3,4,5]){const path='/?tab=conversations&state=all&thread='+thread;pages.set(path,await collect(path))}
   pages.set('/contacts.csv?profile='+id,'phone,source,opted_out\\r\\n"9647701234567","North","yes"'.replaceAll('\\r\\n','\r\n'))
   for(const path of ['/security','/team','/history','/ui.js','/?tab=campaigns','/?tab=templates','/?tab=templates&edit=2','/?tab=settings','/?tab=conversations'])pages.set(path,await collect(path,undefined,200))
  }
  ws.close();ws=null
 }
 const getUser=()=>db.prepare('select * from users where username=?').get(owner.username)
 const role=(role,caps,assigned)=>db.prepare('update users set role=?,cap=?,clients=? where username=?').run(role,JSON.stringify(caps),JSON.stringify(assigned),owner.username)
 role('employee',['tab_clients','tab_settings','tab_conversations'],[ids[0]])
 await collect('/security',undefined,403)
 await collect('/contacts.csv?profile='+ids[1],undefined,303)
 assert(!(await collect('/clients')).includes('River House'))
 await collect('/switch-client',{client:ids[0]})
 await collect('/contacts.csv?profile='+ids[0],undefined,403)
  assert(!(await collect('/?tab=settings')).includes('Import contacts'))
 role('employee',['tab_clients'],[])
 assert((await collect('/clients')).includes('No clients assigned'))
 for(const caps of [['tab_settings'],['updates','tab_settings']]){
   role('admin',caps,ids);await collect('/security',undefined,403)
   assert.equal(JSON.parse(getUser().cap).includes('updates'),caps.includes('updates'))
 }
 db.exec('UPDATE sessions SET expiry=0')
 await collect('/presence',{active:'0'},401)
 assert(!(await collect('/clients')).includes('North Studio'))
 db.close();db=null
 console.log('PASS disposable login, client scope, restricted tabs, reassignment, empty state and expiry')
}
function updatePages(){
 const source=read('updates'),ui=source.slice(source.indexOf('function updateUI()'))
 const pageFn=Function('compare','eligible',part('updates','function page({','function updateUI()')+';return page')((a,b)=>a.localeCompare(b),()=>true)
 const build=version=>({version,manifest:JSON.stringify({notes:'Test only',bytes:100}),created:1,username:'Lab',sha:'stub'})
 for(const isOwner of [true,false]){
 const markup=pageFn({published:{version:'5.6.5'},high:'5.6.5',rev:2,trust:true,builds:['5.6.7','5.6.5','5.6.4'].map(build),events:[{operation:'publish',version:'5.6.4',stamp:1}],devices:[{device:'test-install-01',label:'Studio PC',version:'5.6.5',seen:1,stage:'ready'}],esc:x=>String(x),isOwner})
 pages.set(isOwner?'/owner':'/publisher',pages.get('/team').replace(/<main class="wrap">[\s\S]*?<\/main>/,()=>'<main class="wrap">'+markup+'</main>'))
 }
 pages.set('/updates.js','('+ui.trim()+')()')
 const splash=Function('desktop','layout','bootKey',part('app','function splash(','async function launch()')+';return splash')(false,(_,body)=>'<body>'+body+'</body>','test')
 pages.set('/start',splash())
 pages.set('/launch.js','('+part('app','async function launch()','const server=http.createServer').trim()+')()')
}
let writes=[],presence=204,interrupt=false,mandatory=false
async function intercept(route){
 const req=route.request(),url=new URL(req.url()),path=url.pathname+url.search
 const send=(body,contentType='text/html')=>route.fulfill({body,contentType,headers:{'Content-Security-Policy':"default-src 'none'; style-src 'unsafe-inline'; script-src 'self'; connect-src 'self'; img-src 'self' blob:; media-src 'self'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'"}})
 if(url.origin===site){
  if(req.method()==='GET'){
   if(path==='/brand.png')return send(readFileSync('server/brand.png'),'image/png')
   if(path==='/startup-info')return route.fulfill({json:{release:{version:'5.6.7',bytes:500,mandatory,sha256:'test'},failed:interrupt}})
   if(path==='/')return send('<body>Sign in again</body>')
   if(pages.has(path)){
    if(delayed&&path.includes('&thread='))await new Promise(done=>setTimeout(done,250))
    const body=pages.get(path)
    if(path.startsWith('/contacts.csv?'))return send(body,'text/csv')
    if(path.endsWith('.js'))return send(body,'text/javascript')
    return send(body.replace('<body>','<body style="padding-bottom:45px"><div style="position:fixed;bottom:0;inset-inline:0;background:#742b47;color:white;text-align:center;padding:7px;z-index:99999;font:bold 13px system-ui">SIMULATION · Synthetic data only</div>'))
   }
  }
  if(req.method()==='POST'){
   if(path==='/audience-preview')return route.fulfill({json:{unique:350,duplicates:100,suppressed:15,eligible:325,selected:300,preview_id:'fixture',cost:null}})
   if(path==='/presence')return route.fulfill({status:presence,body:''})
   if(path==='/review-status')return route.fulfill({json:[]})
   if(path==='/download-update'){writes.push(path);return send('{"percent":50,"received":250}\n{"error":"corrupt"}\n','application/x-ndjson')}
   if(/^\/updates\/(publish|withdraw|rollback|upload)$/.test(path)){writes.push(path);return route.fulfill({status:400,json:{error:'Fixture rejected'}})}
  }
 }
 errors.push('Unexpected '+req.method()+' '+url.origin+url.pathname)
 return route.abort()
}
try{
 await fixtures();updatePages()
 pages.set('/lab',pages.get('/?tab=campaigns').replace(/<main class="wrap">[\s\S]*?<\/main>/,'<main class="wrap"></main><script src="/lab.js"></script>'))
 pages.set('/lab.js','('+mountLab.toString()+')('+laboratory.toString()+')')
 browser=await chromium.launch({executablePath:process.env.CHROME_BIN,headless:!process.argv.includes('--inspect-lab'),args:['--disable-background-networking','--disable-sync','--host-resolver-rules=MAP * ~NOTFOUND']})
 const ctx=await browser.newContext({serviceWorkers:'block',viewport:{width:1280,height:940},reducedMotion:'reduce'})
 await ctx.route('**/*',intercept)
 await ctx.routeWebSocket(/.*/,ws=>{errors.push('Unexpected socket');ws.close()})
 const page=await ctx.newPage()
 page.setDefaultTimeout(7500)
 page.on('pageerror',e=>errors.push(e.message))
 const go=p=>page.goto(site+p),q=s=>page.locator(s),shot=name=>page.screenshot({path:join(evidence,name+'.png')})
 for(const role of ['owner','publisher']){
  await go('/'+role)
  const input=q('#release-confirm input')
  assert.equal(await input.getAttribute('name'),role==='owner'?'otp':'password')
  assert(await q('[value=selected]').isChecked())
  await q('.drop').evaluate(target=>{
    const dataTransfer=new DataTransfer()
    dataTransfer.items.add(new File(['synthetic'],'BlackSwan_5.6.8.exe'))
    target.dispatchEvent(new DragEvent('drop',{dataTransfer,bubbles:true,cancelable:true}))
  })
  assert.equal(await q('#upload [name=version]').inputValue(),'5.6.8')
  assert.match(await q('#draft').innerText(),/5.6.8/)
  assert.match(await q('.score').innerText(),/5.6.5/)
  const rollback=q('form[data-action=rollback]')
  await rollback.locator('..').locator('summary').click()
  await rollback.locator('[name=approval]').fill('synthetic')
  await rollback.locator('button').click()
  assert.match(await q('#decision-detail').textContent(),/Global rollback/)
  await q('#dismiss').click()
  await page.waitForFunction(()=>!document.querySelector('[name=approval]').value)
  await rollback.locator('..').locator('summary').click()
  const pub=q('form[data-action=publish]')
  await pub.locator('[name=target]').check()
  if(role==='owner')await shot('01-update')
  const n=writes.length
  await pub.locator('button').click()
  await input.fill('123456')
  await q('#dismiss').click()
  await page.waitForFunction(()=>!document.querySelector('#release-confirm input').value)
  assert.equal(writes.length,n)
  await pub.locator('button').click()
  await input.fill('123456')
  await q('#approve').dblclick()
  await q('#feedback').waitFor()
  assert.equal(writes.length,n+1)

 }
 await go('/start')
 await q('#skip').waitFor()
 await q('#download').evaluate(b=>{b.click();b.click()})
 await page.getByText('Try again',{exact:true}).waitFor()
 assert.equal(writes.filter(x=>x==='/download-update').length,1)
 mandatory=true;interrupt=true
 await go('/start');await q('#download').waitFor()
 assert.match(await q('#offer p').innerText(),/previous installation/)
 assert(await q('#skip').isHidden())
 interrupt=false;await go('/start');await page.getByText('Try again',{exact:true}).waitFor()
 assert(await q('#skip').isHidden())
 console.log('PASS release dialog cancellation, single submit, owner and admin fields, optional, mandatory, simulated corruption and interrupted restart screens')
 await go('/lab')
 await q('#preview').click();assert.match(await q('#summary').innerText(),/eligible 325.*selected 300/)
 await shot('12-audience')
 await q('#queue').click();await q('#pause').click();await q('#hour').click()
 assert.match(await q('#totals').innerText(),/queued 300/)
 await q('#pause').click();await q('#hour').click()
 assert.match(await q('#totals').innerText(),/sent 270.*read 180.*answered 60/)
 await q('#assignee').selectOption('Mira');await q('#private').fill('Staff only');await q('#note').click()
 await q('#filter').selectOption('Mira')
 assert.match(await q('#metrics').innerText(),/Mira.*2 unresolved.*9 min/)
 await q('#reply').fill('A only');await q('#client').selectOption('B')
 assert.equal(await q('#notes').innerText(),'');assert.equal(await q('#reply').inputValue(),'')
 await q('#client').selectOption('A');assert.equal(await q('#reply').inputValue(),'A only')
 await q('#conflict').click();await q('#note').click();assert.match(await q('#summary').innerText(),/stale/)
 for(const state of ['Stale','Failed','Verified']){await q('#health').selectOption(state);assert.match(await q('#backup').innerText(),/overdue|failed|passed/)}
 const file=page.waitForEvent('download');await q('#report').click()
 assert.match(readFileSync(await (await file).path(),'utf8'),/0,270,270,180,30,60/)
 await q('#delete').click();assert.match(await q('#totals').innerText(),/sent 0 /)
 await q('#reset').click();await q('#preview').waitFor()
 console.log('PASS interactive schedule, synthetic responses, assignment, conflict, draft scope, recovery health, CSV, delete and reset')
 if(process.argv.includes('--inspect-lab')){
  const preview=await ctx.newPage();await preview.goto(site+'/lab')
  await preview.waitForEvent('close',{timeout:0})
 }
 await go('/security');assert.match(await q('#backup-health').innerText(),/Recent/)
 await shot('03-security')
 await go('/team')
 const team=q('form[action="/create-user"]')
 assert.equal(await team.locator('[name=cap]:checked').count(),3)
 await team.locator('select[name=role]').selectOption('admin')
 await team.locator('[value=updates]').check()
 assert.match(await team.locator('.access-summary').innerText(),/Publish desktop releases/)
 await team.locator('select[name=role]').selectOption('employee')
 assert.doesNotMatch(await team.locator('.access-summary').innerText(),/Publish desktop releases/)
 await go('/clients')
 await q('input[data-filter]').fill('River')
 assert.equal(await q('form.card:visible').count(),1)
 await q('input[data-filter]').fill('')
 await shot('08-clients')
 await q('#theme').click();assert(await q('html.night').count())
 await shot('10-dark');await q('#theme').click()
 await page.evaluate(()=>window.dispatchEvent(new Event('offline')))
 assert.match(await q('#connection').innerText(),/Connection lost/)
 await q('#connection button:last-child').click()
 await q('nav a').first().focus();await page.keyboard.press('ArrowRight')
 assert(await q('nav a').nth(1).evaluate(x=>x===document.activeElement))
 await go('/?tab=settings')
 const phones=q('#phones')
 await phones.fill('+9647701234567\n07701234567\n+44123456789\n=2+3')
 assert.match(await q('#import-review').innerText(),/1 unique.*1 repeated.*2 invalid/)
 assert(!await phones.evaluate(x=>x.validity.valid))
 // Minimal zipped Sheet1 includes an ignored value in column B.
 await q('#csv').setInputFiles({name:'List.xlsx',mimeType:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',buffer:Buffer.from('UEsDBBQAAAAIAFlxmF3dDP8MaQAAAIsAAAAYAAAAeGwvd29ya3NoZWV0cy9zaGVldDEueG1ssynPL8ouzkhNLbGzAVMuiSWJdjZF+eV2NskKRbZKjoZKCiW2Spl5OZl5qcElRUp2NpnFdjYldtqWZibm5gaGRsYmpmbmNvpAA/RBMvrJUJ1OhkC1ZXZJiSk2+mUQcX2wufpIFukj7AcAUEsBAhQAFAAAAAgAWXGYXd0M/wxpAAAAiwAAABgAAAAAAAAAAAAAAIABAAAAAHhsL3dvcmtzaGVldHMvc2hlZXQxLnhtbFBLBQYAAAAAAQABAEYAAACfAAAAAAA=','base64')})
 await page.waitForFunction(()=>document.querySelector('#list-file').value==='List.xlsx')
 assert.equal(await phones.inputValue(),'+9647701234567')
 const dialog=page.waitForEvent('dialog').then(d=>d.dismiss())
 await q('#csv').setInputFiles({name:'large.csv',mimeType:'text/csv',buffer:Buffer.alloc(2000001)});await dialog
 await q('#csv').setInputFiles({name:'List.csv',mimeType:'text/csv',buffer:Buffer.from('phone\n07701234567')})
 await page.waitForFunction(()=>document.querySelector('#list-file').value==='List.csv')
 await q('#csv').setInputFiles([])
 assert.equal(await phones.inputValue(),'phone\n07701234567')
 await q('#check-existing').click()
 await page.waitForFunction(()=>document.querySelector('#import-review').textContent.includes('1 opted out'))
 await q('#contact-search summary').click()
 await q('#contact-term').fill('North')
 assert.match(await q('#contact-matches').innerText(),/4567.*Opted out/i)
 assert.doesNotMatch(await q('#contact-matches').innerText(),/770123/)
 await q('#contact-state').selectOption('no')
 assert.match(await q('#contact-count').innerText(),/0 matches/)
 await q('#contact-state').selectOption('yes')
 await shot('04-import')
 console.log('PASS owner health, permission preview, client search, dark mode, offline, keyboard, contacts and cancellation')
 await go('/?tab=campaigns')
 const create=q('form[action="/create"]')
 assert.match(await q('#campaign-plan').innerText(),/All lists.*All eligible/)
 await create.locator('[name=source]').nth(0).check();await create.locator('[name=source]').nth(1).check()
 await create.locator('[name=audience]').fill('300')
 assert.match(await q('#campaign-plan').innerText(),/Combined cap 300/)
 await create.locator('[name=label]').fill('Synthetic queue')
 await create.locator('[name=template]').fill('studio_news')
 const dismissed=page.waitForEvent('dialog').then(d=>d.dismiss())
 await create.getByRole('button',{name:'Create campaign',exact:true}).click();await dismissed
 await page.waitForFunction(()=>!document.querySelector('form[action="/create"]').dataset.busy)
 assert.equal(await create.getAttribute('data-busy'),null)
 await q('#reports summary').click()
 assert.match(await q('#summary-report').innerText(),/18 sent · 16 received · 10 read · 2 to review · 3 .*15.0%/)
 await shot('07-report')
 const download=page.waitForEvent('download');await q('#summary-csv').click()
 const bytes=readFileSync(await (await download).path(),'utf8')
 assert(bytes.includes('"Launch","2027-01-14","10","9","8","5","1","1","10.0%"'))
 assert(bytes.includes("'=Sample")&&bytes.includes('Unavailable'))
 await q('#from').fill('2027-01-14');assert.equal(await q('[data-stats]:visible').count(),1)
 await q('#from').fill('');await q('#compare').selectOption(['1','2'])
 assert.equal(await q('[data-stats]:visible').count(),2)
 assert((await page.pdf({format:'A4'})).length>1000)
 await page.emulateMedia({media:'print'});assert(await q('header').isHidden());await page.emulateMedia({media:'screen'})
 console.log('PASS campaign scope, cancelled create, comparison, known totals, filtered views, print layout, CSV, formula protection')
 await go('/?tab=conversations&state=all&thread=5')
 assert.match(await q('.pane').innerText(),/Opted out/)
 assert.equal(await q('form.reply').count(),0)
 console.log('PASS opted-out inbox contact remains visible without a reply control')
 await go('/?tab=conversations')
 const reply=q('form.reply [name=reply]')
 await reply.fill('North draft')
 const localReplies=q('.pane details').filter({hasText:'Quick replies · this visit only'})
 await localReplies.locator('summary').click()
 await localReplies.locator('textarea').fill('Thanks!');await localReplies.getByRole('button',{name:'Save quick reply'}).click()
 await q('.thread').nth(1).click()
 await page.waitForFunction(()=>document.querySelectorAll('.thread')[1].hasAttribute('aria-current'))
 assert.equal(await reply.inputValue(),'')
 await q('.thread').first().click()
 await page.waitForFunction(()=>document.querySelector('[name=reply]')?.value==='North draft')
 await shot('06-inbox')
 assert.equal(await q('form.reply').evaluate(form=>{
   let attempts=0
   form.addEventListener('submit',e=>{e.preventDefault();attempts++})
   form.requestSubmit();form.requestSubmit();return attempts
 }),1)
 delayed=true
 const pending=page.waitForRequest(r=>r.url().includes('&thread='))
 await q('.thread').nth(1).click();await pending
 await go('/river');await page.waitForTimeout(350);delayed=false;assert.equal(await reply.inputValue(),'')
 assert.doesNotMatch(await q('.log').innerText(),/North/)
 await go('/?tab=templates')
 await q('[name=template]').first().fill('studio_hello')
 await q('#compose-body').fill('Hello {{1}}')
 assert.match(await q('#compose-review').innerText(),/Missing samples/)
 await q('#preview-options summary').click();await q('#samples').fill('Sam')
 assert.equal(await q('#preview-text').textContent(),'Hello Sam')
 assert(await q('#compose-body').evaluate(x=>x.validity.valid))
 await q('#compose-body').fill('Hello {{2}}')
 await q('#samples').fill('A\nB')
 assert(!await q('#compose-body').evaluate(x=>x.validity.valid))
 await q('#compose-body').fill('Hello Sam')
 assert(!await q('#compose-body').evaluate(x=>x.validity.valid))
 await q('#samples').fill('');await q('#add-button').click()
 await q('#buttons select').selectOption('URL');await q('[name=button_label]').fill('Details')
 await q('[name=button_url]').fill('http://bad.invalid');assert(!await q('[name=button_url]').evaluate(x=>x.validity.valid))
 await q('[name=button_url]').fill('https://example.invalid')
 await q('#compose-file').setInputFiles({name:'bad.gif',mimeType:'image/gif',buffer:Buffer.from('x')})
 assert(!await q('#compose-file').evaluate(x=>x.validity.valid))
 await q('#compose-file').setInputFiles(resolve('server/brand.png'))
 await q('#preview-image').waitFor()
 await shot('11-template')
 await q('[name=button_url]').fill('https://example.invalid/s/{{1}}')
 await q('[name=button_sample]').fill('https://example.invalid/s/sample')
 await q('#button-tools [data-kind=PHONE_NUMBER]').click()
 const call=q('#buttons [data-kind=PHONE_NUMBER]')
 await call.locator('[name=button_label]').fill('اتصل بنا')
 await call.locator('[name=button_phone]').fill('+12025550123')
 assert(await q('#button-tools [data-kind=PHONE_NUMBER]').isDisabled())
 await q('#add-button').click()
 const quick=q('#buttons [data-kind=QUICK_REPLY]')
 await quick.locator('[name=button_label]').fill('احجز الآن')
 await quick.locator('[name=button_response]').fill('أهلاً بك، سنتواصل معك لتأكيد الحجز')
 await q('#preview-buttons button').last().click()
 assert.match(await q('#tap-preview').innerText(),/الحجز/)
 assert.equal(await q('#preview-buttons button').count(),3)
 const oldSize=page.viewportSize()
 await page.setViewportSize({width:1360,height:2250})
 await q('#buttons').screenshot({path:join(evidence,'button-example.png')})
 await page.setViewportSize(oldSize)
 console.log('PASS dynamic link, business call limit, Arabic quick reply rehearsal')
 await go('/?tab=templates&edit=2');await page.getByText('Cancel edit').click()
 assert.equal(await q('#compose-body').inputValue(),'')
 console.log('PASS chat drafts, identity isolation, variables, links, unsupported media, image preview and cancelled edit')
 for(const factor of [1.25,1.5]){
   const small=await ctx.newPage()
   small.on('pageerror',e=>errors.push(e.message))
   await small.setViewportSize({width:Math.floor(600/factor),height:850})
   for(const path of ['/clients','/?tab=templates','/?tab=settings','/?tab=conversations','/?tab=campaigns','/owner','/team','/security']){
     await small.goto(site+path)
     const extra=await small.evaluate(()=>document.documentElement.scrollWidth-innerWidth)
     if(extra>1)errors.push(path+' overflow '+extra+' at '+factor)
   }
   await small.goto(site+'/clients')
   assert(await small.evaluate(()=>{
     document.querySelector('form.card h2').textContent='Studio'.repeat(25)
     return document.documentElement.scrollWidth<=innerWidth+1
   }))
   await small.close()
 }
 presence=401;await go('/clients');await page.waitForURL(site+'/');assert(!await q('form.card').count())
 console.log('PASS presence rejection clears page')

 assert.deepEqual(errors,[])
 console.log('PASS zero unexpected browser requests or JS errors')
}finally{
 await browser?.close()
 ws?.close();db?.close()
 if(child.exitCode===null){const closed=once(child,'exit');child.kill();await closed}
 rmSync(work,{force:true,recursive:true,maxRetries:5})
 assert.notEqual(child.exitCode,81,'external connection attempted')
}
