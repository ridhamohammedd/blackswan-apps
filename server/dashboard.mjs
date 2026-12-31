import { randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';

export function openDashboards(registry, services) {
registry.exec(`
  CREATE TABLE IF NOT EXISTS profiles(id TEXT PRIMARY KEY, name TEXT NOT NULL COLLATE NOCASE UNIQUE,
    version TEXT, sender TEXT UNIQUE, attempt_limit INTEGER);
`);
const profileById = registry.prepare('SELECT * FROM profiles WHERE id=?');
for (const column of ['waba','app_id','inbox_url','instagram','facebook','contact_name','contact_phone']) {
  if (!registry.prepare('PRAGMA table_info(profiles)').all().some(row => row.name === column)) registry.exec('ALTER TABLE profiles ADD COLUMN ' + column + ' TEXT');
}
function openProfile(id) {
  const database = new DatabaseSync(id === 'default' ? 'data/campaigns.db' : 'data/client-' + id + '.db');
  database.exec(`
  PRAGMA journal_mode=WAL;
  CREATE TABLE IF NOT EXISTS contacts(phone TEXT PRIMARY KEY, source TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS contact_names(phone TEXT PRIMARY KEY, display TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS batch_info(campaign INTEGER,num INTEGER,title TEXT,author TEXT,exclude_prior INTEGER,PRIMARY KEY(campaign,num));
  CREATE TABLE IF NOT EXISTS customer_lists(name TEXT PRIMARY KEY,notes TEXT,created INTEGER);
  CREATE TABLE IF NOT EXISTS members(phone TEXT,name TEXT,PRIMARY KEY(phone,name));
  CREATE INDEX IF NOT EXISTS list_phones ON members(name,phone);
  INSERT OR IGNORE INTO customer_lists SELECT DISTINCT source,'',0 FROM contacts;
  INSERT OR IGNORE INTO members SELECT phone,source FROM contacts;
  CREATE TABLE IF NOT EXISTS suppressed(phone TEXT PRIMARY KEY);
  CREATE TABLE IF NOT EXISTS campaigns(id INTEGER PRIMARY KEY, label TEXT, template TEXT, lang TEXT, sender TEXT);
  CREATE TABLE IF NOT EXISTS jobs(
    campaign INTEGER, phone TEXT, status TEXT DEFAULT 'pending', attempted INTEGER, detail TEXT,
    PRIMARY KEY(campaign, phone)
  );
  CREATE INDEX IF NOT EXISTS jobs_by_phone ON jobs(phone,campaign,status);
  CREATE INDEX IF NOT EXISTS jobs_status ON jobs(campaign, status);
  CREATE INDEX IF NOT EXISTS jobs_attempted ON jobs(attempted);

  CREATE TABLE IF NOT EXISTS compositions (
    id INTEGER PRIMARY KEY, name TEXT NOT NULL, lang TEXT NOT NULL, body TEXT NOT NULL,
    button_type TEXT, button_label TEXT, button_url TEXT, image BLOB, mime TEXT,
    meta_id TEXT, status TEXT DEFAULT 'DRAFT', waba TEXT, UNIQUE(name,lang)
  );
  UPDATE jobs SET status='uncertain', detail='Previous session interrupted' WHERE status='sending';
  `);
  if (!database.prepare('PRAGMA table_info(campaigns)').all().some(row => row.name === 'composition')) database.exec('ALTER TABLE campaigns ADD COLUMN composition INTEGER');
  database.exec(`
  CREATE TABLE IF NOT EXISTS release_flags(name TEXT PRIMARY KEY);
  CREATE TABLE IF NOT EXISTS messages(
    seq INTEGER PRIMARY KEY AUTOINCREMENT, mid TEXT UNIQUE NOT NULL, phone TEXT NOT NULL,
    sender TEXT NOT NULL, campaign INTEGER, outgoing INTEGER, body TEXT, stamp INTEGER,
    seen INTEGER DEFAULT 0, demo INTEGER DEFAULT 0, contact TEXT, direct INTEGER DEFAULT 0);
  CREATE INDEX IF NOT EXISTS messages_contact ON messages(sender,phone,stamp);
  CREATE INDEX IF NOT EXISTS messages_campaign ON messages(campaign,phone,outgoing);
  CREATE TABLE IF NOT EXISTS attachments(mid TEXT PRIMARY KEY, media_id TEXT, kind TEXT);
  CREATE TABLE IF NOT EXISTS receipts(mid TEXT PRIMARY KEY, stage INTEGER DEFAULT 0, failed TEXT);
  CREATE TABLE IF NOT EXISTS prior_attempts(stamp INTEGER);
  CREATE INDEX IF NOT EXISTS attempts_time ON prior_attempts(stamp);
  `);
  for (const [table,col,kind] of [['jobs','wave','INTEGER NOT NULL DEFAULT 1'],['campaigns','demo','INTEGER DEFAULT 0'],['compositions','buttons','TEXT'],['compositions','created','INTEGER'],['campaigns','created','INTEGER']]) {
    if(!database.prepare('PRAGMA table_info('+table+')').all().some(r=>r.name===col))
      database.exec('ALTER TABLE '+table+' ADD COLUMN '+col+' '+kind);
  }
  database.exec(`
    CREATE TABLE IF NOT EXISTS waves(
      campaign INTEGER NOT NULL,num INTEGER NOT NULL,source TEXT NOT NULL,created INTEGER,
      token TEXT NOT NULL,ordering TEXT NOT NULL,PRIMARY KEY(campaign,num));
    CREATE INDEX IF NOT EXISTS jobs_wave ON jobs(campaign,wave,status);
    INSERT OR IGNORE INTO waves(campaign,num,source,created,token,ordering)
      SELECT id,1,CASE WHEN demo=1 THEN 'Demo' ELSE 'Original audience' END,created,lower(hex(randomblob(16))),'Oldest first' FROM campaigns;
  `);
  database.exec(`INSERT OR IGNORE INTO messages(mid,phone,sender,campaign,outgoing,body,stamp,seen)
    SELECT j.detail,j.phone,coalesce(c.sender,''),c.id,1,coalesce(d.body,'Template · '||c.template),j.attempted,1
    FROM jobs j JOIN campaigns c ON c.id=j.campaign LEFT JOIN compositions d ON d.id=c.composition
    WHERE j.status='accepted' AND j.detail IS NOT NULL AND c.demo=0 AND NOT EXISTS(SELECT 1 FROM release_flags WHERE name='migrated53');
    INSERT OR IGNORE INTO release_flags VALUES('migrated53');`);
  return database;
}

const escape = value => String(value ?? '').replace(/[&<>"']/g, c => ({
  '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'
})[c]);
const normalize = value => {
  const localized = value.trim().replace(/[٠-٩۰-۹]/g, c => String(c.charCodeAt(0) - (c <= "٩" ? 1632 : 1776)));
  const digits = localized.replace(/[\s()+-]/g, '').replace(/^(?:00964|964|0)/, '');
  return /^7[0-9]{9}$/.test(digits) ? '964' + digits : null;
};
const tabs={campaigns:'Campaigns',templates:'Templates',conversations:'WhatsApp chats',settings:'Settings'};
const activeTab = name => Object.hasOwn(tabs,name) ? name : 'campaigns';
const workspaces = new Map();
function workspace(id) {
  if (!workspaces.has(id)) workspaces.set(id, buildWorkspace(id));
  return workspaces.get(id);
}
function buildWorkspace(id) {
let profile = profileById.get(id);
const db = openProfile(id);
const transaction = action => {
  db.exec('BEGIN IMMEDIATE');
  try { const result = action(); db.exec('COMMIT'); return result; }
  catch (error) { db.exec('ROLLBACK'); throw error; }
};
const count = sql => db.prepare(sql).get().total;
let running = false;
let stop = false;

let credential;
try {credential=services.loadSender(profile.id);} catch { console.error('Sender unavailable for client',profile.id); }
let config = credential ? { token:credential, version:profile.version, sender:profile.sender, limit:profile.attempt_limit } : undefined;
const field = (form, key) => (form.get(key) || '').trim();
function templateFields(form) {
  const name = field(form, 'template'), language = field(form, 'lang');
  if (!/^[a-z0-9_]{1,512}$/.test(name) || !/^[a-z]{2,3}(?:_[A-Z]{2})?$/.test(language)) {
    throw Error('Enter the approved template name and language code.');
  }
  return { name, language: { code: language } };
}

async function graph(path, { method = 'GET', body, headers = {} } = {}) {
  const response = await fetch('https://graph.facebook.com/' + config.version + '/' + path, {
    method, body, redirect:'error', signal:AbortSignal.timeout(60000),
    headers:{ Authorization:'Bearer ' + config.token, ...headers }
  });
  const result = await response.json();
  if (!response.ok || result.error) throw Error('Meta error ' + (Number(result.error?.code) || response.status) + ': ' + (result.error?.message || response.statusText));
  return result;
}
const draftById = id => db.prepare('SELECT * FROM compositions WHERE id=?').get(id);
function buttonsFor(draft) {
  if (draft?.buttons) return JSON.parse(draft.buttons);
  return draft?.button_type ? [{type:draft.button_type,text:draft.button_label,...(draft.button_type==='URL'?{url:draft.button_url}:{})}] : [];
}
function readButtons(form) {
  const labels=form.getAll('button_label'),urls=form.getAll('button_url');
  const buttons=form.getAll('button_type').map((type,i)=>{
    const text=labels[i]?.trim(),url=urls[i]?.trim();
    if (!['URL','QUICK_REPLY'].includes(type)||!text||text.length>25) throw Error('Each button needs a label of 1–25 characters.');
    if(type==='QUICK_REPLY')return {type,text};
    const parsed=URL.parse(url);
    if(!parsed||parsed.protocol!=='https:'||parsed.username||parsed.password||url.length>2000||/[{}]/.test(url))throw Error('Each website button needs a static HTTPS address.');
    return {type,text,url};
  });
  if(buttons.length>10||buttons.filter(b=>b.type==='URL').length>2)throw Error('Use up to 10 buttons, including up to two websites.');
  if(new Set(buttons.map(b=>b.text.toLowerCase())).size!==buttons.length)throw Error('Give each button a distinct label.');
  if(buttons.filter((b,i)=>i&&b.type!==buttons[i-1].type).length>1)throw Error('Keep quick replies together and website buttons together.');
  return buttons;
}
function saveDraft(form) {
  const { name, language } = templateFields(form);
  const id = Number(field(form, 'draft_id'));
  const prior = id ? draftById(id) : null;
  if (id && prior?.status !== 'DRAFT') throw Error('Choose an editable draft.');
  const body=field(form,'body'),buttons=readButtons(form);
  const {type='',text:label='',url=''}=buttons[0]||{};
  if (!body || body.length > 1024 || /\{\{|\}\}/.test(body)) throw Error('Enter up to 1,024 characters without template variables.');
  if (db.prepare('SELECT 1 FROM compositions WHERE name=? AND lang=? AND id<>?').get(name, language.code, id)) throw Error('That template name and language already exist.');
  let image = form.has('remove_image') ? null : prior?.image ?? null;
  let mime = image ? prior.mime : null;
  const encoded = field(form, 'image');
  if (encoded) {
    const match = /^data:image\/(?:png|jpeg);base64,([A-Za-z0-9+/]+={0,2})$/.exec(encoded);
    if (!match) throw Error('Choose a PNG or JPEG image.');
    image = Buffer.from(match[1], 'base64');
    mime = image.subarray(0,8).equals(Buffer.from('89504e470d0a1a0a','hex')) ? 'image/png'
      : image.subarray(0,3).equals(Buffer.from('ffd8ff','hex')) ? 'image/jpeg' : null;
    if (!mime || image.length > 5000000) throw Error('Choose a PNG or JPEG image up to 5 MB.');
  }
  const values = [name,language.code,body,type,type ? label : '',type === 'URL' ? url : '',image,mime,JSON.stringify(buttons)];
  if (prior) {
    db.prepare('UPDATE compositions SET name=?,lang=?,body=?,button_type=?,button_label=?,button_url=?,image=?,mime=?,buttons=? WHERE id=?').run(...values,id);
    return draftById(id);
  }
  return draftById(db.prepare('INSERT INTO compositions(name,lang,body,button_type,button_label,button_url,image,mime,buttons,created) VALUES (?,?,?,?,?,?,?,?,?,?)').run(...values,Date.now()).lastInsertRowid);
}
const statusName=status=>({PENDING:'Under review',IN_APPEAL:'In appeal',APPROVED:'Accepted',REJECTED:'Rejected',DRAFT:'Not submitted',PAUSED:'Paused',DISABLED:'Disabled'})[status]||status;
function templateEvent(data){
 const id=String(data?.message_template_id||''),event=String(data?.event||'');
 if(/^\d+$/.test(id)&&['PENDING','APPROVED','REJECTED','IN_APPEAL','PAUSED','DISABLED','DELETED','PENDING_DELETION','LIMIT_EXCEEDED'].includes(event))
   db.prepare('UPDATE compositions SET status=? WHERE meta_id=? AND waba=?').run(event,id,profile.waba);
}
async function submitDraft(draft) {
  if(!config)throw Error('Configure the Meta connection in Settings first.');
  if (!profile.waba || (draft.image && !profile.app_id)) throw Error('In Meta connection, add the WhatsApp Business Account ID and, for images, Meta App ID.');
  const components = [{ type:'BODY', text:draft.body }];
  if (draft.image) {
    const query = new URLSearchParams({ file_length:String(draft.image.length), file_type:draft.mime, file_name:draft.mime === 'image/png' ? 'header.png' : 'header.jpg' });
    const session = await graph(profile.app_id + '/uploads?' + query, { method:'POST' });
    if (typeof session.id !== 'string' || !/^upload:[^/?#]+(?:\?[^#]*)?$/.test(session.id)) throw Error('Meta did not return an upload session.');
    const upload = await graph(session.id, { method:'POST', body:draft.image, headers:{ Authorization:'OAuth ' + config.token, file_offset:'0', 'Content-Type':'application/octet-stream' } });
    if (!upload.h) throw Error('Meta did not return an image handle.');
    components.unshift({ type:'HEADER', format:'IMAGE', example:{ header_handle:[upload.h] } });
  }
  const buttons=buttonsFor(draft);
  if(buttons.length)components.push({type:'BUTTONS',buttons});
  const result = await graph(profile.waba + '/message_templates', { method:'POST', headers:{ 'Content-Type':'application/json' }, body:JSON.stringify({ name:draft.name,language:draft.lang,category:'MARKETING',components }) });
  if (!/^\d+$/.test(result.id ?? '')) throw Error('Meta did not return a template ID. Check WhatsApp Manager before retrying.');
  db.prepare('UPDATE compositions SET meta_id=?,status=?,waba=? WHERE id=?').run(result.id,result.status || 'PENDING',profile.waba,draft.id);
}
async function refreshDraft(draft) {
  if (!draft?.meta_id || draft.waba !== profile.waba) throw Error('Select a template submitted under this client’s current WhatsApp Business Account.');
  const { status } = await graph(draft.meta_id + '?fields=status');
  if (!status) throw Error('Meta did not return an approval status.');
  db.prepare('UPDATE compositions SET status=? WHERE id=?').run(status,draft.id);
  return status;
}
let lastPoll=0,checking=false,afterId=0;
async function checkReviews(){
 // Limit automatic lookups per client across all open template windows.
 if(config&&profile.waba&&!running&&!checking&&Date.now()-lastPoll>=90000){
   lastPoll=Date.now();checking=true;
   try{
     const pending=db.prepare("SELECT id,meta_id,waba FROM compositions WHERE waba=? AND status='PENDING' AND meta_id IS NOT NULL ORDER BY (id<=?),id LIMIT 4").all(profile.waba,afterId);
     if(pending.length)afterId=pending.at(-1).id;
     await Promise.allSettled(pending.map(d=>refreshDraft(d)));
   }finally{checking=false;}
 }
 return db.prepare('SELECT id,status FROM compositions').all().map(d=>({...d,label:statusName(d.status)}));
}
async function composedTemplate(id) {
  const draft = draftById(id);
  const status = await refreshDraft(draft);
  if (status !== 'APPROVED') throw Error('This template cannot be sent. Meta status: ' + status);
  const components = [];
  if (draft.image) {
    const media = new FormData();
    media.set('messaging_product','whatsapp');
    media.set('file',new Blob([draft.image],{ type:draft.mime }),draft.mime === 'image/png' ? 'header.png' : 'header.jpg');
    const result = await graph(config.sender + '/media',{ method:'POST',body:media });
    if (!result.id) throw Error('Meta did not return a media ID.');
    components.push({ type:'header',parameters:[{ type:'image',image:{ id:result.id } }] });
  }
  buttonsFor(draft).forEach((button,index)=>{
    if(button.type==='QUICK_REPLY')components.push({type:'button',sub_type:'quick_reply',index:String(index),parameters:[{type:'payload',payload:'reply_'+draft.id+'_'+index}]});
  });
  return { name:draft.name,language:{ code:draft.lang },...(components.length ? { components } : {}) };
}

async function send(phone, template) {
  try {
    const response = await fetch('https://graph.facebook.com/' + config.version + '/' + config.sender + '/messages', {
      method: 'POST', redirect: 'error', signal: AbortSignal.timeout(30000),
      headers: { Authorization: 'Bearer ' + config.token, 'Content-Type': 'application/json' },
      body: JSON.stringify({ messaging_product: 'whatsapp', to: phone, type: 'template', template })
    });
    const body = await response.json();
    if (response.ok && body.messages?.[0]?.id) return ['accepted', body.messages[0].id];
    if (response.status >= 400 && response.status < 500) {
      return ['rejected', 'HTTP ' + response.status + ', Meta code ' + (Number(body.error?.code) || 'unknown')];
    }
    return ['uncertain', 'HTTP ' + response.status];
  } catch { return ['uncertain', 'Connection or response error']; }
}
// A contact has exactly one job per campaign. Only untouched, pending jobs can move.
function campaignWaves(cid){
 return db.prepare(`SELECT w.*,(SELECT title FROM batch_info WHERE campaign=w.campaign AND num=w.num) title,count(j.phone) audience,
   count(CASE WHEN j.status='pending' THEN 1 END) pending,
   count(CASE WHEN j.status='accepted' THEN 1 END) accepted,
   count(CASE WHEN j.status IN ('uncertain','rejected') OR r.failed IS NOT NULL THEN 1 END) issues,
   count(CASE WHEN j.status='accepted' AND r.stage>=2 THEN 1 END) delivered
   FROM waves w LEFT JOIN jobs j ON j.campaign=w.campaign AND j.wave=w.num
   LEFT JOIN receipts r ON r.mid=j.detail WHERE w.campaign=? GROUP BY w.num ORDER BY w.num DESC`).all(cid);
}
const listFilter="(?='[]' OR c.phone IN (SELECT phone FROM members WHERE name IN (SELECT value FROM json_each(?))))";
function selection(form){
 const names=[...new Set(form.getAll('source').filter(Boolean))];
 if(names.some(n=>!db.prepare('SELECT 1 FROM customer_lists WHERE name=?').get(n)))throw Error('Refresh your customer lists.');
 return {source:names.join(' + '),filter:JSON.stringify(names)};
}
function listPicker(names=[]){
 return '<fieldset><legend>Customer lists</legend><small>Choose one or more. Leave empty for all lists. Numbers count once.</small>'+db.prepare('SELECT name,count(*) n FROM members GROUP BY name ORDER BY name').all().map(r=>'<label><input type="checkbox" name="source" value="'+escape(r.name)+'" '+(names.includes(r.name)?'checked':'')+'> '+escape(r.name)+' · '+r.n+'</label>').join('')+'</fieldset>';
}
function audienceGroups(cid,filter){
 const groups=db.prepare(`SELECT c.source,count(*) total,
   sum(s.phone IS NOT NULL) blocked,
   sum(s.phone IS NULL AND j.phone IS NULL) fresh,
   count(CASE WHEN s.phone IS NULL AND j.status='pending' AND j.attempted IS NULL THEN 1 END) movable,
   sum(s.phone IS NULL AND j.phone IS NULL AND ${priorAudience}) reserved,
   sum(s.phone IS NULL AND j.status='pending' AND j.attempted IS NULL AND ${priorAudience}) overlap
   FROM contacts c LEFT JOIN suppressed s ON s.phone=c.phone
   LEFT JOIN jobs j ON j.campaign=? AND j.phone=c.phone
   WHERE ${listFilter} GROUP BY c.source ORDER BY c.source COLLATE NOCASE`).all(cid,config.sender,cid,config.sender,cid,filter,filter);
 const all={source:'',total:0,blocked:0,fresh:0,movable:0,reserved:0,overlap:0};
 for(const g of groups)for(const k of ['total','blocked','fresh','movable','reserved','overlap'])all[k]+=g[k]||0;
 return [all,...groups];
}
function sourceOptions(groups){
 return groups.map((g,i)=>`<option value="${escape(g.source)}" data-reserved="${g.reserved}" data-overlap="${g.overlap}" data-total="${g.total}" data-fresh="${g.fresh}" data-blocked="${g.blocked}" data-movable="${g.movable}">${i?escape(g.source):'All sources'} · ${g.fresh} new${g.movable?' · '+g.movable+' pending':''}</option>`).join('');
}
// Optional cross-campaign protection includes reserved and uncertain sends.
const priorAudience=`EXISTS (SELECT 1 FROM jobs p JOIN campaigns pc ON pc.id=p.campaign
 WHERE p.phone=c.phone AND pc.demo=0 AND pc.id<>? AND pc.sender=?
 AND p.status IN ('pending','sending','accepted','uncertain'))`;
function rememberBatch(form,cid,num,actor){
 const title=field(form,'batch_name')||'Batch '+num;
 if(title.length>100)throw Error('Batch names must be 100 characters or fewer.');
 const author=registry.prepare('SELECT name FROM users WHERE id=?').get(actor)?.name||'Team';
 db.prepare('INSERT INTO batch_info VALUES(?,?,?,?,?)').run(cid,num,title,author,+form.has('exclude_prior'));
}
function queueWave(form,actor,listAccess){
 const cid=Number(field(form,'id')),limit=Number(field(form,'audience')), {source,filter}=selection(form);
 const move=form.has('move_pending'),newest=field(form,'order')==='newest';
 if(!Number.isSafeInteger(cid)||cid<=0||!/^\d+$/.test(field(form,'audience'))||!Number.isSafeInteger(limit)||limit<0)throw Error('Enter a valid recipient limit.');
 return transaction(()=>{
   const c=db.prepare('SELECT * FROM campaigns WHERE id=? AND demo=0').get(cid);
   if(!c||c.sender!==config.sender)throw Error('Campaign or sender changed. Check your client settings.');
   const last=db.prepare('SELECT num,token FROM waves WHERE campaign=? ORDER BY num DESC LIMIT 1').get(cid);
   if(!last||last.token!==field(form,'previous'))throw Error('Campaign changed. Review the latest wave before continuing.');
   const num=last.num+1;
   // Limit the combined selection in import order. On conflict, never reset a send attempt.
   const result=db.prepare(`INSERT INTO jobs(campaign,phone,wave)
    SELECT ?,c.phone,? FROM contacts c
    LEFT JOIN jobs j ON j.campaign=? AND j.phone=c.phone
    WHERE ${listFilter} AND NOT EXISTS (SELECT 1 FROM suppressed s WHERE s.phone=c.phone) AND (?=0 OR NOT ${priorAudience})
      AND (j.phone IS NULL OR (?=1 AND j.status='pending' AND j.attempted IS NULL))
    ORDER BY c.rowid ${newest?'DESC':'ASC'} LIMIT ?
    ON CONFLICT(campaign,phone) DO UPDATE SET wave=excluded.wave
    WHERE jobs.status='pending' AND jobs.attempted IS NULL AND ?=1`).run(cid,num,cid,filter,filter,+form.has("exclude_prior"),cid,c.sender,+move,limit||-1,+move);
   if(db.prepare('SELECT count(*) n FROM jobs WHERE campaign=?').get(cid).n>services.limit('campaign'))throw Error('This wave exceeds the campaign limit.');
   if(!listAccess&&result.changes!==limit)throw Error('Cannot queue that many recipients. Try a smaller count or contact an administrator.');
   if(!result.changes)throw Error('No eligible contacts for this selection. Choose another source or add new opted-in contacts.');
   if(form.has('expected')&&result.changes!==Number(field(form,'expected')))throw Error('The audience size changed. Review the updated counts and queue again.');
   db.prepare('INSERT INTO waves(campaign,num,source,created,token,ordering) VALUES(?,?,?,?,?,?)').run(cid,num,source,Date.now(),randomUUID(),newest?'Newest first':'Oldest first');
   rememberBatch(form,cid,num,actor);
   return {label:c.label+' · Wave '+num+' · '+result.changes+' recipients',num,queued:result.changes};
 });
}

async function batch(campaign, wave, size, actor, notify,token,request) {
  running = true;
  stop = false;
  let sent = 0;
  try {
    const pending = db.prepare(`SELECT j.phone FROM jobs j JOIN waves w ON w.campaign=j.campaign AND w.num=j.wave
      WHERE j.campaign=? AND j.wave=? AND w.token=? AND j.status='pending' AND j.attempted IS NULL
      AND j.phone NOT IN (SELECT phone FROM suppressed) ORDER BY j.rowid LIMIT 1`);
    const update = db.prepare('UPDATE jobs SET status=?, detail=? WHERE campaign=? AND phone=?');
    const attempts = db.prepare('SELECT (SELECT count(*) FROM jobs j JOIN campaigns c ON c.id=j.campaign WHERE c.demo=0 AND attempted>?) + (SELECT count(*) FROM prior_attempts WHERE stamp>?) AS total');
    const text=templateText(campaign);
    const template = campaign.composition ? await composedTemplate(campaign.composition) : { name: campaign.template, language: { code: campaign.lang } };
    for (; sent < size && !stop && services.canStillSend(actor, profile.id); sent++) {
      const now = Date.now();
      if (attempts.get(now - 86400000,now - 86400000).total >= config.limit) {
        notify('Local rolling 24-hour attempt cap reached.');
        return;
      }
      const job = pending.get(campaign.id,wave.num,wave.token);
      if (!job) break;
      services.quota(actor,profile.id,token,request,true);
      const claim=db.prepare(`UPDATE jobs SET status='sending',attempted=? WHERE campaign=? AND phone=? AND wave=?
        AND status='pending' AND attempted IS NULL AND phone NOT IN (SELECT phone FROM suppressed)
        AND EXISTS(SELECT 1 FROM waves WHERE campaign=? AND num=? AND token=?)`).run(now,campaign.id,job.phone,wave.num,campaign.id,wave.num,wave.token);
      if(!claim.changes)break;
      const [status, detail] = await send(job.phone, template);
      transaction(()=>{
        update.run(status, detail, campaign.id, job.phone);
        if(status==='accepted')outgoing(detail,job.phone,campaign.id,text,now);
      });
      if (status === 'accepted') services.audit(actor,'message-accepted',profile.id,campaign.label);
      if (status !== 'accepted') {
        notify('Batch paused on ' + status + ' response: ' + detail + '. Review the results before resuming.');
        return;
      }
      if (!stop && sent + 1 < size) await new Promise(resolve => setTimeout(resolve, 1000));
    }
    notify('Wave '+wave.num+' batch ended. ' + sent + ' accepted by Meta.');
  } catch (error) { notify('Batch paused: ' + error.message); }
  finally {
    running = false;
    services.audit(actor,'batch-finished',profile.id,campaign.label + ' · Wave '+wave.num+' · ' + sent + ' accepted');
  }
}


const putMessage=db.prepare(`INSERT OR IGNORE INTO messages(mid,phone,sender,campaign,outgoing,body,stamp,seen,demo,contact,direct)
 VALUES(?,?,?,?,?,?,?,?,?,?,?)`);
function outgoing(mid,phone,campaign,body,stamp,options={}) {
  putMessage.run(mid,phone,options.sender||profile.sender,campaign,1,body,stamp,1,options.demo?1:0,options.name||null,options.direct?1:0);
}
function templateText(c) {
  const d=c.composition?draftById(c.composition):null;
  return d ? [d.image?'[Image]':'',d.body,...buttonsFor(d).map(b=>'['+b.text+']'+(b.url?' '+b.url:''))].filter(Boolean).join('\n') : 'Template · '+c.template;
}
function seedDemo() {
  if(db.prepare('SELECT 1 FROM campaigns WHERE demo=1').get())throw Error('The demo campaign is already available.');
  const cid=db.prepare("INSERT INTO campaigns(label,template,lang,sender,demo,created) VALUES('Weekend coffee offer','weekend_invite','en','sample',1,?)").run(Date.now()).lastInsertRowid;
  db.prepare("INSERT INTO waves VALUES(?,1,'Demo',?,?,'Oldest first')").run(cid,Date.now(),randomUUID());
  const names=['Maya Carter','Omar Hassan','Nora Wells','Adam King','Lina Aziz','Ali Reed','Ivy Lane','Sam Miller'];
  const replies=['Do you have oat milk?','What time do you close on Friday?','Count me in!'];
  const now=Date.now()-3600000;
  for (let i=0;i<names.length;i++){
    const phone='sample'+i,mid=randomUUID(),stamp=now+i*1000,opts={sender:'sample',demo:true,name:names[i]};
    db.prepare("INSERT INTO jobs(campaign,phone,status,attempted,detail) VALUES(?,?,'accepted',?,?)").run(cid,phone,stamp,mid);
    outgoing(mid,phone,cid,'Hi '+names[i].split(' ')[0]+'! Show this message for 20% off your coffee this weekend. Would you like to see the menu?',stamp,opts);
    db.prepare('INSERT INTO receipts(mid,stage) VALUES(?,?)').run(mid,i<5?3:i<7?2:1);
    if(i<3)putMessage.run(randomUUID(),phone,'sample',cid,0,replies[i],stamp+120000+i*60000,i===0?1:0,1,names[i],0);
    if(i===0){
      const response=randomUUID();
      outgoing(response,phone,cid,'Yes, oat milk is available at both branches.',stamp+200000,{...opts,direct:true});
      db.prepare('INSERT INTO receipts(mid,stage) VALUES(?,3)').run(response);
    }
  }
}
if(id==='default'&&!db.prepare("SELECT 1 FROM release_flags WHERE name='sample53'").get())transaction(()=>{
  seedDemo();db.exec("INSERT INTO release_flags VALUES('sample53')");
});
function ingest(value) {
  if(value.metadata?.phone_number_id!==profile.sender)return;
  transaction(()=>{
    for(const item of value.statuses||[]){
      const stage=['','sent','delivered','read'].indexOf(item.status);
      if(!item.id||(![1,2,3].includes(stage)&&item.status!=='failed'))continue;
      db.prepare(`INSERT INTO receipts(mid,stage,failed) VALUES(?,?,?) ON CONFLICT(mid) DO UPDATE SET
       stage=max(stage,excluded.stage),failed=coalesce(excluded.failed,failed)`).run(item.id,Math.max(0,stage),item.status==='failed'?String(item.errors?.[0]?.code||'Failed'):null);
    }
    for(const item of value.messages||[]){
      const phone=item.from;
      if(!/^\d{5,20}$/.test(phone)||!item.id)continue;
      const stamp=Number(item.timestamp)*1000||Date.now();
      const src=item.context?.id?
        db.prepare('SELECT campaign FROM messages WHERE phone=? AND sender=? AND mid=? AND outgoing=1').get(phone,profile.sender,item.context.id):
        db.prepare('SELECT campaign FROM messages WHERE phone=? AND sender=? AND outgoing=1 AND stamp<=? ORDER BY stamp DESC,seq DESC LIMIT 1').get(phone,profile.sender,stamp+999);
      const place=item.location?[item.location.name,item.location.address,item.location.latitude,item.location.longitude].filter(v=>v!=null).join(' · '):'';
      const body=item.text?.body||item.button?.text||item.interactive?.button_reply?.title||item.interactive?.list_reply?.title||place||
        '['+String(item.type||'attachment')+'] '+(item[item.type]?.caption||item.document?.filename||item.reaction?.emoji||'');
      const name=value.contacts?.find(c=>c.wa_id===phone)?.profile?.name||null;
      putMessage.run(item.id,phone,profile.sender,src?.campaign??null,0,String(body).slice(0,12000),stamp,0,0,name,0);
      const media=item[item.type];
      if(['image','sticker','audio','video','document'].includes(item.type)&&/^\d{4,40}$/.test(media?.id||'')){
        db.prepare('INSERT OR IGNORE INTO attachments VALUES(?,?,?)').run(item.id,media.id,item.type);
      }
    }
  });
}
async function attachment(seq){
 const file=db.prepare('SELECT a.media_id,a.kind FROM messages m JOIN attachments a ON m.mid=a.mid WHERE m.seq=? AND m.sender=? AND m.demo=0 AND m.outgoing=0').get(seq,profile.sender);
 if(!file||!config)return null;
 const sender=config.sender;
 const info=await graph(file.media_id+'?phone_number_id='+sender);
 const endpoint=URL.parse(info.url);
 if(!endpoint||endpoint.origin!=='https://lookaside.fbsbx.com'||endpoint.username||endpoint.password||sender!==config.sender)return null;
 const limit=20000000;
 if(Number(info.file_size)>limit)return null;
 const response=await fetch(endpoint,{headers:{Authorization:'Bearer '+config.token},redirect:'error',signal:AbortSignal.timeout(30000)});
 if(!response.ok||!response.body)return null;
 const chunks=[];let length=0;
 for await(const chunk of response.body){
   length+=chunk.length;
   if(length>limit)return null;
   chunks.push(chunk);
 }
 const kind=String(info.mime_type||'').split(';')[0];
 const inline=/^(image\/(png|jpeg|webp)|video\/(mp4|3gpp)|audio\/(mpeg|mp4|ogg|aac|amr))$/.test(kind);
 return {bytes:Buffer.concat(chunks),mime:inline?kind:'application/octet-stream',download:!inline,ext:kind==='application/pdf'?'pdf':'bin'};
}
const allCampaigns=()=>db.prepare(`WITH totals AS (
 SELECT j.campaign,max(j.wave) latestWave,count(*) audience,sum(j.status='pending') pending,sum(j.status='sending') sending,
 sum(j.status='accepted' AND coalesce(r.stage,0)>=1) sent,
 sum(j.status='accepted' AND coalesce(r.stage,0)>=2) received,
 sum(j.status='accepted' AND coalesce(r.stage,0)>=3) opened,
 sum(j.status='accepted' AND coalesce(r.stage,0)=0 AND r.failed IS NULL) waiting,
 sum(j.status IN ('rejected','uncertain') OR r.failed IS NOT NULL) issues,
 sum(j.status='suppressed') skipped
 FROM jobs j LEFT JOIN receipts r ON r.mid=j.detail GROUP BY j.campaign),
 answers AS (SELECT campaign,count(DISTINCT phone) answered FROM messages WHERE outgoing=0 GROUP BY campaign)
 SELECT c.*,t.*,w.token,coalesce(a.answered,0) answered FROM campaigns c JOIN waves w ON w.campaign=c.id AND w.num=1 LEFT JOIN totals t ON c.id=t.campaign
 LEFT JOIN answers a ON c.id=a.campaign ORDER BY c.created DESC,c.id DESC`).all();
function stats(){
 const total=count('SELECT count(*) total FROM messages m JOIN receipts r ON m.mid=r.mid WHERE m.demo=0 AND m.outgoing=1 AND r.stage>=1');
 const unread=count('SELECT count(*) total FROM messages WHERE outgoing=0 AND seen=0 AND demo=0');
 const unanswered=count(`SELECT count(*) total FROM messages i WHERE i.outgoing=0 AND i.demo=0 AND NOT EXISTS
 (SELECT 1 FROM messages o WHERE o.outgoing=1 AND o.direct=1 AND o.sender=i.sender AND o.phone=i.phone AND o.stamp>=i.stamp)`);
 const active=count("SELECT count(DISTINCT campaign) total FROM jobs WHERE status IN ('pending','sending')");
 return {total,unread,unanswered,active,demo:!!db.prepare('SELECT 1 FROM campaigns WHERE demo=1').get(),connected:!!config};
}
function deleteCampaign(cid){
  const c=db.prepare('SELECT * FROM campaigns WHERE id=?').get(cid);
  if(!c)throw Error('That campaign is no longer available.');
  transaction(()=>{
    if(c.demo){
      db.prepare('DELETE FROM receipts WHERE mid IN (SELECT mid FROM messages WHERE campaign=?)').run(cid);
      db.prepare('DELETE FROM messages WHERE campaign=?').run(cid);
    }else{
      db.prepare('INSERT INTO prior_attempts SELECT attempted FROM jobs WHERE campaign=? AND attempted>?').run(cid,Date.now()-86400000);
      db.prepare('UPDATE messages SET campaign=NULL WHERE campaign=?').run(cid);
    }
    db.prepare('DELETE FROM batch_info WHERE campaign=?').run(cid);
    db.prepare('DELETE FROM waves WHERE campaign=?').run(cid);
    db.prepare('DELETE FROM jobs WHERE campaign=?').run(cid);
    db.prepare('DELETE FROM campaigns WHERE id=?').run(cid);
  });
  return c.label;
}
async function chatAction(route,form,actor,token){
  const row=db.prepare('SELECT * FROM messages WHERE seq=?').get(Number(field(form,'thread')));
  if(!row)throw Error('Select a chat.');
  const {sender,phone,demo}=row;
  const last=db.prepare('SELECT * FROM messages WHERE phone=? AND sender=? AND outgoing=0 ORDER BY stamp DESC,seq DESC LIMIT 1').get(phone,sender);
  if(!last)throw Error('There are no incoming messages.');
  if(route==='/reply'){
    const body=field(form,'reply');
    if(!body||body.length>4096)throw Error('Enter a reply of up to 4,096 characters.');
    let mid=randomUUID();
    if(!demo){
      if(!config||config.sender!==sender||!services.canStillSend(actor,profile.id))throw Error('Check your sender and permissions.');
      if(db.prepare('SELECT 1 FROM suppressed WHERE phone=?').get(phone))throw Error('This contact has opted out.');
      if(Date.now()-last.stamp>=86400000)throw Error('The reply window has closed. Use an approved template.');
      services.quota(actor,profile.id,token,null,true);
      const result=await graph(sender+'/messages',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({messaging_product:'whatsapp',to:phone,type:'text',text:{body}})});
      mid=result.messages?.[0]?.id;
      if(!mid)throw Error('No message ID returned. Check your WhatsApp inbox before retrying.');
    }
    outgoing(mid,phone,last.campaign,body,Date.now(),{sender,demo,direct:true});
  }
  db.prepare('UPDATE messages SET seen=1 WHERE phone=? AND sender=? AND outgoing=0 AND seq<=?').run(phone,sender,last.seq);
}
function page(query, session) {
 const tab=activeTab(query.get('tab')),can=a=>services.allowed(session,a);
 const hidden=(name,v)=>'<input type="hidden" name="'+name+'" value="'+escape(v)+'">';
 const post=(action,fields,label,style='')=>can(action)?`<form method="post" class="${style}" action="/${action}">${hidden('profile_id',id)+hidden('tab',tab)+hidden('csrf',session.csrf)+fields}<button>${label}</button></form>`:'';
 const drafts=['templates','campaigns','settings'].includes(tab)?db.prepare('SELECT id,name,lang,status,waba,created FROM compositions ORDER BY created DESC,id DESC').all():[];
 const options=drafts.filter(d=>d.status==='APPROVED'&&d.waba===profile.waba).map(d=>`<option value="${d.id}">${escape(d.name)} · ${escape(d.lang)}</option>`).join('');
 const approved=`<label>Approved template<select name="composition"><option value="">Enter a Meta template name</option>${options}</select></label>
 <div class="pair manual"><label>Template name<input name="template" placeholder="weekend_offer"></label><label>Language code<input name="lang" value="ar"></label></div>`;
 const listAccess=can('audience-preview');
 const eligible=listAccess&&count('SELECT count(*) AS total FROM contacts WHERE phone NOT IN (SELECT phone FROM suppressed)');
 const stopped=count('SELECT count(*) AS total FROM suppressed');
 const heading=(title,extra='')=>`<div class="heading"><h1>${title}</h1><div class="actions">${extra}</div></div>`;
 const empty=text=>'<p class="empty">'+text+'</p>';
 const badge=text=>'<span class="pill">'+escape(text)+'</span>';
 const fieldInput=(key,label,value='',type='text',attrs='')=>`<label>${label}<input name="${key}" type="${type}" value="${escape(value)}" ${attrs}></label>`;
 const link=(href,label)=>`<a class="btn" href="${href}">${label}</a>`;
 const created=t=>t?new Date(t).toISOString().slice(0,16).replace('T',' ')+' UTC':'Earlier version';
 const search=kind=>'<input type="search" class="search" aria-label="Search '+kind+' by name" placeholder="Search '+kind+' by name…">';
 const countOnly=fieldInput('audience','Number of recipients','','number','min="1" step="1" required')+
   '<small>Only eligible recipients are queued.</small>';
 const batchFields='<fieldset><legend>Audience batch</legend>'+fieldInput('batch_name','Batch name (optional)','','text','maxlength="100" placeholder="Weekend offer · 1"')+
   '<label><input type="checkbox" name="exclude_prior" checked> Exclude recipients in other campaigns</label><small>Skips queued, in-progress, uncertain and accepted numbers for this sender across saved campaigns. Opt-outs and previous attempts within this campaign are always excluded.</small></fieldset>';
 let content='';
 if(tab==='campaigns'){
   const campaigns=allCampaigns();
   const settingsId=Number(query.get('settings'));
   const settings=campaigns.find(c=>c.id===settingsId);
   if(query.has('settings')){
     const back=link('/?tab=campaigns','← Campaigns');
     if(!settings)return heading('Campaign settings',back)+empty('Campaign unavailable. Return to Campaigns to choose another.');
     const c=settings,history=campaignWaves(c.id),last=history[0];
     const here='/?tab=campaigns&amp;settings='+c.id;
     const key=hidden('id',c.id)+hidden('from_settings','1');
     const enabled=!c.demo&&can('queue-wave')&&config&&config.sender===c.sender;
     const groups=enabled&&listAccess?audienceGroups(c.id,selection(query).filter):[];
     const waveRows=history.map(w=>{
       const action=enabled&&!running&&w.pending?`<details class="wave-send"><summary>Send batch</summary>${post('batch',key+hidden('wave',w.num)+hidden('wave_token',w.token)+fieldInput('size','Wave '+w.num+' batch size',Math.min(20,w.pending),'number','min="1" max="'+Math.min(1000,w.pending)+'" required')+fieldInput('confirm','Type SEND to confirm','','text','required autocomplete="off"'),'Send wave '+w.num)}</details>`:'';
       return `<tr><td><b>Wave ${w.num}</b><small>${escape(w.title)}</small><small>${created(w.created)}</small></td>${listAccess?`<td class="namecell">${escape(w.source||'All sources')}<small>${escape(w.ordering)}</small></td>`:''}<td class="num">${w.audience}</td><td class="num">${w.pending}</td><td class="num">${w.accepted}</td><td class="num">${w.delivered}</td><td class="num">${w.issues}</td><td>${action||(!w.pending?badge(w.audience?'Closed':'Moved'):'')}</td></tr>`;
     }).join('');
     const composer=enabled&&!running&&!listAccess
       ? '<section class="wave-new"><h2>New wave</h2>'+post('queue-wave',key+hidden('previous',last.token)+countOnly,'Queue wave '+(last.num+1))+'</section>'
       : enabled&&!running?`<section class="wave-new"><form method="get"><input type="hidden" name="tab" value="campaigns"><input type="hidden" name="settings" value="${c.id}">${listPicker(query.getAll("source"))}<button>Apply lists and preview</button></form><div class="heading"><h2>New wave</h2>${badge('Wave '+(last.num+1))}</div>
       ${post('queue-wave',key+hidden('previous',last.token)+hidden('expected',groups[0].fresh)+
       query.getAll('source').map(n=>hidden('source',n)).join('') +batchFields+'<b>Applied lists · '+escape(selection(query).source||'All')+'</b><select hidden id="preview-counts">'+sourceOptions(groups.slice(0,1))+'</select>'+
       '<div class="pair"><label>Import order<select name="order"><option value="oldest">Oldest first</option><option value="newest">Newest first</option></select></label>'+
       fieldInput('audience','Recipient limit',0,'number','min="0" required')+'</div>'+
       '<small>Use 0 for everyone eligible in the selected source.</small>'+
       (groups[0].movable?'<label class="move"><input type="checkbox" name="move_pending"> Include pending contacts from earlier waves<small>Selected contacts move to this wave and leave the original queue. Only untouched numbers can move.</small></label>':'')+
       '<small>Queue first, then confirm sending in Wave history.</small>','Queue wave '+(last.num+1),'wave-form')}
     </section>
     <section class="wave-review"><h2>Audience preview</h2><div aria-live="polite"><strong id="wave-size">${groups[0].fresh}</strong><p>contacts in this wave</p>
     <div class="breakdown"><span>Already attempted</span><b id="wave-used"></b><span>Opted out</span><b id="wave-blocked"></b><span>Pending in earlier waves</span><b id="wave-pending"></b><span>Available before limit</span><b id="wave-available"></b></div>
     <p id="wave-empty" class="notice" hidden>No new contacts match. Change the source, include untouched pending contacts if available, or ask an admin to import more opted-in contacts.</p></div>
     <p class="hint">Each phone number can receive this campaign once. Even failed or uncertain attempts stay excluded.</p></section>`:'';
     return heading('Campaign settings',back+link(here,'Refresh'))+
       `<div class="campaign-title"><h2>${escape(c.label)}</h2><small>${escape(c.template)} · ${escape(c.lang)} · ${c.audience} unique recipients</small></div>`+
       (c.demo?'<p class="notice">Demo campaign · Open a live campaign to queue a new audience.</p>':!can('queue-wave')?'<p class="notice">You need sending permission to queue or send waves.</p>':!enabled?'<p class="notice">Reconnect the original sender to manage this campaign.</p>':'')+
       (running?'<div class="notice">A batch or request is in progress. Refresh to see updated counts.</div>'+post('stop',key,'Stop after current message'):'')+
       (composer?'<div class="grid">'+composer+'</div>':'')+
       `<section><div class="heading"><h2>Wave history</h2>${badge(history.length+(history.length===1?' wave':' waves'))}</div><div class="scroll"><table><thead><tr><th>Wave</th>${listAccess?'<th>Audience</th>':''}<th>Contacts</th><th>Pending</th><th>Accepted</th><th>Delivered</th><th>Issues</th><th>Action</th></tr></thead><tbody>${waveRows}</tbody></table></div><p class="hint">Accepted counts Meta confirmations. Delivered includes read receipts. Each batch sends from its own wave only.</p></section>`;
   }
   const batches=db.prepare(`SELECT c.label,w.campaign,w.num,w.created,b.title,b.author,count(j.phone) audience,
      count(CASE WHEN j.status='accepted' THEN 1 END) accepted,
      count(CASE WHEN j.status='accepted' AND r.stage>=2 THEN 1 END) delivered
      FROM waves w JOIN campaigns c ON c.id=w.campaign LEFT JOIN batch_info b USING(campaign,num)
      LEFT JOIN jobs j ON j.campaign=w.campaign AND j.wave=w.num LEFT JOIN receipts r ON r.mid=j.detail
      WHERE c.demo=0 GROUP BY w.campaign,w.num ORDER BY w.created DESC,w.campaign DESC,w.num DESC`).all();
   const addDemo=campaigns.some(c=>c.demo)?'':post('add-demo','','Add demo campaign','quiet');
   const rows=campaigns.map(c=>{
     const details=['pending','sending','waiting','issues','skipped'].filter(k=>c[k]).map(k=>c[k]+' '+(({waiting:'awaiting receipt',issues:'to review'})[k]||k));
     const url='/?tab=conversations&amp;campaign='+c.id;
     const key=hidden('id',c.id);
     const settingsLink=link('/?tab=campaigns&amp;settings='+c.id,'Campaign settings');
     const send=!running&&!c.demo&&c.pending&&c.latestWave===1&&can('batch')?`<details><summary>Send batch</summary>${post('batch',key+hidden('wave',1)+hidden('wave_token',c.token)+fieldInput('size','Batch size',Math.min(20,c.pending),'number','min="1" max="1000" required')+fieldInput('confirm','Type SEND to confirm','','text','required'),'Send batch')}</details>`:'';
     const del=!running&&can('delete-campaign')?`<details class="delete"><summary>Delete</summary><p>${c.demo?'Remove the demo and its chats?':'Remove this campaign and its queue? Live chats will be kept.'}</p>${post('delete-campaign',key+hidden('confirm','delete'),'Confirm delete','danger')}</details>`:'';
     return `<tr data-name="${escape(c.label)}" data-href="${url}"><td><a class="rowlink" href="${url}">${escape(c.label)}</a> ${c.demo?badge('Demo'):''}<small>${escape(c.template)} · ${c.audience||0} recipients${c.latestWave>1?' · '+c.latestWave+' waves':''}</small><small>${created(c.created)}</small>${details.length?'<small>'+details.join(' · ')+'</small>':''}</td>
     ${['sent','received','opened','answered'].map(k=>'<td class="num">'+(c[k]||0)+'</td>').join('')}
     <td><div class="actions">${(can('export')?link('/report?profile='+id+'&amp;id='+c.id,'CSV'):'')+settingsLink+send+del}</div></td></tr>`;
   }).join('');
   content=heading('Campaigns',addDemo+link('/?tab=campaigns','Refresh'))+`<section><div class="heading"><h2>Campaign history</h2><div class="actions">${search('campaigns')+badge(campaigns.length+(campaigns.length===1?' campaign':' campaigns'))}</div></div><p role="status" id="no-match" hidden>No matching campaigns.</p>
   ${rows?`<div class="scroll"><table><thead><tr><th>Campaign</th><th>Sent</th><th>Received</th><th>Read</th><th>Answered</th><th>Actions</th></tr></thead><tbody>${rows}</tbody></table></div>`:empty('No campaigns yet. Create one below or try the demo.')}
   <p class="hint">Open a campaign to view its chats. Received counts deliveries. Answered counts unique recipients who replied. Live totals use WhatsApp receipts.</p></section>
   <div class="grid">${can('create')?`<section><div class="heading"><h2>New campaign</h2>${listAccess?badge(eligible+' across all lists'):''}</div>${post('create',fieldInput('label','Campaign name','','text','required maxlength="100" placeholder="Weekend offer"')+approved+(listAccess?listPicker()+batchFields+fieldInput('audience','Recipients · use 0 for all eligible contacts','0','number','min="0" required')+'<p class="notice" id="batch-preview" aria-live="polite"></p>':countOnly)+'<small>Creating a campaign queues contacts. Review the queue before sending.</small>','Create campaign')}</section>`:''}
</div><section><div class="heading"><h2>Audience batches</h2>${badge(batches.length+' batches')}</div>
   ${batches.length?`<div class="scroll"><table><thead><tr><th>Batch</th><th>Created</th><th>Recipients</th><th>Accepted</th><th>Delivered</th><th>Campaign</th><th>Created by</th></tr></thead>
   <tbody>${batches.map(b=>`<tr><td><b dir="auto">${escape(b.title||'Batch '+b.num)}</b><small>Wave ${b.num}</small></td><td>${created(b.created)}</td><td>${b.audience}</td><td>${b.accepted}</td><td>${b.delivered}</td><td><a href="/?tab=campaigns&amp;settings=${b.campaign}">${escape(b.label)}</a></td><td>${escape(b.author||'—')}</td></tr>`).join('')}</tbody></table></div>`:empty('Create a campaign to queue your first batch.')}</section>`;
 }else if(tab==='templates'){
   const d=query.get('edit')?draftById(Number(query.get('edit'))):null,edit=d?.status==='DRAFT'?d:null;
   const buttonRow=(b={})=>`<div class="button-row"><div class="pair"><label>Action<select name="button_type"><option value="QUICK_REPLY">Quick reply</option><option value="URL"${b.type==='URL'?' selected':''}>Website</option></select></label>${fieldInput('button_label','Label',b.text,'text','required maxlength="25" placeholder="See menu"')}</div><label class="url">Website address<input type="url" name="button_url" value="${escape(b.url)}" placeholder="https://"></label><button class="remove" type="button">Remove</button></div>`;
   const form=post('save-draft',hidden('draft_id',edit?.id||'')+`
   <div class="pair">${fieldInput('template','Template name',edit?.name,'text','required placeholder="weekend_offer" pattern="[a-z0-9_]+"')+fieldInput('lang','Language code',edit?.lang||'ar','text','required')}</div>
   <label>Message<textarea id="compose-body" dir="auto" name="body" maxlength="1024" required placeholder="Write a message for your customers…">${escape(edit?.body)}</textarea></label>
   <label>Header image · PNG or JPEG up to 5 MB<input type="file" id="compose-file" accept="image/png,image/jpeg"></label><input id="compose-image" type="hidden" name="image">
   ${edit?.image?'<label><input id="remove-image" type="checkbox" name="remove_image"> Remove saved image</label>':''}
   <fieldset><legend>Buttons</legend><small>Up to 10 actions, including two website links. Keep actions of the same type together.</small>
   <template id="button-template">${buttonRow()}</template><div id="buttons">${buttonsFor(edit).map(buttonRow).join('')}</div><button type="button" id="add-button">+ Add button</button></fieldset>`,'Submit to Meta');
   const rows=drafts.map(t=>{
     const key=hidden('draft_id',t.id);
     const tone=t.status==='APPROVED'?'ok':['REJECTED','DISABLED'].includes(t.status)?'bad':'';
     return `<tr data-name="${escape(t.name)}"><td class="namecell">${escape(t.name)}<small>${escape(t.lang)}</small></td><td>${created(t.created)}</td><td><span class="pill ${tone}" data-status="${escape(t.status)}" data-id="${t.id}">${escape(statusName(t.status))}</span></td><td><div class="actions">${t.status==='DRAFT'?link('/?tab=templates&amp;edit='+t.id,'Edit')+post('submit-draft',key,'Submit to Meta'):post('refresh-draft',key,'Refresh status','quiet')}</div></td></tr>`;
   }).join('');
   content=heading('Templates',edit?link('/?tab=templates','New template'):'')+`<div class="composer"><section><h2>${edit?'Edit template':'Create template'}</h2><p>Submit directly to Meta for marketing template review.</p>${form}</section>
   <section class="preview"><h2>WhatsApp preview</h2><div class="bubble out"><img id="preview-image" hidden data-saved="${edit?.image?'/draft-image?profile='+id+'&amp;id='+edit.id:''}" alt="Message header"><div id="preview-text" dir="auto"></div><div id="preview-buttons"></div></div></section></div>
   <section><div class="heading"><h2>Templates · newest first</h2>${search('templates')}</div><p role="status" id="no-match" hidden>No matching templates.</p>${rows?'<div class="scroll"><table><thead><tr><th>Template</th><th>Created</th><th>Meta status</th><th>Actions</th></tr></thead><tbody>'+rows+'</tbody></table></div>':empty('Create your first template above.')}</section>`;
 }else if(tab==='settings'){
   const fields=[['version','Graph API version',profile.version,'text','required placeholder="vXX.0"'],['sender','Phone number ID',profile.sender,'text','required'],['waba','WhatsApp Business Account ID',profile.waba],['app_id','Meta app ID',profile.app_id],['limit','24-hour campaign attempt limit',profile.attempt_limit??250,'number','required min="1" max="100000"'],['inbox_url','External inbox URL',profile.inbox_url,'url']].map(args=>fieldInput(...args)).join('');
   content=heading('Settings')+`   ${can('import')?`<section><div class="heading"><h2>Import contacts</h2>${link('/contacts.csv?profile='+id,'Export contacts')+badge(stopped+' opted out')}</div>${post('import','<label>CSV or Excel · Sheet1 · phone in A, optional name in B<input id="csv" type="file" accept=".csv,.xlsx,text/csv"></label><label>Iraqi mobile numbers · one per line, optional comma and name<textarea id="phones" name="phones" required placeholder="07XXXXXXXXX"></textarea></label>'+'<input type="hidden" id="list-file" name="filename"><label>Notes (optional)<textarea name="notes" maxlength="500"></textarea></label>','Import contacts')}<h3>Customer lists</h3>${db.prepare('SELECT l.*,count(m.phone) n FROM customer_lists l JOIN members m ON l.name=m.name GROUP BY l.name ORDER BY created DESC').all().map(l=>'<article><b>'+escape(l.name)+'</b> · '+l.n+'<small>'+escape(l.notes)+'</small></article>').join('')}</section>`:''}<div class="grid"><div>
   ${can('social')?`<section><h2>Client profile</h2><p>Only administrators can edit these header links.</p>${post('social',services.clientFields(session,profile),'Save profile')}</section>`:''}
   ${services.addClient(session)}
   ${can('test')?'<section><h2>Test a template</h2>'+post('test',fieldInput('phone','Test number','','tel','required')+approved,'Send test')+'</section>':''}
   ${services.serverSettings(session)}${services.updatePanel(session)}
   <section><h2>Account</h2><p>${escape(session.user.name)} · ${escape(session.user.role)}</p>${services.canView(session,'profile')?link('/profile','Profile and password'):''}</section></div>
   ${can('configure')?`<div><section><div class="heading"><h2>WhatsApp connection</h2>${badge(config?'Configured':'Set up')}</div>${post('configure',fields+fieldInput('token','Access token','','password','required autocomplete="off"'),'Save connection')}</section>
   <section><h2>Delivery and replies</h2><p>${services.webhookInfo()}</p></section></div>`:''}</div>`;
 }else{
   const cid=Number(query.get('campaign')),camp=cid?db.prepare('SELECT * FROM campaigns WHERE id=?').get(cid):null;
   const mode=['read','unread','unanswered'].includes(query.get('state'))?query.get('state'):'all';
   const base=camp?'&amp;campaign='+cid:'';
   const filter=base+'&amp;state='+mode;
   const threads=cid&&!camp?[]:db.prepare(`SELECT m.phone,m.sender,min(seq) thread,coalesce((SELECT display FROM contact_names WHERE phone=m.phone),max(contact)) name,max(stamp) recent,sum(outgoing=0 AND seen=0) unread,max(demo) demo,
    max(CASE WHEN outgoing=0 THEN stamp END) incoming,
    max(CASE WHEN outgoing=1 AND direct=1 THEN stamp END) answered
    FROM messages m WHERE (?=0 OR EXISTS(SELECT 1 FROM messages x WHERE x.campaign=? AND x.phone=m.phone AND x.sender=m.sender))
    GROUP BY m.phone,m.sender ORDER BY recent DESC,thread DESC`).all(cid,cid);
   const unanswered=c=>c.incoming!=null&&(c.answered==null||c.incoming>c.answered);
   const groups={all:threads,read:threads.filter(c=>!c.unread),unread:threads.filter(c=>c.unread),unanswered:threads.filter(unanswered)};
   const chats=groups[mode];
   const segments='<div class="segments" aria-label="Chat filters">'+Object.entries(groups).map(([k,v])=>`<a href="/?tab=conversations${base}&amp;state=${k}" ${k===mode?'aria-current="page"':''}>${k[0].toUpperCase()+k.slice(1)} · ${v.length}</a>`).join('')+'</div>';
   const current=chats.find(c=>c.thread===Number(query.get('thread')))||chats[0];
   const shown=c=>services.maskPhones(session)?'•••• '+c.phone.slice(-4):'+'+c.phone;
   const name=c=>escape(c.name||shown(c));
   const list=chats.map(c=>`<a class="thread" href="/?tab=conversations${filter}&amp;thread=${c.thread}" ${c===current?'aria-current="page"':''}><b>${name(c)}</b>${c.unread?badge(c.unread+' new'):''}<small>${c.demo?'Demo':c.name?escape(shown(c)):'WhatsApp'}</small>${unanswered(c)?'<em>Unanswered</em>':''}</a>`).join('');
   let chat='';
   if(current){
     const messages=db.prepare(`SELECT m.*,r.stage,r.failed,c.label,c.composition,a.kind FROM messages m LEFT JOIN attachments a ON a.mid=m.mid LEFT JOIN receipts r ON r.mid=m.mid LEFT JOIN campaigns c ON c.id=m.campaign WHERE m.phone=? AND m.sender=? ORDER BY m.stamp,m.seq`).all(current.phone,current.sender);
     const bubbles=messages.map(m=>{
       const state=m.outgoing?(m.failed?'Failed':(['Accepted','Sent','Received','Read'][m.stage||0])):'';
       const url='/chat-media?profile='+id+'&amp;seq='+m.seq;
       const media=['image','sticker'].includes(m.kind)?'<a href="'+url+'" target="_blank" rel="noopener"><img loading="lazy" src="'+url+'" alt="View image"></a>':
        ['audio','video'].includes(m.kind)?'<'+m.kind+' controls preload="none" src="'+url+'"></'+m.kind+'>':
        m.kind?'<a href="'+url+'" download>Download attachment</a>':
        m.composition&&m.outgoing&&!m.direct&&m.body.startsWith('[Image]')?'<img loading="lazy" src="/sent-image?profile='+id+'&amp;seq='+m.seq+'" alt="Template image">':'';
       return `<div data-seq="${m.seq}" class="bubble ${m.outgoing?'out':''}">${m.label&&!m.direct&&m.outgoing?'<small>'+escape(m.label)+'</small>':''}${media}<div dir="auto">${escape(m.body)}</div><small>${new Date(m.stamp).toISOString().slice(0,16).replace('T',' ')} UTC ${state}</small></div>`;
     }).join('');
     const key=hidden('thread',current.thread)+hidden('campaign',cid||0)+hidden('state',mode);
     const incoming=messages.filter(m=>!m.outgoing).at(-1);
     chat=`<div class="pane" data-thread="${current.thread}"><div class="heading"><h2>${name(current)}</h2>${current.unread?post('seen',key,'Mark as read','quiet'):''}</div>
     <div class="log">${bubbles}</div>
     ${current.demo?'<p class="hint">Demo chat · replies stay on this device or team server.</p>':''}
     ${incoming&&can('reply')?(current.demo||Date.now()-incoming.stamp<86400000?post('reply',key+'<input aria-label="Reply" name="reply" required maxlength="4096" placeholder="Write a reply…">',current.demo?'Reply in demo':'Send reply','reply'):'<small>The reply window has closed.</small>'):''}</div>`;
   }
   content=heading('WhatsApp chats',(cid?link('/?tab=conversations','All chats'):'')+link('/?tab=conversations'+filter+(current?'&amp;thread='+current.thread:''),'Refresh')+(profile.inbox_url?'<a class="btn" target="_blank" rel="noopener noreferrer" href="'+escape(profile.inbox_url)+'">External inbox ↗</a>':''))+
   (camp?`<p class="notice">${escape(camp.label)} · ${chats.length} chats · Showing the full recorded thread for each recipient.</p>`:'')+
   `<div id="live-inbox" data-profile="${escape(id)}">`+segments+(list?`<section class="inbox"><div class="threads"><input id="find-chat" aria-label="Find a chat" placeholder="Find a chat…" type="search">${list}</div>${chat}</section>`:empty(mode!=='all'?'No '+mode+' chats.':cid?'No recorded chats for this campaign.':'No messages recorded yet.'))+'</div><small id="sync-note" role="status"></small>'+
   (can('suppress')?'<section><details><summary>Manage opt-outs</summary>'+post('suppress','<label>One phone number per line<textarea name="phones" required></textarea></label>','Block future sends')+'</details></section>':'');
 }
 return (running?`<p class="notice" role="status">Request in progress… <a href="/?tab=${tab}">Refresh</a></p>`:'')+(running?post('stop','','Stop after current message'):'')+content;
}

async function action(route, form, actor, token, listAccess=false) {
  const notify=msg=>services.notify(token,msg,profile.id);
  if(route==='/seen'||route==='/reply'){
    if(route==='/reply'&&running)throw Error('Wait for the current operation to finish.');
    if(route==='/reply')running=true;
    try{await chatAction(route,form,actor,token);notify('');}finally{if(route==='/reply')running=false;}
    return;
  }
  if(route==='/add-demo'){if(running)throw Error('Wait for the batch to finish.');transaction(seedDemo);notify('Demo restored. No real messages will be sent.');return;}
  if(route==='/delete-campaign'){
    if(running||field(form,'confirm')!=='delete')throw Error('Pause sending and confirm the deletion.');
    const label=deleteCampaign(Number(field(form,'id')));notify('Campaign deleted.');return {label};
  }
  if(route==='/social'){
    const name=field(form,'name');
    if(!name||name.length>80)throw Error('Enter a client name up to 80 characters.');
    const [contact,phone,...urls]=services.clientDetails(form,true);
    if(registry.prepare('SELECT 1 FROM profiles WHERE name=? AND id<>?').get(name,id))throw Error('That name is already in use.');
    registry.prepare('UPDATE profiles SET name=?,contact_name=?,contact_phone=?,instagram=?,facebook=? WHERE id=?').run(name,contact,phone,...urls,id);
    profile=profileById.get(id);notify('Client profile updated.');return;
  }
  if (route === '/stop') { stop = true; return; }
  if (route === '/import' || route === '/suppress') {
    const importing = route === '/import';
    const notes=field(form,'notes'),base=(field(form,'filename')||field(form,'source')||'Pasted contacts').slice(0,110);
    let source=base,n=1;
    if(notes.length>500)throw Error('Use up to 500 characters.');
    if (importing && running) throw Error('Pause the batch before importing.');
    const insert = db.prepare(importing ? 'INSERT OR IGNORE INTO contacts VALUES (?,?)' : 'INSERT OR IGNORE INTO suppressed VALUES (?)');
    const lines = field(form, 'phones').split(/\r?\n/);
    if (/^\uFEFF?"?phone"?$/i.test(lines[0]?.trim())) lines.shift();
    let added = 0, invalid = 0, memberCount=0;
    transaction(() => {
      if(importing){
       while(db.prepare('SELECT 1 FROM customer_lists WHERE name=?').get(source))source=base+' ('+(++n)+')';
       db.prepare('INSERT INTO customer_lists VALUES(?,?,?)').run(source,notes,Date.now());
      }
      const member=db.prepare('INSERT OR IGNORE INTO members VALUES(?,?)');
      const saveName=db.prepare('INSERT INTO contact_names VALUES(?,?) ON CONFLICT(phone) DO UPDATE SET display=excluded.display');
      let nameFirst=false,first=true;
      for (const line of lines) {
        if (!line.trim()) continue;
        // A quote-aware pair, including Excel CSV and pasted tabs.
        const pair=line.trim().match(/^(?:"((?:[^"]|"")*)"|([^,;\t"]*))(?:[,;\t](?:"((?:[^"]|"")*)"|([^,;\t"]*)))?(?:[,;\t].*)?$/);
        if(!pair){invalid++;continue;}
        let a=(pair[1]??pair[2]).replaceAll('""','"').trim(),b=(pair[3]??pair[4]??'').replaceAll('""','"').trim();
        if(first&&importing){
          first=false;
          const header=/^(?:phone(?: number)?|mobile|number|رقم الهاتف|الهاتف|الرقم|رقم)$/i;
          if(header.test(a)||header.test(b)){nameFirst=header.test(b);continue;}
        }
        if(importing&&(nameFirst||(!normalize(a)&&normalize(b)&&!/\d/.test(a))))[a,b]=[b,a];
        const phone=normalize(a);
        if(importing&&phone&&b)saveName.run(phone,b.slice(0,150));
        if (!phone) { invalid++; continue; }
        added += Number(importing ? insert.run(phone, source).changes : insert.run(phone).changes);
        if(importing)memberCount+=Number(member.run(phone,source).changes);
        if (!importing) db.prepare("UPDATE jobs SET status='suppressed' WHERE phone=? AND status='pending'").run(phone);
      }
      if(importing&&!memberCount)throw Error('No valid numbers found.');
    });
    notify((importing?memberCount+' in list. ':'')+added + ' added. ' + invalid + ' invalid rows skipped. Existing records were retained.');
    return;
  }
  if (running) throw Error('Wait for the active batch or pause it.');
  if (route === '/save-draft') {
    const draft=saveDraft(form);
    services.audit(actor,field(form,'draft_id')?'template-edited':'template-created',id,draft.name);
    running=true;
    try{
      await submitDraft(draft);
      notify('Submitted to Meta · '+statusName(draftById(draft.id).status));
      return {label:draft.name};
    }catch(err){
      throw Error('Submission unconfirmed. Your template is saved. '+err.message+' Check WhatsApp Manager before retrying.');
    }finally{running=false;}
  }
  if (route === '/configure') {
    const version = field(form, 'version'), sender = field(form, 'sender'), token = field(form, 'token'), limit = Number(field(form, 'limit'));
    if (!/^v\d{1,3}\.\d{1,2}$/.test(version) || !/^\d{5,30}$/.test(sender) || !/^[A-Za-z0-9._-]{10,2048}$/.test(token) || !Number.isInteger(limit) || limit < 1 || limit > 100000) throw Error('Check all Meta connection fields.');
    if (registry.prepare('SELECT 1 FROM profiles WHERE sender=? AND id<>?').get(sender, profile.id)) {
      throw Error('This Phone Number ID belongs to another client profile.');
    }
    const waba = field(form,'waba'), appId = field(form,'app_id'), inboxUrl = field(form,'inbox_url');
    if ([waba,appId].some(id => id && !/^\d{5,30}$/.test(id))) throw Error('Check the WhatsApp Business Account ID and Meta App ID.');
    const inbox = URL.parse(inboxUrl);
    if (inboxUrl && (!inbox || inbox.protocol !== 'https:' || inbox.username || inbox.password)) throw Error('Enter an HTTPS inbox address.');
    registry.exec('BEGIN IMMEDIATE');
    try {
      registry.prepare('UPDATE profiles SET version=?,sender=?,attempt_limit=?,waba=?,app_id=?,inbox_url=? WHERE id=?').run(version,sender,limit,waba,appId,inboxUrl,profile.id);
      services.saveSender(profile.id,token);
      registry.exec('COMMIT');
    } catch (error) { registry.exec('ROLLBACK'); throw error; }
    profile = profileById.get(profile.id);
    config = { version, sender, token, limit };
    notify('Connection saved for this client.');
    return;
  }
  if (!config) throw Error('Configure your Meta connection first.');
  if (route === '/submit-draft' || route === '/refresh-draft') {
    const draft = draftById(Number(field(form,'draft_id')));
    if (!draft) throw Error('Select a template.');
    running = true;
    try {
      if (route === '/submit-draft') {
        if (draft.status !== 'DRAFT') throw Error('Only drafts can be submitted.');
        await submitDraft(draft);
        notify('Meta · ' + statusName(draftById(draft.id).status));
      } else {
        notify('Meta · ' + statusName(await refreshDraft(draft)));
      }
    } finally { running = false; }
    return;
  }
  if(route==='/queue-wave'){
    const result=queueWave(form,actor,listAccess);
    notify('Wave '+result.num+' queued for '+result.queued+' contacts. Confirm a batch in Wave history to send.');
    return result;
  }
  if (route === '/test') {
    const phone = normalize(field(form,'phone')), composition = Number(field(form,'composition'));
    if (!phone || db.prepare('SELECT 1 FROM suppressed WHERE phone=?').get(phone)) throw Error('Enter a valid test number outside the opt-out list.');
    running = true;
    try {
      const template = composition ? await composedTemplate(composition) : templateFields(form);
      services.quota(actor,profile.id,token,null,true);
      const result = await send(phone,template);
      if(result[0]==='accepted')outgoing(result[1],phone,null,templateText({composition,template:template.name}),Date.now());
      notify('Test: ' + result.join(' · '));
    }
    finally { running = false; }
  } else if (route === '/create') {
    const label = field(form,'label'), composition = Number(field(form,'composition'));
    const draft = composition ? draftById(composition) : null;
    if (composition && (draft?.status !== 'APPROVED' || draft.waba !== profile.waba)) throw Error('Choose an approved template for this client.');
    const template = draft ? { name:draft.name,language:{ code:draft.lang } } : templateFields(form);
    const limit = Number(field(form,'audience'));
    if (!Number.isSafeInteger(limit) || limit < 0) throw Error('Enter a valid recipient count.');
    if (!label || label.length > 100) throw Error('Enter a campaign name.');
    const recipientCount = transaction(() => {
      const id = db.prepare('INSERT INTO campaigns(label,template,lang,sender,composition,created) VALUES (?,?,?,?,?,?)').run(label,template.name,template.language.code,config.sender,composition || null,Date.now()).lastInsertRowid;
      const {source,filter}=selection(form);
      db.prepare("INSERT INTO waves VALUES(?,1,?,?,?,'Oldest first')").run(id,source,Date.now(),randomUUID());
      rememberBatch(form,id,1,actor);
      const queued = db.prepare("INSERT INTO jobs(campaign,phone) SELECT ?,phone FROM contacts c WHERE "+listFilter+" AND phone NOT IN (SELECT phone FROM suppressed) AND (?=0 OR NOT "+priorAudience+") ORDER BY rowid LIMIT ?").run(id,filter,filter,+form.has("exclude_prior"),id,config.sender,limit || -1).changes;
      if(queued>services.limit('campaign'))throw Error('Reduce the audience to the campaign limit.');
      if(!listAccess&&queued!==limit)throw Error('Cannot queue that many recipients. Try a smaller count or contact an administrator.');
      if (!queued) throw Error('Import eligible contacts first.');
      return queued;
    });
    notify(recipientCount + ' contacts queued.');
    return { recipientCount };
  } else if (route === '/batch') {
    const campaign = db.prepare('SELECT * FROM campaigns WHERE id=?').get(Number(field(form, 'id')));
    const size = Number(field(form, 'size'));
    if (!campaign || campaign.demo || campaign.sender !== config.sender || !Number.isInteger(size) || size < 1 || size > 1000 || field(form, 'confirm') !== 'SEND') throw Error('Check sender, batch size, and confirmation.');
    const history=campaignWaves(campaign.id);
    const wave=history.find(w=>w.num===Number(field(form,'wave')||1));
    const legacy=!form.has('wave')&&!form.has('wave_token')&&history.length===1;
    if(!wave||!wave.pending||(!legacy&&field(form,'wave_token')!==wave.token))throw Error('Choose an available wave in Campaign settings.');
    const request={ref:history[0].token,total:history.reduce((a,w)=>a+w.audience,0),label:campaign.label+' · Wave '+history[0].num};
    services.quota(actor,id,token,request);
    void batch(campaign, wave, size, actor, notify,token,request);
  } else throw Error('Unknown action.');
}
return {
  busy:()=>running,page, action, draftById, stats, ingest, attachment,templateEvent,checkReviews,
  audiencePreview(form){
    if(!config)return {error:'Configure this sender first.'};
    const {filter}=selection(form);
    const {fresh,reserved,blocked}=audienceGroups(0,filter)[0];
    return {eligible:fresh,prior:reserved,blocked};
  },
  inboxSync(query,session){
    const v=db.prepare('SELECT total_changes() changes, (SELECT data_version FROM pragma_data_version) external').get();
    const revision=[v.changes,v.external,Math.floor(Date.now()/60000),services.maskPhones(session),services.allowed(session,'reply')].join('-');
    if(query.get('revision')===revision)return {revision};
    return {revision,html:page(query,session)};
  },
  contactsCSV(){
   const cell=v=>'"'+String(v??'').replace(/^(?=\s*[=+@\-\t\r])/,"'").replaceAll('"','""')+'"';
   return ['phone,name,source,opted_out',...db.prepare('SELECT phone,(SELECT display FROM contact_names WHERE phone=contacts.phone) display,source,phone IN (SELECT phone FROM suppressed) blocked FROM contacts ORDER BY phone').all().map(r=>[r.phone,r.display,r.source,r.blocked?'yes':'no'].map(cell).join(','))].join('\r\n');
  },
  sentImage(seq){return db.prepare(`SELECT d.image,d.mime FROM messages m JOIN campaigns c ON m.campaign=c.id
    JOIN compositions d ON c.composition=d.id WHERE m.seq=? AND m.outgoing=1 AND m.direct=0`).get(seq);},
  report(id) {
    return db.prepare(`SELECT j.phone,j.status,j.attempted,j.detail,j.wave,coalesce(r.stage,0)>=1 sent,coalesce(r.stage,0)>=2 received,
      coalesce(r.stage,0)>=3 opened,EXISTS(SELECT 1 FROM messages m WHERE m.campaign=j.campaign AND m.phone=j.phone AND m.outgoing=0) answered
      FROM jobs j LEFT JOIN receipts r ON j.status='accepted' AND r.mid=j.detail WHERE j.campaign=? ORDER BY j.phone`).all(id);
  },
  
};
}
return { workspace, activeTab, tabs, busy:()=>[...workspaces.values()].some(w=>w.busy()) };
}
function dashboardScript() {
  startPresence();
  const $=selector=>document.querySelector(selector);
  const preset=$('#employee-preset');
  preset?.addEventListener('change',()=>{
    const choice=preset.value,form=preset.form;
    if(!choice)return;
    const rights=['tab_clients','tab_profile','tab_conversations','monitor','send'];
    if(choice!=='inbox')rights.push('tab_campaigns','tab_templates','templates','contacts');
    if(form.elements.role)form.elements.role.value='employee';
    for(const input of form.querySelectorAll('[name=cap]'))input.checked=rights.includes(input.value);
    for(const input of form.querySelectorAll('[name=client_id]'))input.checked=input.value===preset.selectedOptions[0].dataset.client;
  });
  preset?.form.addEventListener('change',e=>{
    if(['cap','client_id','role'].includes(e.target.name))preset.value='';
  });
  const inbox=$('#live-inbox');
  document.addEventListener('input',e=>{
    if(e.target.id!=='find-chat')return;
    const term=e.target.value.trim().toLowerCase();
    document.querySelectorAll('.thread').forEach(t=>{t.hidden=!t.textContent.toLowerCase().includes(term);});
  });
  if(inbox){
    let revision='',busy=false;
    async function syncInbox(){
      if(document.hidden||busy)return;
      busy=true;
      try{
        const q=new URLSearchParams(location.search);
        const thread=inbox.querySelector('.pane')?.dataset.thread;
        if(thread)q.set('thread',thread);
        q.set('revision',revision);
        q.set('csrf',$('meta[name="bs-csrf"]').content);
        q.set('profile_id',inbox.dataset.profile);
        const res=await fetch('/inbox-sync',{method:'POST',body:q,signal:AbortSignal.timeout(15000)});
        if(!res.ok||res.redirected)throw Error();
        const data=await res.json();
        $('#sync-note').textContent='';
        if(!data.html)return;
        const fragment=document.createElement('template');
        fragment.innerHTML=data.html;
        const next=fragment.content.querySelector('#live-inbox');
        if(next?.dataset.profile!==inbox.dataset.profile)throw Error();
        const old=inbox.querySelector('.pane'),fresh=next.querySelector('.pane');
        if(old&&old.dataset.thread!==fresh?.dataset.thread){
          $('#sync-note').textContent='Chat list changed. Refresh when ready to leave this conversation.';
          return;
        }
        if(!old){
          inbox.replaceChildren(...next.childNodes);
          if($('.log'))$('.log').scrollTop=$('.log').scrollHeight;
        }
        else{
          const log=old.querySelector('.log'),bottom=log.scrollHeight-log.scrollTop-log.clientHeight<60;
          const scroll=log.scrollTop,side=$('.threads'),top=side.scrollTop;
          const existing=new Map(Array.from(log.children,b=>[b.dataset.seq,b]));
          for(const [index,b] of Array.from(fresh.querySelector('.log').children).entries()){
            const prev=existing.get(b.dataset.seq);
            if(!prev)log.insertBefore(b,log.children[index]||null);
            else if(!prev.isEqualNode(b))prev.replaceWith(b);
          }
          log.scrollTop=bottom?log.scrollHeight:scroll;
          old.querySelector('.heading').replaceWith(fresh.querySelector('.heading'));
          if(!old.querySelector('.reply')&&fresh.querySelector('.reply'))old.append(fresh.querySelector('.reply'));
          inbox.querySelector('.segments').replaceWith(next.querySelector('.segments'));
          side.querySelectorAll('.thread').forEach(a=>a.remove());
          side.append(...next.querySelectorAll('.thread'));
          $('#find-chat').dispatchEvent(new Event('input'));
          side.scrollTop=top;
        }
        revision=data.revision;
      }catch{$('#sync-note').textContent='Live updates paused. Retrying…';}
      finally{busy=false;}
    }
    setInterval(syncInbox,5000);
    document.addEventListener('visibilitychange',syncInbox);
    window.addEventListener('focus',syncInbox);
  }
  document.querySelectorAll('[data-href]').forEach(row=>row.addEventListener('click',e=>{
    if(!e.target.closest('form,a,details,button,input,summary')&&!window.getSelection().toString())location.assign(row.dataset.href);
  }));
  document.querySelectorAll('[name=composition]').forEach(select=>{
    const check=()=>select.form.querySelector('.manual').hidden=!!select.value;
    select.addEventListener('change',check);check();
  });
  if($('.log'))$('.log').scrollTop=$('.log').scrollHeight;

  $('.search')?.addEventListener('input',event=>{
    const term=event.target.value.trim().toLowerCase();
    const rows=[...document.querySelectorAll('tr[data-name]')];
    for(const row of rows)row.hidden=!row.dataset.name.toLowerCase().includes(term);
    $('#no-match').hidden=!rows.length||rows.some(row=>!row.hidden);
  });
  const summary=$('#batch-preview');
  if(summary){
    const form=summary.closest('form'),f=form.elements;
    let counts,request;
    function display(){
      if(!counts)return;
      const skip=f.exclude_prior.checked?counts.prior:0;
      const available=counts.eligible-skip;
      const n=Math.min(available,Math.max(0,Number(f.audience.value)||available));
      summary.textContent=n+' selected · '+available+' available · '+skip+' excluded from other campaigns · '+counts.blocked+' opted out';
    }
    async function update(){
      counts=null;
      request?.abort();
      const active=request=new AbortController();
      summary.textContent='Counting recipients…';
      const fields=new URLSearchParams();
      for(const [k,v] of new FormData(form))if(['source','profile_id','csrf'].includes(k))fields.append(k,v);
      try{
        const res=await fetch('/audience-preview',{method:'POST',body:fields,signal:active.signal});
        const data=await res.json();
        if(active!==request)return;
        if(data.error){summary.textContent=data.error;return;}
        counts=data;display();
      }catch{if(active===request)summary.textContent='Preview unavailable. Review the queue before sending.';}
    }
    form.addEventListener('change',e=>e.target.name==='source'?update():display());
    f.audience.addEventListener('input',display);
    update();
  }
  const wave=$('.wave-form');
  if(wave){
    const f=wave.elements;
    function preview(){
      const group=$('#preview-counts').selectedOptions[0].dataset;
      const blocked=Number(group.blocked),pending=Number(group.movable),fresh=Number(group.fresh);
      const available=fresh-(f.exclude_prior.checked?Number(group.reserved)+(f.move_pending?.checked?Number(group.overlap):0):0)+(f.move_pending?.checked?pending:0);
      const size=Math.min(available,Math.max(0,Number(f.audience.value)||available));
      f.expected.value=size;
      $('#wave-size').textContent=size.toLocaleString('en-US');
      $('#wave-used').textContent=Number(group.total)-blocked-pending-fresh;
      $('#wave-blocked').textContent=blocked;
      $('#wave-pending').textContent=pending;
      $('#wave-available').textContent=available;
      $('#wave-empty').hidden=available>0;
      wave.querySelector('button').disabled=!size||!f.audience.validity.valid;
    }
    wave.addEventListener('input',preview);
    wave.addEventListener('change',preview);
    wave.addEventListener('submit',()=>wave.querySelector('button').disabled=true);
    preview();
  }
  async function readPhones(file){
    if(!/\.xlsx$/i.test(file.name))return file.text();
    const data=new Uint8Array(await file.arrayBuffer()),v=new DataView(data.buffer);
    const u16=i=>v.getUint16(i,true),u32=i=>v.getUint32(i,true);
    let end=data.length-22;
    while(end>=0&&u32(end)!==0x06054b50)end--;
    if(end<0||u16(end+10)>512)throw Error();
    let at=u32(end+16),budget=12000000;
    const docs=new Map(),decode=b=>new TextDecoder().decode(b);
    for(let n=0;n<u16(end+10);n++){
      if(u32(at)!==0x02014b50)throw Error();
      const name=decode(data.slice(at+46,at+46+u16(at+28)));
      if(['xl/worksheets/sheet1.xml','xl/sharedStrings.xml'].includes(name)){
        const local=u32(at+42),start=local+30+u16(local+26)+u16(local+28);
        let stream=new Blob([data.slice(start,start+u32(at+20))]).stream();
        if(u16(at+10)===8)stream=stream.pipeThrough(new DecompressionStream('deflate-raw'));
        else if(u16(at+10)!==0)throw Error();
        const parts=[],reader=stream.getReader();
        for(;;){
          const {done,value}=await reader.read();if(done)break;
          if((budget-=value.length)<0){await reader.cancel();throw Error()}
          parts.push(value);
        }
        const xml=await new Blob(parts).text();
        if(/<!DOCTYPE/i.test(xml))throw Error();
        const doc=new DOMParser().parseFromString(xml,'application/xml');
        if(doc.querySelector('parsererror'))throw Error();
        docs.set(name,doc);
      }
      at+=46+u16(at+28)+u16(at+30)+u16(at+32);
    }
    const shared=Array.from(docs.get('xl/sharedStrings.xml')?.querySelectorAll('si')||[],s=>s.textContent);
    const values=new Map();
    for(const c of docs.get('xl/worksheets/sheet1.xml').querySelectorAll('c')){
      const ref=/^([AB])(\d+)$/.exec(c.getAttribute('r'));if(!ref)continue;
      if(c.querySelector('f'))throw Error();
      const raw=c.querySelector('v')?.textContent||'';
      let phone=c.getAttribute('t')==='s'?shared[Number(raw)]:(c.querySelector('is')?.textContent||raw);
      if(/^7\d{9}$/.test(phone))phone='0'+phone;
      const row=values.get(ref[2])||['',''];
      row[ref[1]==='A'?0:1]=String(phone??'').replace(/[\r\n\t]/g,' ').replaceAll('"','""');
      values.set(ref[2],row);
    }
    return Array.from(values.values(),([a,b])=>'"'+a+'","'+b+'"').join('\n');
  }
  const csv=$('#csv');
  csv?.addEventListener('change',async()=>{
    const file=csv.files[0],button=csv.form.querySelector('button');
    $('#phones').value='';$('#list-file').value='';
    if(!file)return;
    csv.disabled=button.disabled=true;
    try{
      if(file.size>2000000)throw Error();
      const phones=await readPhones(file);
      if(!phones.trim())throw Error();
      $('#phones').value=phones;$('#list-file').value=file.name;
    }catch{alert('Use a CSV or standard XLSX up to 2 MB with plain phone numbers in column A of Sheet1.')}
    finally{csv.disabled=button.disabled=false}
  });
  const body=$('#compose-body');
  if(!body)return;
  let polling=false;
  const syncReviews=async()=>{
    if(polling||document.hidden||!document.querySelector('[data-status]'))return;
    polling=true;
    try{
      const fields=new URLSearchParams({csrf:body.form.elements.csrf.value,profile_id:body.form.elements.profile_id.value});
      const r=await fetch('/review-status',{method:'POST',body:fields,signal:AbortSignal.timeout(25000)});
      if(!r.ok||r.redirected)return;
      for(const t of await r.json()){
        const pill=document.querySelector('[data-id="'+t.id+'"][data-status]');
        if(!pill||pill.dataset.status===t.status)continue;
        pill.dataset.status=t.status;pill.textContent=t.label;
        pill.className='pill '+(t.status==='APPROVED'?'ok':['REJECTED','DISABLED'].includes(t.status)?'bad':'');
      }
    }catch{}finally{polling=false;}
  };
  setInterval(syncReviews,30000);
  syncReviews();window.addEventListener('focus',syncReviews);
  document.addEventListener('visibilitychange',syncReviews);
  body.form.addEventListener('submit',()=>{
    const submit=body.form.querySelector('button:not([type])');
    submit.disabled=true;submit.textContent='Submitting…';
  });
  const fileInput=$('#compose-file'),hidden=$('#compose-image'),image=$('#preview-image'),remove=$('#remove-image');
  let blobUrl,sequence=0;
  const list=$('#buttons'),add=$('#add-button');
  add.addEventListener('click',()=>{
    list.append($('#button-template').content.cloneNode(true));
    const last=list.lastElementChild,prior=last.previousElementSibling;
    if(prior&&prior.querySelector('select').value==='URL'&&list.querySelectorAll('select').length===2)last.querySelector('select').value='URL';
    last.querySelector('input').focus();refresh();
  });
  list.addEventListener('click',e=>{if(e.target.matches('.remove')){e.target.closest('.button-row').remove();refresh();}});
  list.addEventListener('input',refresh);list.addEventListener('change',refresh);
  body.addEventListener('input',refresh);remove?.addEventListener('change',refresh);
  function refresh(){
    $('#preview-text').textContent=body.value||'Your message will appear here.';
    const preview=$('#preview-buttons');preview.replaceChildren();
    const rows=[...list.children];
    add.disabled=rows.length>=10;
    const types=rows.map(row=>row.querySelector('select').value);
    const labels=rows.map(row=>row.querySelector('[name=button_label]').value.trim().toLowerCase());
    rows.forEach((row,i)=>{
      const website=types[i]==='URL',input=row.querySelector('[name=button_url]'),label=row.querySelector('[name=button_label]');
      row.querySelector('.url').hidden=!website;input.required=website;
      if(!website)input.value='';
      input.setCustomValidity(website&&input.value&&!/^https:\/\//i.test(input.value)?'Use an HTTPS address.':'');
      label.setCustomValidity(labels.indexOf(labels[i])<i?'Choose a different label.':'');
      row.querySelector('select').setCustomValidity(website&&types.filter(v=>v==='URL').length>2?'Use at most two website links.':i>0&&types[i-1]!==types[i]&&types.indexOf(types[i])<i?'Group actions of the same type together.':'');
      const line=document.createElement('div');line.textContent=(website?'↗  ':'↩  ')+(label.value||'Button label');preview.append(line);
    });
    const url=blobUrl||(!remove?.checked?image.dataset.saved:'');
    image.hidden=!url;if(url)image.src=url;else image.removeAttribute('src');
  }
  fileInput.addEventListener('change',() => {
    const current = ++sequence;
    const file = fileInput.files[0];
    if (blobUrl) URL.revokeObjectURL(blobUrl);
    blobUrl = '';
    hidden.value = '';
    fileInput.setCustomValidity('');
    if (file && (!['image/jpeg','image/png'].includes(file.type) || file.size > 5000000)) {
      fileInput.setCustomValidity('Choose a PNG or JPEG image up to 5 MB.');
      fileInput.reportValidity();
    } else if (file) {
      const reader = new FileReader();
      fileInput.setCustomValidity('Loading image…');
      reader.onload = () => {
        if (current !== sequence) return;
        hidden.value = reader.result;
        blobUrl = URL.createObjectURL(file);
        fileInput.setCustomValidity('');
        refresh();
      };
      reader.onerror = () => {
        if (current === sequence) fileInput.setCustomValidity('Unable to read image.');
      };
      reader.readAsDataURL(file);
    }
    refresh();
  });
  refresh();
}


export { dashboardScript };

