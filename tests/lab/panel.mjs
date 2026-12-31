// Test-only DOM. Loaded exclusively from the Playwright fixture map.
export function mountLab(laboratory){
 const lab=laboratory(),root=document.createElement('section')
 root.id='simulation'
 root.innerHTML=`
 <div class="heading"><h2>Audience rehearsal</h2><span class="pill">1,000 synthetic records</span></div>
 <div class="pair"><label>Fixture client<select id="client"><option>A</option><option>B</option></select></label>
 <label>Act as<select id="actor"><option>owner</option><option>admin</option><option>publisher</option><option>employee</option></select></label></div>
 <div class="pair"><label>Campaign name<input id="campaign" value="January event"></label><label>Approved template<select id="template"><option>studio_news</option><option>welcome</option></select></label></div>
 <label>Sample variable 1<input id="sample" value="Sam"></label>
 <fieldset><legend>Audience · none means all</legend>
 <label><input type="checkbox" name="list" checked value="North"> North</label>
 <label><input type="checkbox" name="list" checked value="South"> South</label>
 <label><input type="checkbox" name="list" value="Coast"> Coast</label>
 <div class="pair"><label>Segment<select id="tag"><option value="">All tags</option><option>East</option><option>West</option></select></label>
 <label>Exclude list<select id="exclude"><option value="">None</option><option>Coast</option><option>North</option><option>South</option></select></label></div>
 <label>Combined limit · 0 selects all eligible<input id="limit" type="number" value="300" min="0"></label>
 <label><input type="checkbox" id="move"> Move earlier pending</label><label><input type="checkbox" id="quiet"> Non-responders only</label></fieldset>
 <div class="pair"><label>Local date and time · Asia/Baghdad (UTC+03)<input type="datetime-local" id="when" value="2027-01-15T10:00"></label>
 <label>Follow-up plan<select id="rule"><option value="">None</option><option>One separate follow-up in 24 h · stop on reply or opt-out</option></select></label></div>
 <p>Follow-up planning only. A separate server policy is required for execution.</p>
 <details><summary>Optional cost estimate</summary><div class="pair"><label>Rate per selected recipient<input id="rate" type="number" min="0" step="any"></label><label>Currency code<input id="currency" maxlength="3"></label></div></details>
 <button id="preview">Preview audience</button> <button id="queue" disabled>Confirm simulated queue</button>
 <p class="notice" id="summary" role="status"></p>
 <h3>Simulated clock</h3><p id="clock"></p>
 <button id="hour">Advance 1 hour</button> <button id="network">Go offline</button>
 <button id="pause">Pause scheduled</button> <button id="cancel">Cancel pending</button>
 <p id="totals"></p><button id="report">Export CSV</button>
 <h3>Shared inbox · Sam</h3>
 <div class="pair"><label>Assignment<select id="assignee"><option value="">Unassigned</option><option>Mira</option><option>Sam</option></select></label>
 <label>Unanswered alert after minutes<input type="number" min="1" id="threshold" value="30"></label></div>
 <label>Internal note · never sent<textarea id="private"></textarea></label>
 <button id="note">Save assignment and note</button> <button id="conflict">Simulate concurrent edit</button>
 <p id="notes"></p><label>Customer reply draft<input id="reply"></label>
 <h3>Fixture workload</h3>
 <label>Conversation filter<select id="filter"><option>All</option><option>Assigned</option><option>Unassigned</option><option>Mira</option><option>Sam</option></select></label>
 <p id="workload"></p><div id="metrics"></div>
 <label>Backup evidence<select id="health"><option>Verified</option><option>Stale</option><option>Failed</option><option>Unknown</option></select></label><p id="backup"></p>
 <button class="remove" id="delete">Delete synthetic campaign</button> <button id="reset">Reset all fixtures</button>`
 document.querySelector('main').prepend(root)
 const el=k=>root.querySelector('#'+k),status=t=>el('summary').textContent=t
 let preview,when,version=0
 const invalidate=()=>{preview=null;el('queue').disabled=true;status('Preview required before confirmation.')}
 function refresh(){
  const t=lab.totals(),authorized=lab.can('assign')
  el('clock').textContent=new Date(lab.now).toISOString()+' · '+(lab.online?'Online':'Offline')
  el('network').textContent=lab.online?'Go offline':'Reconnect'
  el('totals').textContent=Object.entries(t).map(([k,v])=>k+' '+v).join(' · ')
  for(const k of ['note','private','assignee','delete','conflict'])el(k).disabled=!authorized
  el('pause').textContent=lab.paused?'Resume scheduled':'Pause scheduled'
  el('cancel').disabled=el('pause').disabled=!authorized||!lab.online||!t.queued
  el('report').disabled=!lab.can('report')
  el('notes').textContent=lab.notes.join(' • ')
  const filter=el('filter').value,assigned=lab.assigned||'Unassigned'
  const matches=name=>filter==='All'||filter===name||(filter==='Assigned'&&name!=='Unassigned')
  el('filter').disabled=!authorized
  el('metrics').replaceChildren()
  if(authorized)for(const row of lab.workload().filter(r=>matches(r.name))){
   const item=document.createElement('p')
   item.textContent=row.name+' · '+row.open+' unresolved · '+row.minutes.length+' resolved · Median first response '+(row.median===null?'unavailable':row.median+' min')
   el('metrics').append(item)
  }
  el('workload').textContent=!authorized?'Workload restricted':matches(assigned)&&t.answered?'Sam (customer) · '+assigned+(lab.now-epoch>=Number(el('threshold').value)*60000?' · Check unanswered chat':''):'No matching incoming sample'
  el('backup').textContent=lab.can('security')?({Verified:'15 min old · verification passed',Stale:'95 min old · overdue',Failed:'Latest attempt failed · investigate',Unknown:'No evidence'})[el('health').value]:'Owner only'
  el('health').disabled=!lab.can('security')
 }
 const epoch=lab.now
 root.oninput=e=>{if(e.target===el('reply'))lab.draft('Sam',e.target.value);invalidate();refresh()}
 for(const id of ['actor','client'])el(id).onchange=()=>{
  lab.switchTo(el('client').value,el('actor').value)
  version=lab.version;el('private').value='';el('assignee').value=lab.assigned||'';el('reply').value=lab.draft('Sam')
  invalidate();refresh()
 }
 root.onclick=e=>{
  const id=e.target.id
  if(e.target.tagName!=='BUTTON')return
  try{
   if(id==='preview'){
    when=Date.parse(el('when').value+':00+03:00')
    if(!el('campaign').value.trim()||!el('sample').value.trim()||!el('limit').value||!(when>=lab.now))throw Error('Check campaign, sample, limit and scheduled time.')
    preview=lab.preview({lists:[...root.querySelectorAll('[name=list]:checked')].map(x=>x.value),tag:el('tag').value,exclude:[el('exclude').value],limit:Number(el('limit').value),move:el('move').checked,nonresponders:el('quiet').checked})
    const rate=el('rate').value,currency=el('currency').value.trim().toUpperCase()
    const cost=rate&&currency?' · Estimate '+lab.estimate(preview,Number(rate),currency,'selected')+' '+currency+' per selected audience':''
    status(el('campaign').value+' · '+el('template').value+' · '+Object.entries(preview).slice(0,8).map(([k,v])=>k+' '+v).join(' · ')+' · selected '+preview.ids.length+' · Simulated execution '+new Date(when).toISOString()+cost)
    el('queue').disabled=!preview.ids.length||!lab.can('assign')||!lab.online
   }else if(id==='queue'){
    lab.queue(preview,when,el('rule').value?{stopOnReply:true,stopOnOptOut:true,hours:24,max:1}:null)
    invalidate();status('Queued in simulation only.')
   }else if(id==='report'){
    const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([lab.report()],{type:'text/csv'}));a.download='simulation.csv';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),500)
   }else if(id==='note'){
    lab.edit(version,el('assignee').value,el('private').value);version=lab.version;el('private').value=''
   }else if(id==='conflict')lab.edit(lab.version,'Mira','Newer edit')
   else if(id==='reset'){location.reload();return}
   else{
    invalidate()
    if(id==='pause')lab.control(lab.paused?'resume':'pause')
    if(id==='cancel')lab.control('cancel')
    if(id==='hour')lab.advance(60)
    if(id==='network')lab.connect(!lab.online)
    if(id==='delete'){lab.remove();version=0;for(const k of ['reply','private','assignee'])el(k).value=''}
   }
  }catch(err){invalidate();status(err.message)}
  refresh()
 }
 refresh()
}
