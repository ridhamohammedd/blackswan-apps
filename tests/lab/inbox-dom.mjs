import './deny.mjs';
import {dashboardScript} from '../../server/dashboard.mjs';
import assert from 'node:assert/strict';
import vm from 'node:vm';
// Run the shipped sync and binding functions against a minimal deterministic DOM.
const src=dashboardScript.toString();
const sync=src.slice(src.indexOf("  const inbox=$('#live-inbox')"),src.indexOf("  document.querySelectorAll('[data-href]"));
const bind=src.slice(src.indexOf('  function bindInbox()'),src.indexOf("  const reports=$('#reports')"));
class El extends EventTarget{
 constructor(map={}){super();this.map=map;this.dataset={};this.children=[];this.value=''}
 querySelector(s){return this.map[s]??null}
 querySelectorAll(){return []}
 replaceWith(){} before(){} append(...x){this.children.push(...x)}
 insertBefore(b,x){this.children.splice(x?this.children.indexOf(x):this.children.length,0,b)}
 replaceChildren(...x){this.children=x}
 closest(){return null}
}
const node=()=>new El(),side=node(),find=node(),note=node(),button=node(),box=node(),wrapper=node(),age=node(),win=node();
wrapper.dataset.profile='abc';
const bubble=seq=>{const b=node();b.dataset.seq=seq;return b};
function pane(seq,thread='1'){
 const input=node(),reply=new El({button}),log=node();
 reply.elements={thread:{value:thread},reply:input,last_seq:{value:seq}};
 input.form=reply;log.children=[bubble(seq)];
 const p=new El({'.log':log,'.reply':reply,'.heading':node()});p.dataset.thread=thread;return p;
}
const first=pane('1'),reply=first.map['.reply'],draft=reply.elements.reply;
let incoming=first,offline=false,focus,mounts=0;
const page={'#live-inbox':wrapper,'#sync-note':note,'.threads':side,'#find-chat':find,'#chat-age':age,'#overdue':node(),'#chat-status':node()};
wrapper.map={'.threads':side,'.segments':node(),'.inbox':box};
wrapper.replaceChildren=()=>{mounts++;wrapper.map['.pane']=first;Object.assign(page,{'.inbox':box,'.log':first.map['.log'],'.pane .reply input[name=reply]':draft})};
const document=new El(page);
document.createElement=tag=>{
 if(tag!=='template')return new El({textarea:node(),button:node(),'.actions':node()});
 const el=node(),next=new El({'.pane':incoming,'.segments':node()});
 next.dataset.profile='abc';next.childNodes=[incoming];
 el.content=new El({'#live-inbox':next});return el;
};
win.addEventListener=(k,f)=>{if(k==='focus')focus=f};
const location={search:'?tab=conversations'};
const context={document,window:win,Event,AbortSignal,location,URLSearchParams,setInterval(){},
 $:q=>q.startsWith('meta')?{content:'fixture'}:page[q],fetch:async()=>{
 if(offline)throw Error();
 return {ok:true,json:async()=>({html:'fixture',revision:'rev',cursor:'next',order:['1','2']})};
}};
vm.runInNewContext('{'+sync+bind,context);
await focus();
assert.equal(mounts,1);assert.equal(box.dataset.bound,'1');assert.equal(note.textContent,'');
draft.value='مسودة';draft.oninput();offline=true;await focus();assert.match(note.textContent,/paused/);
offline=false;incoming=pane('2');await focus();
assert.equal(draft.value,'مسودة');assert.equal(first.map['.log'].children.length,2);
assert.equal(button.disabled,true);assert.match(note.textContent,/Conversation changed/);
draft.dispatchEvent(new Event('input'));assert.equal(button.disabled,false);
assert.equal(reply.elements.last_seq.value,'2');
incoming=pane('3','2');await focus();
assert.equal(first.dataset.stale,'1');assert.equal(draft.value,'مسودة');assert.equal(mounts,1);
assert.equal(wrapper.map['.pane'],first);assert.match(note.textContent,/left the filter/);
console.log('PASS simulated DOM first mount, no navigation, transient poll loss, Arabic draft, incremental insertion, edit confirmation and stale thread isolation');
