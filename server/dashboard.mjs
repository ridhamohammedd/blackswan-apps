import { randomUUID,createHash,createHmac,randomBytes } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';

// Also hide common textual copies of Iraqi mobile numbers in shared fields.
const gap=String.raw`[\p{Z}\p{P}\p{Cf}\s]*`;
 const prefix=`(?:(?:[+＋]${gap})?(?:[0٠۰]${gap}[0٠۰]${gap})?[9٩۹]${gap}[6٦۶]${gap}[4٤۴]${gap})?`;
 const mobilePattern=new RegExp(prefix+`(?:[0٠۰]${gap})?[7٧۷](?:${gap}[0-9٠-٩۰-۹]){9}`,'gu');
export function hideMobile(value){
 const raw=String(value??'');
 // Preserve the original typography when there is no number to mask.
 const normalized=raw.replace(/[０-９]/g,c=>String(c.charCodeAt(0)-0xff10));
 const safe=normalized.replace(mobilePattern,' ••••');
 return safe===normalized?raw:safe;
}

function chatText(value,phone){
 const suffix=String(phone).slice(-4);
 return hideMobile(value).replace(/[０-９]/g,c=>String(c.charCodeAt(0)-0xff10)).replace(/[0-9٠-٩۰-۹](?:[\p{Z}\p{P}\p{Cf}\s]*[0-9٠-٩۰-۹]){3,}/gu,part=>{
  const digits=part.replace(/[^0-9٠-٩۰-۹]/g,'').replace(/[٠-٩۰-۹]/g,ch=>String(ch.charCodeAt(0)&15));
  return digits.includes(suffix)?'••••':part;
 });
}
export function openDashboards(registry, services) {
 // No hosted opt-in. Isolated worker fixtures explicitly inject this capability.
 const automaticActions=Object.hasOwn(services,'allowAutomaticButtons')&&services.allowAutomaticButtons===true;
 // A preview is valid only for this process. Never expose an unkeyed digest of recipients.
 const previewKey=randomBytes(32);
registry.exec(`
  CREATE TABLE IF NOT EXISTS dispatch_log(ref TEXT PRIMARY KEY,client TEXT,actor INTEGER,kind TEXT,stamp INTEGER,state TEXT,charge_row INTEGER);
  CREATE INDEX IF NOT EXISTS dispatch_state ON dispatch_log(client,state);
  UPDATE dispatch_log SET state='review' WHERE state='dispatching';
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
  if(/^[=@-]/.test(value.trim())||/.(?:\+)/.test(value.trim()))return null;
  const localized = value.trim().replace(/[٠-٩۰-۹]/g, c => String(c.charCodeAt(0) - (c <= "٩" ? 1632 : 1776)));
  const compact=localized.replace(/[\s()-]/g,'');
  if(/^(?:\+|00)/.test(compact)&&!/^(?:\+|00)964/.test(compact))return null;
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
const get=(sql,...args)=>db.prepare(sql).get(...args);
const all=(sql,...args)=>db.prepare(sql).all(...args);
const run=(sql,...args)=>db.prepare(sql).run(...args);
const digest=x=>createHash('sha256').update(JSON.stringify(x)).digest('hex');
db.exec(`
 CREATE TABLE IF NOT EXISTS dispatch_claim(ref TEXT PRIMARY KEY,operation TEXT);
 CREATE TABLE IF NOT EXISTS template_clock(waba TEXT,meta TEXT,stamp INTEGER,PRIMARY KEY(waba,meta));
 CREATE TABLE IF NOT EXISTS wave_labels(campaign INTEGER,num INTEGER,labels TEXT,PRIMARY KEY(campaign,num));
 CREATE TABLE IF NOT EXISTS import_log(fingerprint TEXT PRIMARY KEY,actor INTEGER,stamp INTEGER,list TEXT);
 CREATE TABLE IF NOT EXISTS reply_images(draft INTEGER,slot INTEGER,mime TEXT,bytes BLOB,PRIMARY KEY(draft,slot));
 CREATE TABLE IF NOT EXISTS button_plans(cid INTEGER PRIMARY KEY,enabled INTEGER,suffixes TEXT);
 CREATE TABLE IF NOT EXISTS button_sends(mid TEXT PRIMARY KEY,cid INTEGER,actor INTEGER,session_ref TEXT);
 CREATE INDEX IF NOT EXISTS button_sends_campaign ON button_sends(cid);
 CREATE TABLE IF NOT EXISTS button_events(mid TEXT PRIMARY KEY,origin TEXT,slot INTEGER,state TEXT,stamp INTEGER,UNIQUE(origin,slot));
 CREATE INDEX IF NOT EXISTS button_pending ON button_events(state,stamp);
 UPDATE button_events SET state='uncertain' WHERE state='sending';
 CREATE TABLE IF NOT EXISTS tags(phone TEXT PRIMARY KEY,tag TEXT);
 CREATE TABLE IF NOT EXISTS branding(singleton INTEGER PRIMARY KEY,accent TEXT);
 CREATE TABLE IF NOT EXISTS alert_policies(actor INTEGER PRIMARY KEY,minutes INTEGER);
 CREATE TABLE IF NOT EXISTS inbox_notices(actor INTEGER,seq INTEGER,state TEXT,PRIMARY KEY(actor,seq));
 CREATE TABLE IF NOT EXISTS threads(thread INTEGER PRIMARY KEY,assignee INTEGER,revision INTEGER);
 CREATE TABLE IF NOT EXISTS response_times(mid TEXT PRIMARY KEY,actor INTEGER,thread INTEGER,seconds INTEGER,stamp INTEGER);
 CREATE INDEX IF NOT EXISTS response_actor ON response_times(actor,stamp);
 CREATE TABLE IF NOT EXISTS notes(thread INTEGER,actor INTEGER,stamp INTEGER,body TEXT);
 CREATE INDEX IF NOT EXISTS note_thread ON notes(thread,stamp);
 CREATE TABLE IF NOT EXISTS private_drafts(thread INTEGER,actor INTEGER,body TEXT,PRIMARY KEY(thread,actor));
 CREATE TABLE IF NOT EXISTS quick_replies(body TEXT PRIMARY KEY);
 CREATE TABLE IF NOT EXISTS operations(actor INTEGER,op TEXT,fingerprint TEXT,result TEXT,PRIMARY KEY(actor,op));
 CREATE TABLE IF NOT EXISTS scheduled(ref TEXT PRIMARY KEY,cid INTEGER,wave INTEGER,token TEXT,actor INTEGER,session_ref TEXT,due INTEGER,size INTEGER,state TEXT,revision INTEGER,zone TEXT,approval TEXT);
 CREATE INDEX IF NOT EXISTS scheduled_due ON scheduled(state,due);
 CREATE UNIQUE INDEX IF NOT EXISTS wave_scheduled ON scheduled(cid,wave) WHERE state IN ('waiting','running','paused');
 UPDATE scheduled SET state=CASE WHEN size=0 THEN 'review' ELSE 'paused' END,revision=revision+1 WHERE state='running' OR (state='paused' AND size=0);
 CREATE TABLE IF NOT EXISTS reminders(cid INTEGER PRIMARY KEY,parent INTEGER UNIQUE,expires INTEGER);
 CREATE TABLE IF NOT EXISTS campaign_values(cid INTEGER PRIMARY KEY,params TEXT);
 CREATE TABLE IF NOT EXISTS template_options(draft INTEGER PRIMARY KEY,samples TEXT,footer TEXT,revision INTEGER DEFAULT 1,reason TEXT);
 CREATE TRIGGER IF NOT EXISTS template_revision AFTER UPDATE OF status ON compositions WHEN OLD.status<>NEW.status BEGIN UPDATE template_options SET revision=revision+1 WHERE draft=NEW.id; END;
`);
function operation(form,actor,fn){
 const op=field(form,'operation_id');
 if(!op)return fn();
 if(!/^[A-Za-z0-9-]{16,80}$/.test(op))throw Error('Invalid operation.');
 const fingerprint=digest([...form].filter(([k])=>!['csrf','access_epoch'].includes(k)));
 const prior=get('SELECT * FROM operations WHERE actor=? AND op=?',actor,op);
 if(prior){
  if(prior.fingerprint!==fingerprint)throw Error('Operation changed. Refresh.');
  return JSON.parse(prior.result);
 }
 const result=fn();
 run('INSERT INTO operations VALUES(?,?,?,?)',actor,op,fingerprint,JSON.stringify(result));
 return result;
}
function templateValues(text,raw){
 const slots=[...text.matchAll(/\{\{([1-9]\d*)\}\}/g)].map(m=>Number(m[1]));
 const params=raw?raw.split(/\r?\n/).map(v=>v.trim()):[];
 if(/[{}]/.test(text.replace(/\{\{[1-9]\d*\}\}/g,''))||slots.length>10||slots.some((n,i)=>n!==i+1)||params.length!==slots.length||params.some(v=>!v||v.length>256||/[{}]/.test(v)))throw Error('Use sequential numbered variables and one value per line.');
 return params;
}
function threadState(thread){return get('SELECT * FROM threads WHERE thread=?',thread)||{revision:0,assignee:null}}
function manage(form,actor){
 const thread=Number(field(form,'thread')),assignee=Number(field(form,'assignee'))||null;
 const row=get('SELECT * FROM messages WHERE seq=?',thread);
 if(!row||get('SELECT min(seq) first FROM messages WHERE sender=? AND phone=?',row.sender,row.phone).first!==thread)throw Error('Refresh the conversation.');
 const previous=threadState(thread);
 if(form.has('last_seq')&&Number(field(form,'last_seq'))!==get('SELECT max(seq) n FROM messages WHERE phone=? AND sender=?',row.phone,row.sender).n)throw Error('Refresh for new messages.');
 if(previous.revision!==Number(field(form,'revision'))||!form.has('revision'))throw Error('Conversation changed. Refresh before editing.');
 if(assignee&&!services.staff(id).some(u=>u.id===assignee))throw Error('Unavailable employee.');
 const note=field(form,'note'),draft=field(form,'draft'),quick=field(form,'quick');
 if(note.length>2000||draft.length>4096||quick.length>500)throw Error('Shorten this entry.');
 run('INSERT OR REPLACE INTO threads VALUES(?,?,?)',thread,assignee,previous.revision+1);
 if(note)run('INSERT INTO notes VALUES(?,?,?,?)',thread,actor,Date.now(),note);
 if(quick)run('INSERT OR IGNORE INTO quick_replies VALUES(?)',quick);
 if(form.has('draft'))run('INSERT OR REPLACE INTO private_drafts VALUES(?,?,?)',thread,actor,services.seal(draft,id+':'+thread+':'+actor));
}

const transaction = action => {
  db.exec('BEGIN IMMEDIATE');
  try { const result = action(); db.exec('COMMIT'); return result; }
  catch (error) { db.exec('ROLLBACK'); throw error; }
};
// Synchronous single writer. A committed client claim may precede the registry
// commit, but a charge can never outlive a rolled-back client claim. No I/O
// to a provider is allowed until BOTH commits return.
function reserveDispatch(actor,kind,operation,claim){
 const ref=randomUUID();
 const record=(sql,...args)=>registry.prepare(sql).run(...args);
 if(registry.prepare("SELECT 1 FROM dispatch_log WHERE client=? AND state IN ('preparing','dispatching','review')").get(id))
   throw Error('A prior dispatch requires owner review in Security Center.');
 record("INSERT INTO dispatch_log VALUES(?,?,?,?,?,'preparing',NULL)",ref,id,actor,kind,Date.now());
 let committed=false;
 try{
  registry.exec('BEGIN IMMEDIATE');
  const ok=transaction(()=>{
   const result=claim();
   if(!result)return false;
   run('INSERT INTO dispatch_claim VALUES(?,?)',ref,operation);
   record("UPDATE dispatch_log SET state='dispatching',charge_row=? WHERE ref=?",result.chargeRow??null,ref);
   return true;
  });
  committed=ok;
  if(!ok)record('DELETE FROM dispatch_log WHERE ref=?',ref);
  registry.exec('COMMIT');
  return ok?ref:null;
 }catch(error){
  if(registry.isTransaction)registry.exec('ROLLBACK');
  if(!db.isTransaction&&!committed&&!get('SELECT 1 FROM dispatch_claim WHERE ref=?',ref))
   record("DELETE FROM dispatch_log WHERE ref=? AND state='preparing'",ref);
  throw error;
 }
}
function settle(ref,state){
 registry.prepare("UPDATE dispatch_log SET state=? WHERE ref=? AND state='dispatching'").run(state==='uncertain'?'review':state,ref);
}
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
function validSuffix(s){
  return /^[a-zA-Z0-9_-][a-zA-Z0-9_.~-]{0,255}$/.test(s);
}
function readButtons(form,prior,actor){
  const values=Object.fromEntries(['label','url','phone','sample','response','tag','image','saved'].map(k=>[k,form.getAll('button_'+k)]));
  const pics=[],types=form.getAll('button_type');
  if(types.length>10||types.filter(x=>x==='URL').length>2||types.filter(x=>x==='PHONE_NUMBER').length>1)throw Error('Use up to ten buttons, two websites and one call.');
  const group=types.map(x=>x==='QUICK_REPLY');
  if(group.filter((x,i)=>i&&x!==group[i-1]).length>1)throw Error('Group quick replies before or after all links and calls.');
  const owner=registry.prepare("SELECT 1 FROM sqlite_master WHERE name='users'").get()&&registry.prepare("SELECT 1 FROM users WHERE id=? AND role='owner'").get(actor);
  if(!owner&&prior){
    const opts=get('SELECT samples,footer FROM template_options WHERE draft=?',prior.id);
    const shared=[prior.body,prior.name,opts?.footer,opts?.samples,JSON.stringify(buttonsFor(prior))];
    if(shared.some(x=>x!=null&&hideMobile(x)!==x))throw Error('Only the owner can edit this masked template.');
  }
  if(!owner&&buttonsFor(prior).some(b=>b.tag))throw Error('Only the owner can edit a tagged draft.');
  const buttons=types.map((type,i)=>{
    const val=k=>(values[k][i]||'').trim();
    const text=val('label');
    if(!text||text.length>25||/[\r\n]/.test(text))throw Error('Give each button a label of 1–25 characters.');
    if(type==='PHONE_NUMBER'){
      const phone_number=val('phone');
      if(!/^\+[1-9]\d{6,14}$/.test(phone_number))throw Error('Enter a business number with + and country code.');
      return {type,text,phone_number};
    }
    if(type==='URL'){
      const url=val('url'),dynamic=url.endsWith('{{1}}'),prefix=dynamic?url.slice(0,-5):url;
      const parsed=URL.parse(prefix);
      if(!parsed||!/^https:\/\/[^/\\?#]+/i.test(prefix)||parsed.username||parsed.password||url.length>2000||/[{}\\\s]/.test(prefix))throw Error('Use HTTPS with an optional final {{1}}.');
      if(!dynamic)return {type,text,url};
      const sample=val('sample');
      if(!/[\/=]$/.test(prefix)||!sample.startsWith(prefix)||!validSuffix(sample.slice(prefix.length))||sample.length>2000||URL.parse(sample)?.origin!==parsed.origin)throw Error('Use / or = before {{1}} and supply a matching example URL.');
      return {type,text,url,example:[sample]};
    }
    if(type!=='QUICK_REPLY')throw Error('Unknown button type.');
    const response=val('response'),tag=val('tag');
    if(response.length>1024||tag.length>40||/[{}\r\n]/.test(tag))throw Error('Check reply text or tag length.');
    if(tag&&!owner)throw Error('Owner required for automatic tags.');
    const encoded=val('image'),saved=val('saved');
    let pic;
    if(encoded){
      const m=/^data:image\/(png|jpeg);base64,([a-zA-Z0-9+/]+=*)$/.exec(encoded);
      if(!m)throw Error('Choose a JPEG or PNG.');
      const bytes=Buffer.from(m[2],'base64'),signature=m[1]==='png'?'89504e470d0a1a0a':'ffd8ff';
      if(!bytes.toString('hex',0,8).startsWith(signature))throw Error('Unreadable reply image.');
      pic={bytes,mime:'image/'+m[1]};
    }else if(saved){
      pic=prior&&get('SELECT bytes,mime FROM reply_images WHERE draft=? AND slot=?',prior.id,Number(saved));
      if(!pic)throw Error('Reload the saved reply image.');
    }
    if(pic)pics.push({...pic,slot:i});
    if((response||pic||tag)&&optOutCommand({text:{body:text}}))throw Error('Opt-out buttons cannot trigger an action.');
    return {type,text,...(response?{response}:{}),...(tag?{tag}:{}),...(pic?{picture:true}:{})};
  });
  if(pics.reduce((n,p)=>n+p.bytes.length,0)>1000000)throw Error('Keep all reply images within 1 MB combined.');
  if(new Set(buttons.map(b=>b.text.toLowerCase())).size!==buttons.length)throw Error('Give each button a distinct label.');
  return {buttons,pics};
}
function urlValues(draft,form){
  const dynamic=buttonsFor(draft).filter(b=>b.type==='URL'&&b.example);
  const values=form.getAll('link_value').map(s=>s.trim()).slice(0,dynamic.length);
  if(values.length!==dynamic.length||values.some((s,i)=>!validSuffix(s)||dynamic[i].url.length-5+s.length>2000))throw Error('Supply a short URL suffix for each dynamic button.');
  return values;
}
function checkDraftRevision(form,id) {
  if(!id||!form.has('draft_revision'))return;
  const revision=get('SELECT revision FROM template_options WHERE draft=?',id)?.revision??0;
  if(String(revision)!==field(form,'draft_revision'))throw Error('This draft changed in another window. Read the latest version before saving or submitting.');
}
function saveDraft(form,actor) {
  const { name, language } = templateFields(form);
  const id = Number(field(form, 'draft_id'));
  const prior = id ? draftById(id) : null;
  checkDraftRevision(form,id);
  if (id && prior?.status !== 'DRAFT') throw Error('Choose an editable draft.');
  const body=field(form,'body'),{buttons,pics}=readButtons(form,prior,actor);
  const {type='',text:label='',url=''}=buttons[0]||{};
  if(!body||body.length>1024)throw Error('Enter up to 1,024 characters.');
  const samples=templateValues(body,field(form,'samples')),footer=field(form,'footer');
  if(footer.length>60||/[{}\r\n]/.test(footer))throw Error('Check footer text.');
  const remember=key=>{
   run('INSERT INTO template_options(draft,samples,footer) VALUES(?,?,?) ON CONFLICT(draft) DO UPDATE SET samples=excluded.samples,footer=excluded.footer,revision=revision+1',key,JSON.stringify(samples),footer);
   run('DELETE FROM reply_images WHERE draft=?',key);
   for(const p of pics)run('INSERT INTO reply_images VALUES(?,?,?,?)',key,p.slot,p.mime,p.bytes);
   return draftById(key);
  };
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
    return remember(id);
  }
  return remember(db.prepare('INSERT INTO compositions(name,lang,body,button_type,button_label,button_url,image,mime,buttons,created) VALUES (?,?,?,?,?,?,?,?,?,?)').run(...values,Date.now()).lastInsertRowid);
}
const statusName=status=>({PENDING:'Under review',IN_APPEAL:'In appeal',APPROVED:'Accepted',REJECTED:'Rejected',DRAFT:'Not submitted',PAUSED:'Paused',DISABLED:'Disabled'})[status]||status;
// A repeated status can still invalidate a poll, including on legacy drafts without options.
const activeReviews=new Set();
function templateEvent(data,entryTime){
 const id=String(data?.message_template_id||''),event=String(data?.event||'');
 if(!/^\d+$/.test(id)||!profile.waba||!['PENDING','APPROVED','REJECTED','IN_APPEAL','PAUSED','DISABLED','DELETED','PENDING_DELETION','LIMIT_EXCEEDED'].includes(event))return;
 const stamp=Number(entryTime);
 transaction(()=>{
  const last=get('SELECT stamp FROM template_clock WHERE waba=? AND meta=?',profile.waba,id);
  if(Number.isSafeInteger(stamp)&&stamp>0){
   if(last&&(stamp<last.stamp||(stamp===last.stamp&&event==='APPROVED')))return;
   run('INSERT OR REPLACE INTO template_clock VALUES(?,?,?)',profile.waba,id,stamp);
  }else if(event==='APPROVED'){
   // Legacy callbacks may approve a pending submission, never reopen a restricted one.
   if(last||!get("SELECT 1 FROM compositions WHERE waba=? AND meta_id=? AND status='PENDING'",profile.waba,id))return;
  }
  for(const poll of activeReviews)if(poll.waba===profile.waba&&poll.meta===id)poll.stale=true;
  run('UPDATE template_options SET reason=? WHERE draft IN (SELECT id FROM compositions WHERE meta_id=? AND waba=?)',event==='REJECTED'?String(data.reason||'').slice(0,240):null,id,profile.waba);
  run('UPDATE compositions SET status=? WHERE meta_id=? AND waba=?',event,id,profile.waba);
 });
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
  const opts=get('SELECT * FROM template_options WHERE draft=?',draft.id);
  if(opts?.footer)components.push({type:'FOOTER',text:opts.footer});
  if(opts&&JSON.parse(opts.samples).length)components.find(c=>c.type==='BODY').example={body_text:[JSON.parse(opts.samples)]};
  // Only template fields belong in Meta's review payload.
  const buttons=buttonsFor(draft).map(({type,text,url,example,phone_number})=>({type,text,url,example,phone_number}));
  if(buttons.length)components.push({type:'BUTTONS',buttons});
  if(!run("UPDATE compositions SET status='SUBMISSION_UNKNOWN' WHERE id=? AND status='DRAFT'",draft.id).changes)throw Error('Check the previous submission.');
  const result = await graph(profile.waba + '/message_templates', { method:'POST', headers:{ 'Content-Type':'application/json' }, body:JSON.stringify({ name:draft.name,language:draft.lang,category:'MARKETING',components }) });
  if (!/^\d+$/.test(result.id ?? '')) throw Error('Meta did not return a template ID. Check WhatsApp Manager before retrying.');
  db.prepare('UPDATE compositions SET meta_id=?,status=?,waba=? WHERE id=?').run(result.id,result.status || 'PENDING',profile.waba,draft.id);
}
async function refreshDraft(draft) {
  if (!draft?.meta_id || draft.waba !== profile.waba) throw Error('Select a template submitted under this client’s current WhatsApp Business Account.');
  const before=get('SELECT revision FROM template_options WHERE draft=?',draft.id)?.revision;
  const poll={waba:draft.waba,meta:String(draft.meta_id),stale:false};
  activeReviews.add(poll);
  let status;
  try{({status}=await graph(draft.meta_id + '?fields=status'))}
  finally{activeReviews.delete(poll)}
  if(poll.stale)throw Error('Template changed. Refresh its status.');
  const current=draftById(draft.id);
  if(current?.waba!==profile.waba||current?.meta_id!==draft.meta_id||current?.status!==draft.status||get('SELECT revision FROM template_options WHERE draft=?',draft.id)?.revision!==before)throw Error('Template changed. Refresh its status.');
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
     const pending=db.prepare("SELECT id,meta_id,waba,status FROM compositions WHERE waba=? AND status='PENDING' AND meta_id IS NOT NULL ORDER BY (id<=?),id LIMIT 4").all(profile.waba,afterId);
     if(pending.length)afterId=pending.at(-1).id;
     await Promise.allSettled(pending.map(d=>refreshDraft(d)));
   }finally{checking=false;}
 }
 return db.prepare('SELECT c.id,c.status,t.revision,t.reason FROM compositions c LEFT JOIN template_options t ON t.draft=c.id').all().map(d=>({...d,reason:d.status==='REJECTED'?d.reason:null,label:statusName(d.status)}));
}
async function composedTemplate(id,params=[],suffixes=[]) {
  const draft = draftById(id);
  if(draft?.status!=='APPROVED')throw Error('Refresh the current approval before sending.');
  const status = await refreshDraft(draft);
  if (status !== 'APPROVED') throw Error('This template cannot be sent. Meta status: ' + status);
  const components = [];
  templateValues(draft.body,params.join('\n'));
  if(params.length)components.push({type:'body',parameters:params.map(text=>({type:'text',text}))});
  if (draft.image) {
    const media = new FormData();
    media.set('messaging_product','whatsapp');
    media.set('file',new Blob([draft.image],{ type:draft.mime }),draft.mime === 'image/png' ? 'header.png' : 'header.jpg');
    const result = await graph(config.sender + '/media',{ method:'POST',body:media });
    if (!result.id) throw Error('Meta did not return a media ID.');
    components.push({ type:'header',parameters:[{ type:'image',image:{ id:result.id } }] });
  }
  let link=0;
  buttonsFor(draft).forEach((button,index)=>{
    if(button.type==='QUICK_REPLY')components.push({type:'button',sub_type:'quick_reply',index:String(index),parameters:[{type:'payload',payload:'reply_'+draft.id+'_'+index}]});
    if(button.type==='URL'&&button.example){
      const text=suffixes[link++];
      if(!text||!validSuffix(text))throw Error('Missing URL suffix.');
      components.push({type:'button',sub_type:'url',index:String(index),parameters:[{type:'text',text}]});
    }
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
function contactRows(lines){
 let first=true,nameFirst=false;
 return lines.map(line=>{
   if(!line.trim())return null;
        const pair=line.trim().match(/^(?:"((?:[^"]|"")*)"|([^,;\t"]*))(?:[,;\t](?:"((?:[^"]|"")*)"|([^,;\t"]*)))?(?:[,;\t].*)?$/);
        if(!pair)return [null,""];
        let a=(pair[1]??pair[2]).replaceAll('""','"').trim(),b=(pair[3]??pair[4]??'').replaceAll('""','"').trim();
        if(first){
          first=false;
          const header=/^(?:phone(?: number)?|mobile|number|رقم الهاتف|الهاتف|الرقم|رقم)$/i;
          if(header.test(a)||(/^(?:name|الاسم|اسم)$/i.test(a)&&header.test(b))){nameFirst=!header.test(a);return null;}
        }
        if(nameFirst)[a,b]=[b,a];
        return [a,b];
 });
}
function preflight(form){
 const seen=new Set(),result={valid:0,within_file:0,existing:0,suppressed:0,invalid:0,row_errors:[]};
 const q=db.prepare('SELECT EXISTS(SELECT 1 FROM contacts WHERE phone=?) known,EXISTS(SELECT 1 FROM suppressed WHERE phone=?) blocked');
 const lines=field(form,'phones').split(/\r?\n/);
 contactRows(lines).forEach((row,i)=>{
  if(!row)return;
  const phone=normalize(row[0]||'');
  if(!phone){result.invalid++;if(result.row_errors.length<30)result.row_errors.push({row:i+1,reason:'invalid_number'});return}
  if(seen.has(phone)){result.within_file++;return}
  seen.add(phone);result.valid++;
  const hit=q.get(phone,phone);result.existing+=hit.known;result.suppressed+=hit.blocked;
 });
 return result;
}
function preview(form){
 const {filter}=selection(form),exclude=JSON.stringify(form.getAll('exclude')),tag=field(form,'tag');
 const limit=Number(field(form,'audience'));
 if(!Number.isSafeInteger(limit)||limit<0)throw Error('Invalid audience.');
 const parent=Number(field(form,'parent')||0);
 if(!Number.isSafeInteger(parent)||parent<0)throw Error('Invalid source campaign.');
 if(parent&&(!get('SELECT 1 FROM campaigns WHERE id=? AND sender=? AND demo=0',parent,profile.sender)||get('SELECT 1 FROM reminders WHERE cid=? OR parent=?',parent,parent)))throw Error('Choose an original campaign without an existing reminder.');
 const candidates=all(`SELECT c.phone,${priorAudience} prior,s.phone IS NOT NULL blocked,(SELECT count(*) FROM members m WHERE m.phone=c.phone AND (?='[]' OR name IN (SELECT value FROM json_each(?)))) memberships FROM contacts c LEFT JOIN suppressed s ON c.phone=s.phone LEFT JOIN tags t ON c.phone=t.phone WHERE ${listFilter} AND NOT EXISTS(SELECT 1 FROM members WHERE phone=c.phone AND name IN (SELECT value FROM json_each(?))) AND (?='' OR t.tag=?)
 AND (?=0 OR EXISTS(SELECT 1 FROM jobs j JOIN receipts r ON j.detail=r.mid WHERE j.campaign=? AND j.phone=c.phone AND j.status='accepted' AND r.stage>=2
 AND NOT EXISTS(SELECT 1 FROM messages m WHERE m.sender=? AND m.phone=c.phone AND m.outgoing=0 AND m.stamp>=j.attempted))) ORDER BY c.rowid`,0,profile.sender||"",filter,filter,filter,filter,exclude,tag,tag,parent,parent,profile.sender);
 const eligible=candidates.filter(c=>!c.blocked),prior=eligible.filter(c=>c.prior).length,skip=form.has("exclude_prior"),available=skip?eligible.filter(c=>!c.prior):eligible,phones=available.slice(0,limit||undefined).map(c=>c.phone);
 const rate=services.limit('rate');
 return {unique:candidates.length,duplicates:candidates.reduce((n,c)=>n+Math.max(0,c.memberships-1),0),suppressed:candidates.length-eligible.length,prior,eligible:available.length,selected:phones.length,cost:rate?phones.length*rate:null,preview_id:createHmac('sha256',previewKey).update(JSON.stringify([id,filter,exclude,tag,limit,rate,parent,skip,candidates])).digest('hex'),phones};
}
function waveLabels(cid,num,filter){
 const names=JSON.parse(filter);
 if(names.length)run('INSERT OR REPLACE INTO wave_labels VALUES(?,?,?)',cid,num,names.map(listAlias).join(' + '));
}
function selection(form){
 const names=[...new Set(form.getAll('source').filter(Boolean))];
 if(names.some(n=>!db.prepare('SELECT 1 FROM customer_lists WHERE name=?').get(n)))throw Error('Refresh your customer lists.');
 return {source:names.join(' + '),filter:JSON.stringify(names)};
}
// Staff identifiers are scoped to one workspace and never include a filename.
function listId(name){
 return 'list-'+(services.listToken?.(id,name)??createHmac('sha256',previewKey).update(JSON.stringify([id,name])).digest('hex'));
}
function listAlias(name){
 return 'List '+listId(name).slice(5,15).replace(/[0-9a-f]/g,c=>'ABCDEFGHIJKLMNOP'[parseInt(c,16)]);
}
function resolveLists(form){
 const map=new Map(all('SELECT name FROM customer_lists').map(({name})=>[listId(name),name]));
 const decoded=[];
 for(const key of ['source','exclude']){
  const values=form.getAll(key);
  if(values.some(v=>!map.has(v)))return false;
  decoded.push([key,values.map(v=>map.get(v))]);
 }
 for(const [key,names] of decoded){form.delete(key);for(const n of names)form.append(key,n)}
 return true;
}
function listPicker(mask,names=[]){
 const lists=all('SELECT name,count(*) n FROM members GROUP BY name ORDER BY name');
 return '<fieldset><legend>Customer lists</legend><small>Choose one or more. Leave empty for all '+lists.length+' lists ('+count('SELECT count(*) total FROM contacts')+' unique contacts). Opt-outs excluded.</small>'+lists.map(r=>{
 const value=mask?listId(r.name):r.name,label=mask?listAlias(r.name):r.name+' · '+listAlias(r.name);
 return '<label><input type="checkbox" name="source" value="'+escape(value)+'" '+(names.includes(r.name)?'checked':'')+'> '+escape(label)+' · '+r.n+'</label>';
 }).join('')+'</fieldset>';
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
 const author=services.actorName?.(actor)||'Team';
 db.prepare('INSERT INTO batch_info VALUES(?,?,?,?,?)').run(cid,num,title,author,+form.has('exclude_prior'));
}
function requireExact(actual,requested){
 if(actual!==requested)throw Error('Could not queue the requested count. Contact an administrator.');
}
function queueWave(form,actor,listAccess){
 const cid=Number(field(form,'id')),limit=Number(field(form,'audience')), {source,filter}=selection(form);
 const move=form.has('move_pending'),newest=field(form,'order')==='newest';
 if(!Number.isSafeInteger(cid)||cid<=0||!/^\d+$/.test(field(form,'audience'))||!Number.isSafeInteger(limit)||limit<0)throw Error('Enter a valid recipient limit.');
 return transaction(()=>{
   const c=db.prepare('SELECT * FROM campaigns WHERE id=? AND demo=0').get(cid);
   if(!c||c.sender!==config.sender)throw Error('Campaign or sender changed. Check your client settings.');
   if(get('SELECT 1 FROM reminders WHERE cid=?',cid))throw Error('Reminders are limited to one wave.');
   if(get("SELECT 1 FROM scheduled WHERE cid=? AND state IN ('waiting','running','paused')",cid))throw Error('Cancel pending schedules before changing this campaign.');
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
   if(!listAccess)requireExact(result.changes,limit);
   if(!result.changes)throw Error('No eligible contacts for this selection. Choose another source or add new opted-in contacts.');
   if(form.has('expected')&&result.changes!==Number(field(form,'expected')))throw Error('The audience size changed. Review the updated counts and queue again.');
   db.prepare('INSERT INTO waves(campaign,num,source,created,token,ordering) VALUES(?,?,?,?,?,?)').run(cid,num,source,Date.now(),randomUUID(),newest?'Newest first':'Oldest first');
   rememberBatch(form,cid,num,actor);
   waveLabels(cid,num,filter);
   return {label:c.label+' · Wave '+num+' · '+result.changes+' recipients',num,queued:result.changes};
 });
}

function dueAt(form){
 const local=field(form,'local_time'),zone=field(form,'time_zone'),offset=field(form,'offset');
 if(!/^\d{4}-\d\d-\d\dT\d\d:\d\d$/.test(local)||!/^[-+]\d\d:\d\d$/.test(offset)||!zone||zone.length>80||/^[+-]/.test(zone))throw Error('Specify a local minute, named zone and offset.');
 const due=Date.parse(local+offset);
 let parts;
 try{
  parts=Object.fromEntries(new Intl.DateTimeFormat('en-GB',{timeZone:zone,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(due).map(x=>[x.type,x.value]));
 }catch{throw Error('Invalid time or named zone.')}
 if(local!==parts.year+'-'+parts.month+'-'+parts.day+'T'+parts.hour+':'+parts.minute||due<=Date.now())throw Error('Choose a future time with its correct UTC offset.');
 return {due,zone};
}
async function tick(){
 if(running)return;
 const j=get("SELECT * FROM scheduled WHERE state='waiting' AND due<=? ORDER BY due LIMIT 1",Date.now());
  if(!j)return processTap();
 if(!j||!run("UPDATE scheduled SET state='running',revision=revision+1 WHERE ref=? AND state='waiting' AND revision=?",j.ref,j.revision).changes)return;
 let state='paused';
 try{
  const c=get('SELECT * FROM campaigns WHERE id=? AND demo=0',j.cid),waves=campaignWaves(j.cid),w=waves.find(w=>w.num===j.wave);
  const token=services.resolveSession(j.actor,id,j.session_ref);
  if(!token||!config||!c||c.sender!==config.sender||!w||w.token!==j.token||waves[0].token!==j.approval||Date.now()-j.due>3600000)throw Error('Review schedule');
  const request={reminder:!!get('SELECT 1 FROM reminders WHERE cid=?',j.cid),ref:j.approval,total:waves.reduce((n,w)=>n+w.audience,0),label:c.label};
  services.quota(j.actor,id,token,request);
  const ok=await batch(c,w,j.size,j.actor,m=>services.notify(token,m,id),token,request,j);
  if(ok)state='finished';
  else if(get('SELECT size FROM scheduled WHERE ref=?',j.ref)?.size===0||
          !get("SELECT 1 FROM jobs WHERE campaign=? AND wave=? AND status='pending' AND attempted IS NULL AND phone NOT IN (SELECT phone FROM suppressed) LIMIT 1",j.cid,j.wave))state='review';
 }catch{services.audit(j.actor,'schedule-check-failed',id,j.ref)}
 finally{
  if(run("UPDATE scheduled SET state=?,revision=revision+1 WHERE ref=? AND state='running'",state,j.ref).changes)services.audit(j.actor,'schedule-'+state,id,j.ref);
 }
}
async function batch(campaign, wave, size, actor, notify,token,request,schedule=null) {
  running = true;
  stop = false;
  let sent = 0;
  try {
    const pending = db.prepare(`SELECT j.rowid AS rowid,j.phone FROM jobs j JOIN waves w ON w.campaign=j.campaign AND w.num=j.wave
      WHERE j.campaign=? AND j.wave=? AND w.token=? AND j.status='pending' AND j.attempted IS NULL
      AND j.phone NOT IN (SELECT phone FROM suppressed) ORDER BY j.rowid LIMIT 1`);
    const update = db.prepare('UPDATE jobs SET status=?, detail=? WHERE campaign=? AND phone=?');
    const attempts = db.prepare('SELECT (SELECT count(*) FROM jobs j JOIN campaigns c ON c.id=j.campaign WHERE c.demo=0 AND attempted>?) + (SELECT count(*) FROM prior_attempts WHERE stamp>?) AS total');
    const text=templateText(campaign);
    const plan=get('SELECT * FROM button_plans WHERE cid=?',campaign.id);
    const buttons=campaign.composition?buttonsFor(draftById(campaign.composition)):[];
    const template = campaign.composition ? await composedTemplate(campaign.composition,parameters(campaign.id),JSON.parse(plan?.suffixes||'[]')) : { name: campaign.template, language: { code: campaign.lang } };
    for (; sent < size && !stop && services.canStillSend(actor, profile.id); sent++) {
      const now = Date.now();
      if(campaign.composition&&draftById(campaign.composition)?.status!=='APPROVED')throw Error('Approval changed.');
      if (attempts.get(now - 86400000,now - 86400000).total >= config.limit) {
        notify('Local rolling 24-hour attempt cap reached.');
        return;
      }
      if(request?.reminder){
       const rule=get('SELECT * FROM reminders WHERE cid=?',campaign.id);
       if(!rule||now>=rule.expires)throw Error('Reminder authorization expired.');
       run(`UPDATE jobs SET status='suppressed' WHERE campaign=? AND status='pending' AND NOT EXISTS(
         SELECT 1 FROM jobs src WHERE src.campaign=? AND src.phone=jobs.phone AND src.status='accepted'
         AND NOT EXISTS(SELECT 1 FROM messages m WHERE m.sender=? AND m.phone=src.phone AND m.outgoing=0 AND m.stamp>=src.attempted))`,campaign.id,rule.parent,profile.sender);
      }
      const job = pending.get(campaign.id,wave.num,wave.token);
      if (!job) break;
      if(schedule&&(get('SELECT state FROM scheduled WHERE ref=?',schedule.ref)?.state!=='running'||services.resolveSession(actor,id,schedule.session_ref)!==token))return false;
      // The recipient claim and the schedule slot must survive a crash together.
      const claimed=reserveDispatch(actor,'batch',JSON.stringify([campaign.id,wave.num,job.rowid??now]),()=>{
       const claim=db.prepare(`UPDATE jobs SET status='sending',attempted=? WHERE campaign=? AND phone=? AND wave=?
        AND status='pending' AND attempted IS NULL AND phone NOT IN (SELECT phone FROM suppressed)
        AND EXISTS(SELECT 1 FROM waves WHERE campaign=? AND num=? AND token=?)`).run(now,campaign.id,job.phone,wave.num,campaign.id,wave.num,wave.token);
       if(!claim.changes)return false;
       if(schedule&&!run("UPDATE scheduled SET size=size-1 WHERE ref=? AND state='running' AND size>0 AND revision=?",schedule.ref,schedule.revision+1).changes)throw Error('Schedule changed. Review remaining work.');
       return services.quota(actor,profile.id,token,request,true)??true;
      });
      if(!claimed)return false;
      let status,detail;
      try{
       [status, detail] = await send(job.phone, template);
       transaction(()=>{
         update.run(status, detail, campaign.id, job.phone);
        if(status==='accepted'){
          outgoing(detail,job.phone,campaign.id,text,now);
          if(buttons.some(b=>b.type==='QUICK_REPLY'))run('INSERT INTO button_sends VALUES(?,?,?,?)',detail,campaign.id,actor,digest(token));
        }
       });
       settle(claimed,status);
      }catch(error){if(claimed)settle(claimed,'uncertain');throw error}
      if (status === 'accepted') services.audit(actor,'message-accepted',profile.id,campaign.label);
      if (status !== 'accepted') {
        notify('Batch paused on ' + status + ' response: ' + detail + '. Review the results before resuming.');
        return;
      }
      if (!stop && sent + 1 < size) await new Promise(resolve => setTimeout(resolve, 1000));
    }
    notify('Wave '+wave.num+' batch ended. ' + sent + ' accepted by Meta.');
    return !stop&&services.canStillSend(actor,profile.id)&&(!schedule||sent===size);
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
function parameters(cid){return JSON.parse(get('SELECT params FROM campaign_values WHERE cid=?',cid)?.params||'[]')}
function templateText(c) {
  const d=c.composition?draftById(c.composition):null;
  const links=c.links||JSON.parse(get('SELECT suffixes FROM button_plans WHERE cid=?',c.id||0)?.suffixes||'[]');
  let pos=0;
  return d ? [d.image?'[Image]':'',d.body.replace(/\{\{(\d+)\}\}/g,(m,n)=>(c.params??parameters(c.id||0))[Number(n)-1]??m),get('SELECT footer FROM template_options WHERE draft=?',d.id)?.footer,...buttonsFor(d).map(b=>'['+b.text+']'+(b.url?' '+(b.example?b.url.replace('{{1}}',links[pos++]||''):b.url):''))].filter(Boolean).join('\n') : 'Template · '+c.template;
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
// Only explicit commands in message text or a selected reply count. Never infer consent from other messages.
function optOutCommand(item){
  const raw=item.text?.body??item.button?.text??item.interactive?.button_reply?.title??item.interactive?.list_reply?.title;
  if(typeof raw!=='string'||raw.length>100)return false;
  const cmd=raw.normalize('NFKC').toLowerCase().replace(/[\u0640\u064b-\u065f\u200e\u200f]/g,'')
    .replace(/[إأآ]/g,'ا').trim().replace(/[!.،。]+$/,'').trim().replace(/\s+/g,' ');
  return ['stop','unsubscribe','opt out','الغاء الاشتراك','الغاء اشتراك','ايقاف الرسائل','توقف'].includes(cmd);
}
// Trust a callback only when the original outbound message belongs to this sender and contact.
function recordTap(item,cid,stamp){
 const origin=item.context.id;
 const c=get('SELECT c.composition,p.enabled FROM button_sends s JOIN campaigns c ON c.id=s.cid LEFT JOIN button_plans p ON p.cid=c.id WHERE s.mid=? AND c.id=? AND c.demo=0 AND c.sender=?',origin,cid,profile.sender);
 const match=/^reply_(\d+)_([0-9])$/.exec(item.button?.payload||'');
 if(!c||!match||String(c.composition)!==match[1])return;
 const slot=Number(match[2]),b=buttonsFor(draftById(c.composition))[slot];
 if(b?.type!=='QUICK_REPLY'||b.text!==item.button.text)return;
 const state=!automaticActions||!c.enabled||!(b.tag||b.response||b.picture)?'manual':
   optOutCommand(item)||!Number.isSafeInteger(Number(item.timestamp))||Number(item.timestamp)<=0?'blocked':'pending';
 run('INSERT OR IGNORE INTO button_events VALUES(?,?,?,?,?)',item.id,origin,slot,state,stamp);
}
async function processTap(){
 if(!automaticActions)return;
 const event=get("SELECT * FROM button_events WHERE state='pending' ORDER BY stamp LIMIT 1");
 if(!event)return;
 const mark=state=>run('UPDATE button_events SET state=? WHERE mid=?',state,event.mid);
 const job=get(`SELECT s.actor,s.session_ref,s.cid,c.sender,c.composition,m.phone,m.seq
  FROM button_sends s JOIN campaigns c ON s.cid=c.id JOIN button_plans p ON p.cid=c.id
  JOIN messages m ON m.campaign=c.id AND m.sender=c.sender AND m.outgoing=0
  WHERE s.mid=? AND m.mid=? AND p.enabled=1 AND c.demo=0`,event.origin,event.mid);
 if(!job)return mark('blocked');
 const {actor,session_ref,cid,sender,composition,phone,seq}=job;
 const draft=draftById(composition),button=buttonsFor(draft)[event.slot];
 const guard=()=>{
  const token=services.resolveSession(actor,id,session_ref);
  if(stop||!token||!services.canStillSend(actor,id,'reply')||config?.sender!==sender||
     draft?.waba!==profile.waba||draftById(composition)?.status!=='APPROVED'||
     !button||event.stamp>Date.now()+60000||Date.now()-event.stamp>=86400000||
     get('SELECT 1 FROM suppressed WHERE phone=?',phone)||
     get('SELECT 1 FROM messages WHERE phone=? AND sender=? AND seq>? AND outgoing=1 AND direct=1',phone,sender,seq))throw Error('Blocked');
  services.quota(actor,id,token,null,false,'reply');
  return token;
 };
 running=true;stop=false;
 let dispatch;
 try{
  guard();
  if(button.tag)run("INSERT INTO tags VALUES(?,?) ON CONFLICT(phone) DO UPDATE SET tag=excluded.tag WHERE tag=''",phone,button.tag);
  if(!button.response&&!button.picture)return mark('tagged');
  const body=button.response||'';
  let payload={type:'text',text:{body}};
  if(button.picture){
   const pic=get('SELECT * FROM reply_images WHERE draft=? AND slot=?',composition,event.slot);
   const media=new FormData();
   media.set('messaging_product','whatsapp');
   media.set('file',new Blob([pic.bytes],{type:pic.mime}),pic.mime==='image/png'?'reply.png':'reply.jpg');
   const upload=await graph(sender+'/media',{method:'POST',body:media});
   if(!upload.id)throw Error('No media ID');
   payload={type:'image',image:{id:upload.id,...(body?{caption:body}:{})}};
  }
  const token=guard();
  dispatch=reserveDispatch(actor,'button',event.mid,()=>{
   if(!run("UPDATE button_events SET state='sending' WHERE mid=? AND state='pending'",event.mid).changes)return false;
   return services.quota(actor,id,token,null,true,'reply')??true;
  });
  if(!dispatch)return;
  const result=await graph(sender+'/messages',{method:'POST',headers:{'Content-Type':'application/json'},
    body:JSON.stringify({messaging_product:'whatsapp',to:phone,context:{message_id:event.mid},...payload})});
  const mid=result.messages?.[0]?.id;
  if(!mid)throw Error('Missing response ID');
  transaction(()=>{
   outgoing(mid,phone,cid,(button.picture?'[Image] ':'')+body,Date.now(),{sender,direct:true});
   mark('accepted');
  });
  settle(dispatch,'accepted');
 }catch{
  if(dispatch)settle(dispatch,'uncertain');
  mark(dispatch?'uncertain':'blocked');
 }
 finally{running=false;services.audit(actor,'button-processed',id,String(cid))}
}
function ingest(value) {
  if(value.metadata?.phone_number_id!==profile.sender)return;
  transaction(()=>{
    for(const item of value.statuses||[]){
      const stage=['','sent','delivered','read'].indexOf(item.status);
      if(!item.id||(![1,2,3].includes(stage)&&item.status!=='failed'))continue;
      db.prepare(`INSERT INTO receipts(mid,stage,failed) VALUES(?,?,?) ON CONFLICT(mid) DO UPDATE SET
       stage=max(stage,excluded.stage),failed=CASE WHEN max(stage,excluded.stage)>=2 THEN NULL ELSE coalesce(excluded.failed,failed) END`).run(item.id,Math.max(0,stage),item.status==='failed'?String(item.errors?.[0]?.code||'Failed'):null);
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
      const saved=putMessage.run(item.id,phone,profile.sender,src?.campaign??null,0,String(body).slice(0,12000),stamp,0,0,name,0);
      if(saved.changes&&optOutCommand(item)){
        run('INSERT OR IGNORE INTO suppressed VALUES(?)',phone);
        run("UPDATE jobs SET status='suppressed' WHERE phone=? AND status='pending' AND attempted IS NULL",phone);
      }
      if(saved.changes&&item.type==='button'&&item.context?.id&&src?.campaign)recordTap(item,src.campaign,stamp);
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
function workload(uid){
 const counts=get(`WITH activity AS (
   SELECT t.thread,max(CASE WHEN m.outgoing=0 THEN m.stamp END) incoming,max(CASE WHEN m.outgoing=1 AND m.direct=1 THEN m.stamp END) reply
   FROM threads t JOIN messages first ON first.seq=t.thread JOIN messages m ON m.phone=first.phone AND m.sender=first.sender
   WHERE t.assignee=? AND first.demo=0 GROUP BY t.thread)
   SELECT count(*) assigned,count(CASE WHEN incoming>coalesce(reply,0) THEN 1 END) unresolved FROM activity`,uid);
 const samples=all('SELECT seconds FROM response_times WHERE actor=? AND stamp>=? ORDER BY seconds',uid,Date.now()-30*86400000);
 const n=samples.length;
 return {...counts,n,median:n?(samples[Math.floor((n-1)/2)].seconds+samples[Math.floor(n/2)].seconds)/2:null};
}
function metrics(query){
 const ids=query.getAll('campaign_ids').map(Number);
 const from=Date.parse(query.get('from')||'1970-01-01'),until=Date.parse(query.get('until')||'9999-12-31');
 if(!Number.isFinite(from)||!Number.isFinite(until)||from>=until||ids.length>100||ids.some(x=>!Number.isSafeInteger(x)))throw Error('Check date range and campaign selection.');
 const filter=JSON.stringify(ids);
 const totals=get(`SELECT count(*) entries,count(DISTINCT j.phone) people,count(j.attempted) attempts,
 count(CASE WHEN j.status='accepted' AND r.stage>=1 THEN 1 END) sent,
 count(CASE WHEN j.status='accepted' AND r.stage>=2 THEN 1 END) received,
 count(CASE WHEN j.status='accepted' AND r.stage>=3 THEN 1 END) opened,
 count(CASE WHEN j.status='rejected' THEN 1 END) rejected,
 count(CASE WHEN j.status='uncertain' THEN 1 END) uncertain,
 count(r.failed) provider_failed,
 count(CASE WHEN EXISTS(SELECT 1 FROM messages m WHERE m.campaign=j.campaign AND m.phone=j.phone AND m.outgoing=0) THEN 1 END) answered
 FROM jobs j JOIN campaigns c ON c.id=j.campaign LEFT JOIN receipts r ON j.status='accepted' AND j.detail=r.mid
 WHERE c.demo=0 AND c.created>=? AND c.created<? AND (?='[]' OR c.id IN (SELECT value FROM json_each(?)))`,from,until,filter,filter);
 const rate=services.limit('rate');
 return {...totals,read_pct:totals.received?+(100*totals.opened/totals.received).toFixed(2):null,response_pct:totals.entries?+(100*totals.answered/totals.entries).toFixed(2):null,estimated_usd:rate?totals.attempts*rate/100:null};
}
function stats(){
 const total=count('SELECT count(*) total FROM messages m JOIN receipts r ON m.mid=r.mid WHERE m.demo=0 AND m.outgoing=1 AND r.stage>=1');
 const unread=count('SELECT count(*) total FROM messages WHERE outgoing=0 AND seen=0 AND demo=0');
 const unanswered=count(`SELECT count(*) total FROM messages i WHERE i.outgoing=0 AND i.demo=0 AND NOT EXISTS
 (SELECT 1 FROM messages o WHERE o.outgoing=1 AND o.direct=1 AND o.sender=i.sender AND o.phone=i.phone AND o.stamp>=i.stamp)`);
 const active=count("SELECT count(DISTINCT campaign) total FROM jobs WHERE status IN ('pending','sending')");
 return {total,unread,unanswered,active,accent:get('SELECT accent FROM branding')?.accent,demo:!!db.prepare('SELECT 1 FROM campaigns WHERE demo=1').get(),connected:!!config};
}
function deleteCampaign(cid){
  const c=db.prepare('SELECT * FROM campaigns WHERE id=?').get(cid);
  if(!c)throw Error('That campaign is no longer available.');
  if(get('SELECT 1 FROM reminders WHERE (cid=? OR parent=?) AND expires>?',cid,cid,Date.now()))throw Error('Wait until the reminder window closes.');
  if(get("SELECT 1 FROM scheduled WHERE cid=? AND state IN ('waiting','running','paused')",cid))throw Error('Cancel scheduled batches first.');
  transaction(()=>{
    if(c.demo){
      for(const table of ['threads','notes','private_drafts'])run('DELETE FROM '+table+' WHERE thread IN (SELECT seq FROM messages WHERE campaign=?)',cid);
      db.prepare('DELETE FROM receipts WHERE mid IN (SELECT mid FROM messages WHERE campaign=?)').run(cid);
      db.prepare('DELETE FROM messages WHERE campaign=?').run(cid);
    }else{
      db.prepare('INSERT INTO prior_attempts SELECT attempted FROM jobs WHERE campaign=? AND attempted>?').run(cid,Date.now()-86400000);
      db.prepare('UPDATE messages SET campaign=NULL WHERE campaign=?').run(cid);
    }
    run('DELETE FROM button_events WHERE origin IN (SELECT mid FROM button_sends WHERE cid=?)',cid);
    run('DELETE FROM button_sends WHERE cid=?',cid);
    run('DELETE FROM button_plans WHERE cid=?',cid);
    db.prepare('DELETE FROM batch_info WHERE campaign=?').run(cid);
    db.prepare('DELETE FROM waves WHERE campaign=?').run(cid);
    db.prepare('DELETE FROM jobs WHERE campaign=?').run(cid);
    run('DELETE FROM reminders WHERE parent=?',cid);
    run('UPDATE reminders SET cid=-parent WHERE cid=?',cid);
    run('DELETE FROM campaign_values WHERE cid=?',cid);
    run('DELETE FROM scheduled WHERE cid=?',cid);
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
  // The provider timestamp controls the reply window. Arrival sequence controls read state.
  // Freeze the boundary before any provider I/O and honor the rendered form's snapshot.
  const high=get('SELECT max(seq) n FROM messages WHERE phone=? AND sender=? AND outgoing=0',phone,sender).n;
  const readThrough=route==='/seen'&&form.has('read_through')?Number(field(form,'read_through')):high;
  if(!Number.isSafeInteger(readThrough)||readThrough<1||readThrough>high||
     !get('SELECT 1 FROM messages WHERE seq=? AND phone=? AND sender=? AND outgoing=0',readThrough,phone,sender))
    throw Error('Refresh this conversation before marking it as read.');
  if(route==='/reply'){
    if(form.has('thread_revision')&&Number(field(form,'thread_revision'))!==threadState(row.seq).revision)throw Error('The team workspace changed. Read the latest assignment before replying.');
    if(form.has('last_seq')&&Number(field(form,'last_seq'))!==get('SELECT max(seq) n FROM messages WHERE phone=? AND sender=?',phone,sender).n)throw Error('Conversation changed. Read the latest messages first.');
    const body=field(form,'reply');
    if(!body||body.length>4096)throw Error('Enter a reply of up to 4,096 characters.');
    let mid=randomUUID(),dispatch;
    if(!demo){
      if(!config||config.sender!==sender||!services.canStillSend(actor,profile.id,'reply'))throw Error('Check your sender and permissions.');
      if(db.prepare('SELECT 1 FROM suppressed WHERE phone=?').get(phone))throw Error('This contact has opted out.');
      if(Date.now()-last.stamp>=86400000)throw Error('The reply window has closed. Use an approved template.');
      // Reserve the receipt before charging so repeated requests never consume budget.
      dispatch=reserveDispatch(actor,'reply',field(form,'operation_id')||mid,()=>{
      if(field(form,'operation_id')){
       const ref=field(form,'operation_id');
       if(!/^[a-zA-Z0-9-]{16,80}$/.test(ref)||!run('INSERT OR IGNORE INTO operations VALUES(?,?,?,?)',actor,ref,digest([row.seq,body]),JSON.stringify({state:'unconfirmed'})).changes)throw Error('Check the prior reply before sending again.');
      }
       return services.quota(actor,profile.id,token,null,true,'reply')??true;
      });
      try{
      const result=await graph(sender+'/messages',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({messaging_product:'whatsapp',to:phone,type:'text',text:{body}})});
      mid=result.messages?.[0]?.id;
      if(!mid)throw Error('No message ID returned. Check your WhatsApp inbox before retrying.');
      }catch(e){settle(dispatch,'uncertain');throw e}
    }
    try{
    const now=Date.now();
    transaction(()=>{
     const previous=get('SELECT max(stamp) stamp FROM messages WHERE phone=? AND sender=? AND outgoing=1 AND direct=1',phone,sender).stamp||0;
     const since=get('SELECT min(stamp) stamp FROM messages WHERE phone=? AND sender=? AND outgoing=0 AND stamp>? AND stamp<=?',phone,sender,previous,last.stamp).stamp;
     outgoing(mid,phone,last.campaign,body,now,{sender,demo,direct:true});
     if(!demo&&since)run('INSERT OR IGNORE INTO response_times VALUES(?,?,?,?,?)',mid,actor,row.seq,Math.max(0,Math.floor((now-since)/1000)),now);
     if(!demo&&field(form,'operation_id'))run('UPDATE operations SET result=? WHERE actor=? AND op=?',JSON.stringify({state:'accepted'}),actor,field(form,'operation_id'));
     run('DELETE FROM private_drafts WHERE actor=? AND thread=?',actor,row.seq);
    });
    if(dispatch)settle(dispatch,'accepted');
    }catch(error){if(dispatch)settle(dispatch,'uncertain');throw error}
  }
  db.prepare('UPDATE messages SET seen=1 WHERE phone=? AND sender=? AND outgoing=0 AND seq<=?').run(phone,sender,readThrough);
}
const syncCache=new Map();
function page(query, session,delta) {
 const mask=services.maskPhones(session);
 const listAccess=services.allowed(session,'audience-preview');
 if(listAccess&&mask&&query.get('tab')==='campaigns'&&query.has('settings')){
  query=new URLSearchParams(query);
  if(!resolveLists(query))return '<p role="alert">List selection expired. Reopen Campaigns.</p>';
 }
 const display=value=>escape(mask?hideMobile(value):value);
 const tab=activeTab(query.get('tab')),can=a=>services.allowed(session,a);
 const hidden=(name,v)=>'<input type="hidden" name="'+name+'" value="'+escape(v)+'">';
 const post=(action,fields,label,style='')=>can(action)?`<form method="post" class="${style}" action="/${action}">${hidden('profile_id',id)+hidden('tab',tab)+hidden('csrf',session.csrf)+hidden('access_epoch',services.epoch(session))+hidden('operation_id',randomUUID())+fields}<button>${label}</button></form>`:'';
 function teamPanel(thread,latest){
   const t=threadState(thread),uid=session.user.id;
   const row=get('SELECT body FROM private_drafts WHERE thread=? AND actor=?',thread,uid);
   const draft=row?services.unseal(row.body,id+':'+thread+':'+uid):'';
   return '<details><summary>Team workspace · revision '+t.revision+'</summary>'+
    all('SELECT * FROM notes WHERE thread=? ORDER BY stamp DESC LIMIT 30',thread).map(n=>'<p>Internal · '+display(n.body)+'</p>').join('')+
    post('manage-chat',hidden('assignment',query.get('assignment')||'')+hidden('campaign',Number(query.get('campaign'))||0)+hidden('state',query.get('state')||'all')+hidden('last_seq',latest)+hidden('thread',thread)+hidden('revision',t.revision)+'<label>Assigned to<select name="assignee"><option value="">Unassigned</option>'+services.staff(id).map(u=>'<option value="'+u.id+'" '+(t.assignee===u.id?'selected':'')+'>'+escape(u.name)+'</option>').join('')+'</select></label><label>Private team note<textarea name="note" maxlength="2000"></textarea></label><label>My synchronized draft<textarea name="draft" maxlength="4096">'+display(draft)+'</textarea></label><label>New shared quick reply<input name="quick" maxlength="500"></label>','Save without sending')+
    all('SELECT body FROM quick_replies ORDER BY rowid DESC LIMIT 30').map(q=>'<button type="button" data-quick="'+display(q.body)+'">'+display(q.body)+'</button>').join('')+'</details>';
 }
 const drafts=['templates','campaigns','settings'].includes(tab)?db.prepare('SELECT id,name,lang,status,waba,created,buttons,button_type,button_url,button_label FROM compositions ORDER BY created DESC,id DESC').all():[];
 const options=drafts.filter(d=>d.status==='APPROVED'&&d.waba===profile.waba).map(d=>`<option data-links="${escape(JSON.stringify(buttonsFor(d).filter(b=>b.example).map(b=>mask?hideMobile(b.text):b.text)))}" data-auto="${buttonsFor(d).some(b=>b.response||b.picture||b.tag)?1:0}" value="${d.id}">${display(d.name)} · ${escape(d.lang)}</option>`).join('');
 const approved=`<label>Variable values · one per line<textarea name="params"></textarea></label><label>Approved template<select name="composition"><option value="">Enter a Meta template name</option>${options}</select></label>
 <div class="pair manual"><label>Template name<input name="template" placeholder="weekend_offer"></label><label>Language code<input name="lang" value="ar"></label></div><div class="link-fields"></div>`;
 const eligible=listAccess&&count('SELECT count(*) AS total FROM contacts WHERE phone NOT IN (SELECT phone FROM suppressed)');
 const stopped=can('import')&&count('SELECT count(*) AS total FROM suppressed');
 const heading=(title,extra='')=>`<div class="heading"><h1>${title}</h1><div class="actions">${extra}</div></div>`;
 const empty=text=>'<p class="empty">'+text+'</p>';
 const badge=text=>'<span class="pill">'+escape(text)+'</span>';
 const fieldInput=(key,label,value='',type='text',attrs='')=>`<label>${label}<input name="${key}" type="${type}" value="${display(value)}" ${attrs}></label>`;
 const link=(href,label)=>`<a class="btn" href="${href}">${label}</a>`;
 const created=t=>t?new Date(t).toISOString().slice(0,16).replace('T',' ')+' UTC':'Earlier version';
 const search=kind=>'<input type="search" class="search" aria-label="Search '+kind+' by name" placeholder="Search '+kind+' by name…">';
 const countOnly=fieldInput('audience','Number of recipients','','number','min="1" step="1" required')+
   '<small>Queue only. Confirm sending separately in Wave history.</small>';
 const batchFields='<fieldset><legend>Audience batch</legend>'+fieldInput('batch_name','Batch name (optional)','','text','maxlength="100" placeholder="Weekend offer · 1"')+
   '<label><input type="checkbox" name="exclude_prior" checked> Exclude recipients in other campaigns</label><small>For a deliberate reminder, clear this option to include the original audience.</small><small>Skips queued, in-progress, uncertain and accepted numbers for this sender across saved campaigns. Opt-outs and previous attempts within this campaign are always excluded.</small></fieldset>';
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
       const action=enabled&&!running&&w.pending?`<details class="wave-send"><summary>Send batch</summary>${post('batch',key+hidden('wave',w.num)+hidden('wave_token',w.token)+fieldInput('size','Wave '+w.num+' batch size',Math.min(20,w.pending),'number','min="1" max="'+Math.min(1000,w.pending)+'" required')+'<details><summary>Schedule instead of sending now</summary><small>Leave time blank to send now. Keep this session valid and this client selected. Runs over an hour late pause.</small><label>Local time<input name="local_time" type="datetime-local"></label><label>Time zone<input name="time_zone" value="Asia/Baghdad"></label><label>UTC offset<input name="offset" value="+03:00"></label></details>'+fieldInput('confirm','Type SEND to confirm','','text','required autocomplete="off"'),'Send wave '+w.num)}</details>`:'';
       return `<tr><td><b>Wave ${w.num}</b><small>${display(w.title)}</small><small>${created(w.created)}</small></td>${listAccess?`<td class="namecell">${escape(!w.source?'All sources':!mask?w.source:get('SELECT labels FROM wave_labels WHERE campaign=? AND num=?',c.id,w.num)?.labels||'Historical selection')}<small>${escape(w.ordering)}</small></td>`:''}<td class="num">${w.audience}</td><td class="num">${w.pending}</td><td class="num">${w.accepted}</td><td class="num">${w.delivered}</td><td class="num">${w.issues}</td><td>${action||(!w.pending?badge(w.audience?'Closed':'Moved'):'')}</td></tr>`;
     }).join('');
     const composer=enabled&&!running&&!listAccess
       ? '<section class="wave-new"><h2>New wave</h2>'+post('queue-wave',key+hidden('previous',last.token)+countOnly,'Queue wave '+(last.num+1),'count-only')+'</section>'
       : enabled&&!running?`<section class="wave-new"><form method="get"><input type="hidden" name="tab" value="campaigns"><input type="hidden" name="settings" value="${c.id}">${listPicker(mask,query.getAll("source"))}<button>Apply lists and preview</button></form><div class="heading"><h2>New wave</h2>${badge('Wave '+(last.num+1))}</div>
       ${post('queue-wave',key+hidden('previous',last.token)+hidden('expected',groups[0].fresh)+
       query.getAll('source').map(n=>hidden('source',mask?listId(n):n)).join('') +batchFields+'<b>Applied lists · '+escape((mask?query.getAll('source').map(listAlias).join(' + '):selection(query).source)||'All')+'</b><select hidden id="preview-counts">'+sourceOptions(groups.slice(0,1))+'</select>'+
       '<div class="pair"><label>Import order<select name="order"><option value="oldest">Oldest first</option><option value="newest">Newest first</option></select></label>'+
       fieldInput('audience','Recipient limit',0,'number','min="0" required')+'</div>'+
       '<small>Use 0 for everyone eligible in the selected source.</small>'+
       (groups[0].movable?'<label class="move"><input type="checkbox" name="move_pending"> Include pending contacts from earlier waves<small>Selected contacts move to this wave and leave the original queue. Only untouched numbers can move.</small></label>':'')+
       '<small>Queue first, then confirm sending in Wave history.</small>','Queue wave '+(last.num+1),'wave-form')}
     </section>
     <section class="wave-review"><h2>Audience preview</h2><div aria-live="polite"><strong id="wave-size">${groups[0].fresh}</strong><p>contacts in this wave</p>
     <div class="breakdown"><span>Already attempted</span><b id="wave-used"></b><span>Opted out</span><b id="wave-blocked"></b><span>Pending in earlier waves</span><b id="wave-pending"></b><span>Available before limit</span><b id="wave-available"></b></div>
     <p id="wave-empty" class="notice" hidden>No new contacts match. Change the source, include untouched pending contacts if available, or ask the owner to import more opted-in contacts.</p></div>
     <p class="hint">Each phone number can receive this campaign once. Even failed or uncertain attempts stay excluded.</p></section>`:'';
     return heading('Campaign settings',back+link(here,'Refresh'))+
       `<div class="campaign-title"><h2>${display(c.label)}</h2><small>${display(c.template)} · ${escape(c.lang)} · ${c.audience} unique recipients</small></div>`+
       (()=>{
         const replies=buttonsFor(c.composition?draftById(c.composition):null);
         if(!replies.some(b=>b.type==='QUICK_REPLY'))return '';
         const summary=all(`SELECT e.slot,count(*) taps,sum(e.state='accepted') accepted,
           sum(e.state IN ('blocked','uncertain')) review,sum(e.state IN ('pending','sending')) pending
           FROM button_sends s JOIN button_events e ON e.origin=s.mid WHERE s.cid=? GROUP BY e.slot`,c.id);
         const rows=replies.map((b,i)=>{
           if(b.type!=='QUICK_REPLY')return '';
           const r=summary.find(x=>x.slot===i);
           return `<tr><td dir="auto">${display(b.text)}</td><td>${r?.taps||0}</td><td>${r?.accepted||0}</td><td>${r?.pending||0}</td><td>${r?.review||0}</td></tr>`;
         }).join('');
         return '<section><h2>Quick reply activity</h2><small>Actions '+(get('SELECT enabled FROM button_plans WHERE cid=?',c.id)?.enabled?'on':'off')+' · One tap per button per sent message. Website visits and calls are not counted.</small><div class="scroll"><table><thead><tr><th>Button</th><th>Taps</th><th>Replies accepted</th><th>Waiting</th><th>Blocked or uncertain</th></tr></thead><tbody>'+rows+'</tbody></table></div></section>';
       })()+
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
     const send=!running&&!c.demo&&c.pending&&c.latestWave===1&&can('batch')?`<details><summary>Send batch</summary>${post('batch',key+hidden('wave',1)+hidden('wave_token',c.token)+fieldInput('size','Batch size',Math.min(20,c.pending),'number','min="1" max="1000" required')+'<details><summary>Schedule instead of sending now</summary><small>Leave time blank to send now. Keep this session valid and this client selected. Runs over an hour late pause.</small><label>Local time<input name="local_time" type="datetime-local"></label><label>Time zone<input name="time_zone" value="Asia/Baghdad"></label><label>UTC offset<input name="offset" value="+03:00"></label></details>'+fieldInput('confirm','Type SEND to confirm','','text','required'),'Send batch')}</details>`:'';
     const del=!running&&can('delete-campaign')?`<details class="delete"><summary>Delete</summary><p>${c.demo?'Remove the demo and its chats?':'Remove this campaign and its queue? Live chats will be kept.'}</p>${post('delete-campaign',key+hidden('confirm','delete'),'Confirm delete','danger')}</details>`:'';
     return `<tr data-stats="${escape(JSON.stringify({id:c.id,day:c.created?new Date(c.created).toISOString().slice(0,10):'',sent:c.sent||0,received:c.received||0,opened:c.opened||0,answered:c.answered||0,issues:c.issues||0,audience:c.audience||0}))}" data-name="${display(c.label)}" data-href="${url}"><td><a class="rowlink" href="${url}">${display(c.label)}</a> ${c.demo?badge('Demo'):''}<small>${display(c.template)} · ${c.audience||0} recipients${c.latestWave>1?' · '+c.latestWave+' waves':''}</small><small>${created(c.created)}</small>${details.length?'<small>'+details.join(' · ')+'</small>':''}</td>
     ${['sent','received','opened','answered'].map(k=>'<td class="num">'+(c[k]||0)+'</td>').join('')}
     <td><div class="actions">${(can('export')?link('/report?profile='+id+'&amp;id='+c.id,'CSV'):'')+settingsLink+send+del}</div></td></tr>`;
   }).join('');
   content=heading('Campaigns',addDemo+link('/?tab=campaigns','Refresh'))+`<section><div class="heading"><h2>Campaign history</h2><div class="actions">${search('campaigns')+badge(campaigns.length+(campaigns.length===1?' campaign':' campaigns'))}</div></div><p role="status" id="no-match" hidden>No matching campaigns.</p>
   ${rows?`<details id="reports"><summary>Compare campaigns and export</summary>
    <p>Created dates · UTC · Last loaded ${created(Date.now())}. Totals count campaign entries, so the same person can appear in different campaigns.</p>
    <div class="pair"><label>From<input type="date" id="from"></label><label>Through<input type="date" id="until"></label></div>
    <label>Compare · leave unselected for all<select id="compare" multiple>${campaigns.map(c=>'<option value="'+c.id+'">'+display(c.label)+'</option>').join('')}</select></label>
    <p id="summary-report" role="status"></p><small>Sent by campaign creation date · latest 30 matches. Issues include uncertain and rejected attempts. Reply rate uses the full campaign audience.</small>
    <div id="trend"></div>${can('summary')?'<div class="actions"><button id="summary-csv">Summary CSV</button><button id="summary-print">Print / Save PDF</button></div>':''}</details><div class="scroll"><table><thead><tr><th>Campaign</th><th>Sent</th><th>Received</th><th>Read</th><th>Answered</th><th>Actions</th></tr></thead><tbody>${rows}</tbody></table></div>`:empty('No campaigns yet. Create one below or try the demo.')}
   <p class="hint">Open a campaign to view its chats. Received counts deliveries. Answered counts unique recipients who replied. Live totals use WhatsApp receipts.</p></section>
   <div class="grid">${can('create')?`<section><div class="heading"><h2>New campaign</h2>${listAccess?badge(eligible+' eligible'):''}</div>${post('create',fieldInput('label','Campaign name','','text','required maxlength="100" placeholder="Weekend offer"')+approved+(listAccess?(automaticActions&&can('reply')?'<label hidden class="auto-choice"><input type="checkbox" name="button_actions"> Enable saved quick reply actions for this campaign<small>Can send a reply and apply an owner-defined tag once per button per message. Requires a valid sending session and available budget.</small></label>':'')+'<details><summary>One follow-up campaign</summary><label>Delivered without a reply<select name="parent"><option value="">Regular campaign</option>'+campaigns.filter(c=>!c.demo).map(c=>'<option value="'+c.id+'">'+display(c.label)+'</option>').join('')+'</select></label><label><input type="checkbox" name="reminder"> Confirm one reminder within 24 hours. Requires an approved template and owner approval before sending.</label></details>'+listPicker(mask)+'<details><summary>Exclude lists or filter by tag</summary>'+listPicker(mask).replaceAll('name="source"','name="exclude"').replace('Customer lists','Excluded lists').replace('Leave empty for all lists.','Leave empty for no exclusions.')+fieldInput('tag','Segment tag')+'</details>'+fieldInput('audience','Recipients · use 0 for all eligible contacts','0','number','min="0" required')+batchFields+'<p id="batch-preview" aria-live="polite"></p><h3>Review audience</h3><button type="button" id="rehearse">Rehearse without queuing</button><p class="notice" id="campaign-plan" role="status"></p><small>Creating a campaign queues contacts. Review the queue before sending. Schedule a confirmed batch in Wave history. Follow-ups stop on reply or opt-out.</small>':countOnly),'Create campaign',listAccess?'':'count-only')}</section>`:''}
</div><section><div class="heading"><h2>Audience batches</h2>${badge(batches.length+' batches')}</div>
   ${batches.length?`<div class="scroll"><table><thead><tr><th>Batch</th><th>Created</th><th>Recipients</th><th>Accepted</th><th>Delivered</th><th>Campaign</th><th>Created by</th></tr></thead>
   <tbody>${batches.map(b=>`<tr><td><b dir="auto">${display(b.title||'Batch '+b.num)}</b><small>Wave ${b.num}</small></td><td>${created(b.created)}</td><td>${b.audience}</td><td>${b.accepted}</td><td>${b.delivered}</td><td><a href="/?tab=campaigns&amp;settings=${b.campaign}">${display(b.label)}</a></td><td>${escape(b.author||'—')}</td></tr>`).join('')}</tbody></table></div>`:empty('Create a campaign to queue your first batch.')}</section>`;
 }else if(tab==='templates'){
   const d=query.get('edit')?draftById(Number(query.get('edit'))):null,edit=d?.status==='DRAFT'?d:null;
   const opts=get('SELECT * FROM template_options WHERE draft=?',edit?.id||0);
   const buttonRow=(b={},index=0)=>`<div class="button-row">
     <div class="pair"><label>Action<select name="button_type"><option value="QUICK_REPLY">Quick reply</option><option value="URL"${b.type==='URL'?' selected':''}>Website</option><option value="PHONE_NUMBER"${b.type==='PHONE_NUMBER'?' selected':''}>Phone call</option></select></label>
     ${fieldInput('button_label','Label',b.text,'text','dir="auto" required maxlength="25" placeholder="احجز الآن"')}</div>
     <div class="url" hidden><label>Website address<input dir="ltr" name="button_url" value="${display(b.url)}" placeholder="https://example.com/offers/{{1}}"></label>
     <small>Use a fixed link or end with /{{1}} or ={{1}}. Set the suffix when creating the campaign.</small>
     <label hidden>Example link for review<input dir="ltr" name="button_sample" value="${display(b.example?.[0])}" placeholder="https://example.com/offers/summer"></label></div>
     <label hidden>Business number with country code<input type="tel" dir="ltr" name="button_phone" value="${display(b.phone_number)}" placeholder="+964…"></label>
     <div class="quick"><label>Automatic response · optional<textarea rows="2" dir="auto" name="button_response" maxlength="1024" placeholder="أهلاً بك، سنتواصل معك لتأكيد الحجز">${display(b.response)}</textarea></label>
     <label>Reply image or price list · JPEG or PNG<input type="file" accept="image/jpeg,image/png" class="reply-file"></label>
     <input type="hidden" name="button_image"><input type="hidden" name="button_saved" value="${b.picture?index:''}">
     <button type="button" class="clear-picture quiet" ${b.picture?'':'hidden'}>Remove reply image</button>
     ${mask?hidden('button_tag',''):fieldInput('button_tag','Contact tag · only if untagged',b.tag,'text','dir="auto" maxlength="40"')}
     <small>Leave empty for manual handling. Responses stay in BlackSwan until a customer taps. Enable actions when creating a campaign.</small></div>
     <button class="remove quiet" type="button">Remove button</button></div>`;
   const form=post('save-draft',hidden('draft_id',edit?.id||'')+hidden('draft_revision',opts?.revision??0)+`
   <div class="pair">${fieldInput('template','Template name',edit?.name,'text','required placeholder="weekend_offer" pattern="[a-z0-9_]+"')+fieldInput('lang','Language code',edit?.lang||'ar','text','required')}</div>
   <label>Message<textarea id="compose-body" dir="auto" name="body" maxlength="1024" required placeholder="Write a message for your customers…">${display(edit?.body)}</textarea></label>
   <label>Header image · PNG or JPEG up to 5 MB<input type="file" id="compose-file" accept="image/png,image/jpeg"></label><input id="compose-image" type="hidden" name="image">
   ${edit?.image?'<label><input id="remove-image" type="checkbox" name="remove_image"> Remove saved image</label>':''}
   <details id="preview-options"><summary>Variables and footer</summary><small>Use {{1}}, {{2}} in order. Campaign values are set separately.</small><label>Sample values · one per numbered placeholder<textarea id="samples" name="samples" dir="auto" placeholder="Sam">${display(JSON.parse(opts?.samples||'[]').join('\n'))}</textarea></label><label>Footer<input id="footer-text" name="footer" value="${display(opts?.footer)}" maxlength="60" dir="auto"></label></details>
   <fieldset><legend>Buttons</legend><p>Quick replies arrive in Chats. Your team replies manually. Saved automatic responses, images and tags are inactive.</p><small>Up to 10 buttons · 2 websites · 1 call · 1 MB total for reply images. Keep quick replies together.</small>
   <template id="button-template">${buttonRow()}</template><div id="buttons">${buttonsFor(edit).map(buttonRow).join('')}</div><div id="button-tools"><button type="button" id="add-button" data-kind="QUICK_REPLY">↩ Quick reply</button><button type="button" data-kind="URL">↗ Website</button><button type="button" data-kind="PHONE_NUMBER">☎ Phone call</button></div></fieldset><button type="submit" name="intent" value="save">Save draft only</button><p class="notice" id="compose-review" role="status"></p>${edit?link('/?tab=templates','Cancel edit'):''}`,'Submit to Meta');
   const rows=drafts.map(t=>{
     const key=hidden('draft_id',t.id)+hidden('draft_revision',get('SELECT revision FROM template_options WHERE draft=?',t.id)?.revision??0);
     const tone=t.status==='APPROVED'?'ok':['REJECTED','DISABLED'].includes(t.status)?'bad':'';
     return `<tr data-name="${display(t.name)}"><td class="namecell">${display(t.name)}<small>${escape(t.lang)}</small></td><td>${created(t.created)}</td><td><span class="pill ${tone}" data-status="${escape(t.status)}" data-id="${t.id}">${escape(statusName(t.status))}</span><small>Revision ${get('SELECT revision FROM template_options WHERE draft=?',t.id)?.revision??'—'} ${t.status==='REJECTED'?display(get('SELECT reason FROM template_options WHERE draft=?',t.id)?.reason):''}</small></td><td><div class="actions">${t.status==='DRAFT'?link('/?tab=templates&amp;edit='+t.id,'Edit')+post('submit-draft',key,'Submit to Meta'):post('refresh-draft',key,'Refresh status','quiet')}</div></td></tr>`;
   }).join('');
   content=heading('Templates',edit?link('/?tab=templates','New template'):'')+`<div class="composer"><section><h2>${edit?'Edit template':'Create template'}</h2><p>Submit directly to Meta for marketing template review.</p>${form}</section>
   <section class="preview"><h2>WhatsApp preview</h2><div class="bubble out"><img id="preview-image" hidden data-saved="${edit?.image?'/draft-image?profile='+id+'&amp;id='+edit.id:''}" alt="Message header"><div id="preview-text" dir="auto"></div><small id="footer-preview" dir="auto"></small><div id="preview-buttons"></div></div><small>Preview only · Tap a quick reply above to rehearse it.</small><div id="tap-preview" dir="auto" role="status"></div></section></div>
   <section><div class="heading"><h2>Templates · newest first</h2><small id="review-state" role="status">Status at page load · Refresh before use</small>${search('templates')}</div><p role="status" id="no-match" hidden>No matching templates.</p>${rows?'<div class="scroll"><table><thead><tr><th>Template</th><th>Created</th><th>Meta status</th><th>Actions</th></tr></thead><tbody>'+rows+'</tbody></table></div>':empty('Create your first template above.')}</section>`;
 }else if(tab==='settings'){
   const fields=[['version','Graph API version',profile.version,'text','required placeholder="vXX.0"'],['sender','Phone number ID',profile.sender,'text','required'],['waba','WhatsApp Business Account ID',profile.waba],['app_id','Meta app ID',profile.app_id],['limit','24-hour campaign attempt limit',profile.attempt_limit??250,'number','required min="1" max="100000"'],['inbox_url','External inbox URL',profile.inbox_url,'url']].map(args=>fieldInput(...args)).join('');
   const launch=can('import')&&services.launchState?services.launchState():null;
   const readiness=launch?'<section id="launch-readiness"><div class="heading"><h2>Before your first send</h2>'+badge(launch.hosted?'Hosted checks':'Local checks only')+'</div>'+
    '<p>Configuration for '+escape(profile.name)+'. This page never contacts Meta or sends a message.</p>'+
    [
     [launch.hosted,'Hosted server','Use the approved team server for live work.'],
     [!!(config?.sender&&config?.token&&config.version),'Sender and credentials stored','Configure the sender after approval.'],
     [!!profile.waba,'WhatsApp Business Account ID stored','Enter the account ID to manage templates.'],
     [!!profile.app_id,'Image upload setup','App ID required for image headers only.'],
     [launch.hooks,'Webhook settings present','Have the server owner configure and verify callbacks.'],
     [!!options,'Locally approved template on this account','Refresh approval before use. Manual templates are not counted.'],
     [eligible>0,'Contacts outside suppression','Import a consented list before queuing.'],
     [services.limit('rate')>0,'Attempt cost estimate set','Set an estimated cost and confirm spend limits.'],
     [!launch.paused,'Owner sending controls open','Owner pause or maintenance is active.'],
     [launch.heartbeat&&Date.now()-launch.heartbeat<60000,'Scheduler active','Refresh after a minute or check the worker.']
    ].map(([ok,label,help])=>'<article>'+badge(ok?'OK':'Review')+' '+escape(label)+(ok?'':'<small>'+escape(help)+'</small>')+'</article>').join('')+
    '<p>'+eligible+' unsuppressed · '+stopped+' opted out. Verify consent records, including legacy imports.</p>'+
    '<p>Received STOP, UNSUBSCRIBE, OPT OUT, إلغاء الاشتراك, إلغاء اشتراك, إيقاف الرسائل or توقف commands block future messages for this client. Review other requests manually. Messages already in transit cannot be recalled.</p>'+
    '<small>Local evidence only. Partner approval, credentials, provider access, inbound delivery and billing require separate verification. Start with an authorized test recipient.</small></section>':'';
   content=heading('Settings')+readiness+`   ${can('import')?`<section><div class="heading"><h2>Import contacts</h2><a class="btn" id="contact-export" href="/contacts.csv?profile=${id}">Export contacts</a>${badge(stopped+' opted out')}</div>${post('import','<label>Phone column<select id="phone-column" name="phone_column"><option>A</option><option>B</option><option>C</option><option>D</option><option>E</option><option>F</option><option>G</option><option>H</option><option>I</option><option>J</option><option>K</option><option>L</option><option>M</option><option>N</option><option>O</option><option>P</option><option>Q</option><option>R</option><option>S</option><option>T</option><option>U</option><option>V</option><option>W</option><option>X</option><option>Y</option><option>Z</option></select></label><label><input type="checkbox" id="include-name"> Include name from B (A if phone is elsewhere)</label><label>CSV or Excel · Sheet1<input id="csv" type="file" accept=".csv,.xlsx,text/csv"></label><label>Iraqi mobile numbers · one per line<textarea id="phones" name="phones" required placeholder="07XXXXXXXXX"></textarea></label>'+'<input type="hidden" id="list-file" name="filename"><label>Notes (optional)<textarea name="notes" maxlength="500"></textarea></label><label><input type="checkbox" name="consent" required> I confirm documented consent for every contact</label>','Import contacts')}<p><button type="button" id="preflight">Check with server</button><output id="preflight-result"></output> Only import contacts with documented consent. Importing never restores opt-outs. Choose the phone column before selecting a file. Excel uses Sheet1. Verify local numbers before submitting.</p>
   <button type="button" id="check-existing">Check against client contacts</button><p class="notice" role="status" id="import-review"></p>
   <details id="contact-search" hidden><summary>Find a contact in the last comparison</summary><small>Original source only. Refresh the comparison before using these results. No opt-out on file does not establish consent.</small>
   <div class="pair"><label>Phone or original source<input type="search" autocomplete="off" id="contact-term"></label><label>Status<select id="contact-state"><option value="">All contacts</option><option value="yes">Opted out</option><option value="no">No opt-out on file</option></select></label></div>
   <output id="contact-count"></output><div id="contact-matches"></div></details>
   <h3>Customer lists</h3><label>Find lists or notes<input type="search" data-filter="#client-lists article"></label><output></output><div id="client-lists">${db.prepare('SELECT l.*,count(m.phone) n FROM customer_lists l JOIN members m ON l.name=m.name GROUP BY l.name ORDER BY created DESC').all().map(l=>'<article><b>'+escape(l.name)+'</b> · '+l.n+'<small>'+escape(l.notes)+'</small></article>').join('')}</div></section>`:''}<div class="grid"><div>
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
   const assignment=can('manage-chat')&&['mine','assigned','free'].includes(query.get('assignment'))?query.get('assignment'):'';
   const scope=base+(assignment?'&amp;assignment='+assignment:'');
   const filter=scope+'&amp;state='+mode;
   let threads=cid&&!camp?[]:db.prepare(`SELECT m.phone,m.sender,EXISTS(SELECT 1 FROM suppressed s WHERE s.phone=m.phone) blocked,min(seq) thread,coalesce((SELECT display FROM contact_names WHERE phone=m.phone),max(contact)) name,max(stamp) recent,sum(outgoing=0 AND seen=0) unread,max(demo) demo,
    max(CASE WHEN outgoing=0 THEN stamp END) incoming,
    max(CASE WHEN outgoing=1 AND direct=1 THEN stamp END) answered
    FROM messages m WHERE (?=0 OR EXISTS(SELECT 1 FROM messages x WHERE x.campaign=? AND x.phone=m.phone AND x.sender=m.sender))
    GROUP BY m.phone,m.sender ORDER BY recent DESC,thread DESC`).all(cid,cid);
   const unanswered=c=>c.incoming!=null&&(c.answered==null||c.incoming>c.answered);
   if(can('manage-chat')&&assignment){
    const assigned=new Map(all('SELECT * FROM threads').map(t=>[t.thread,t.assignee]));
    threads=threads.filter(t=>assignment==='mine'?assigned.get(t.thread)===session.user.id:assignment==='assigned'?assigned.get(t.thread):!assigned.get(t.thread));
   }
   const minutes=get('SELECT minutes FROM alert_policies WHERE actor=?',session.user.id)?.minutes||0;
   const overdue=minutes?threads.filter(t=>!t.demo&&!t.blocked&&unanswered(t)&&t.incoming<=Date.now()-minutes*60000):[];
   const notices=overdue.slice(0,100).map(t=>{
    const event=get('SELECT seq FROM messages WHERE phone=? AND sender=? AND outgoing=0 ORDER BY stamp DESC,seq DESC LIMIT 1',t.phone,t.sender);
    const state=get('SELECT state FROM inbox_notices WHERE actor=? AND seq=?',session.user.id,event.seq)?.state;
    if(state==='dismissed')return '';
    return '<article><a href="/?tab=conversations&thread='+t.thread+'">Unanswered · '+Math.floor((Date.now()-t.incoming)/60000)+' min</a>'+
    (state==='read'?' · Read':post('notice-state',hidden('seq',event.seq)+hidden('state','read'),'Mark read'))+post('notice-state',hidden('seq',event.seq)+hidden('state','dismissed'),'Dismiss')+'</article>';
   }).join('');
   const groups={all:threads,read:threads.filter(c=>!c.unread),unread:threads.filter(c=>c.unread),unanswered:threads.filter(unanswered)};
   const chats=groups[mode];
   const segments='<div class="segments" aria-label="Chat filters">'+Object.entries(groups).map(([k,v])=>`<a href="/?tab=conversations${scope}&amp;state=${k}" ${k===mode?'aria-current="page"':''}>${k[0].toUpperCase()+k.slice(1)} · ${v.length}</a>`).join('')+'</div>';
   const current=chats.find(c=>c.thread===Number(query.get('thread')))||chats[0];
   const shown=c=>services.maskPhones(session)?'•••• · Chat '+c.thread:'+'+c.phone;
   const name=c=>escape((mask?String(c.name||'').replace(/[\p{N}\p{Cf}]/gu,'').trim():c.name)||shown(c));
   const list=chats.map(c=>`<a class="thread" data-since="${unanswered(c)?c.incoming:0}" href="/?tab=conversations${filter}&amp;thread=${c.thread}" ${c===current?'aria-current="page"':''}><b>${name(c)}</b>${c.unread?badge(c.unread+' new'):''}<small>${c.demo?'Demo':c.name?escape(shown(c)):'WhatsApp'}</small>${unanswered(c)?'<em>Unanswered</em>':''}</a>`).join('');
   let chat='';
   if(current){
     const messages=db.prepare(`SELECT m.*,r.stage,r.failed,c.label,c.composition,a.kind FROM messages m LEFT JOIN attachments a ON a.mid=m.mid LEFT JOIN receipts r ON r.mid=m.mid LEFT JOIN campaigns c ON c.id=m.campaign WHERE m.phone=? AND m.sender=? ORDER BY m.stamp,m.seq`).all(current.phone,current.sender);
     const bubbles=messages.map(m=>{
       const state=m.outgoing?(m.failed?'Failed':(['Accepted','Sent','Received','Read'][m.stage||0])):'';
       const url='/chat-media?profile='+id+'&amp;seq='+m.seq;
       const media=mask&&(m.kind||m.composition&&m.outgoing&&!m.direct&&m.body.startsWith('[Image]'))?'<small>Media withheld for recipient privacy</small>':['image','sticker'].includes(m.kind)?'<a href="'+url+'" target="_blank" rel="noopener"><img loading="lazy" src="'+url+'" alt="View image"></a>':
        ['audio','video'].includes(m.kind)?'<'+m.kind+' controls preload="none" src="'+url+'"></'+m.kind+'>':
        m.kind?'<a href="'+url+'" download>Download attachment</a>':
        m.composition&&m.outgoing&&!m.direct&&m.body.startsWith('[Image]')?'<img loading="lazy" src="/sent-image?profile='+id+'&amp;seq='+m.seq+'" alt="Template image">':'';
       const bubble=`<div data-seq="${m.seq}" class="bubble ${m.outgoing?'out':''}">${m.label&&!m.direct&&m.outgoing?'<small>'+display(m.label)+'</small>':''}${media}<div dir="auto">${mask?escape(chatText(m.body,current.phone)):escape(m.body)}</div><small>${new Date(m.stamp).toISOString().slice(0,16).replace('T',' ')} UTC ${state}</small></div>`;
       if(delta){
         const seq=String(m.seq),hash=digest(bubble);
         delta.hashes.set(seq,hash);
         if(delta.before?.get(seq)===hash)return '';
       }
       return bubble;
     }).join('');
     const key=hidden('thread',current.thread)+hidden('campaign',cid||0)+hidden('state',mode)+hidden('assignment',assignment);
     const incoming=messages.filter(m=>!m.outgoing).at(-1);
     chat=`<div class="pane" data-thread="${current.thread}"><div class="heading"><h2>${name(current)}</h2>${current.unread?post('seen',key+hidden('read_through',messages.reduce((n,m)=>m.outgoing?n:Math.max(n,m.seq),0)),'Mark as read','quiet'):''}</div>
     ${can('manage-chat')?teamPanel(current.thread,messages.reduce((n,m)=>Math.max(n,m.seq),0)):''}
     <div class="log">${bubbles}</div>
     ${current.demo?'<p class="hint">Demo chat · replies stay on this device or team server.</p>':''}
     ${current.blocked&&!current.demo?'<p class="notice">Opted out · replies and campaigns blocked.</p>':incoming&&can('reply')?(current.demo||Date.now()-incoming.stamp<86400000?post('reply',key+hidden('thread_revision',threadState(current.thread).revision)+hidden('last_seq',messages.reduce((n,m)=>Math.max(n,m.seq),0))+'<input dir="auto" autocomplete="off" aria-label="Reply" name="reply" required maxlength="4096" placeholder="Write a reply…">',current.demo?'Reply in demo':'Send reply','reply'):'<small>The reply window has closed.</small>'):''}</div>`;
   }
   content=heading('WhatsApp chats',(cid?link('/?tab=conversations','All chats'):'')+link('/?tab=conversations'+filter+(current?'&amp;thread='+current.thread:''),'Refresh')+(!mask&&profile.inbox_url?'<a class="btn" target="_blank" rel="noopener noreferrer" href="'+escape(profile.inbox_url)+'">External inbox ↗</a>':''))+
   (camp?`<p class="notice">${display(camp.label)} · ${chats.length} chats · Showing the full recorded thread for each recipient.</p>`:'')+
   '<details><summary>Saved unanswered alerts · '+(minutes?minutes+' min':'Off')+'</summary>'+post('alert-policy','<label>Across my devices<select name="minutes">'+[0,15,60,240].map(m=>'<option value="'+m+'" '+(m===minutes?'selected':'')+'>'+(m?m+' min':'Off')+'</option>').join('')+'</select></label>','Save threshold')+notices+'</details>'+
   (can('manage-chat')?'<p>'+['','mine','assigned','free'].map((a,i)=>'<a href="/?tab=conversations'+base+'&amp;state='+mode+(a?'&amp;assignment='+a:'')+'" '+(a===assignment?'aria-current="page"':'')+'>'+['All assignments','Mine','Assigned','Unassigned'][i]+'</a>').join(' · ')+'</p>':'')+`<div id="live-inbox" data-profile="${escape(id)}">`+segments+(list?`<div class="actions"><label>Unanswered alert<select id="chat-age"><option value="">Off</option><option value="15">15 minutes</option><option value="60">1 hour</option><option value="240">4 hours</option></select></label><output id="overdue"></output></div><small id="chat-status" role="status">Unsaved edits clear on refresh. Save a private draft in the team workspace when available.</small><section class="inbox" data-profile="${escape(id)}"><div class="threads"><input id="find-chat" aria-label="Find a chat" placeholder="Find a chat…" type="search">${list}</div>${chat}</section>`:empty(mode!=='all'?'No '+mode+' chats.':cid?'No recorded chats for this campaign.':'No messages recorded yet.'))+'</div><small id="sync-note" role="status"></small>'+
   (can('suppress')?'<section><details><summary>Manage opt-outs</summary>'+post('suppress','<label>One phone number per line<textarea name="phones" required></textarea></label>','Block future sends')+'</details></section>':'');
 }
 if(tab==='campaigns'&&!query.has('settings')){
  const params=new URLSearchParams(query);params.set('profile',id);
  const summary=metrics(query);
  content+='<section><details><summary>Server totals · excluding demos</summary><form>'+hidden('tab','campaigns')+fieldInput('from','From UTC',query.get('from'),'date')+fieldInput('until','Before UTC',query.get('until'),'date')+
  '<label>Campaigns<select name="campaign_ids" multiple>'+all('SELECT id,label FROM campaigns WHERE demo=0 ORDER BY created DESC').map(c=>'<option value="'+c.id+'" '+(query.getAll('campaign_ids').includes(String(c.id))?'selected':'')+'>'+display(c.label)+'</option>').join('')+'</select></label><button>Calculate</button></form><p>Campaign creation dates. Read % of deliveries. Response % of audience entries. Cost uses the current estimate per attempt.</p>'+
  Object.entries(summary).map(([k,v])=>'<p>'+escape(k.replaceAll('_',' '))+' · '+(v??'Unavailable')+'</p>').join('')+
  (can('summary')?'<a href="/summary.csv?'+escape(params.toString())+'">Download totals CSV</a> · <a href="/summary.pdf?'+escape(params.toString())+'">Download totals PDF</a>':'')+'</details></section>';
 }
 if(tab==='campaigns'&&can('batch')){
  const offset=Math.max(0,Math.min(1000000,parseInt(query.get('schedule_offset'))||0));
  const schedules=all(`SELECT s.*,c.label FROM scheduled s JOIN campaigns c ON c.id=s.cid ORDER BY state IN ('waiting','paused','running') DESC,due DESC,ref LIMIT 26 OFFSET ?`,offset);
  if(schedules.length||offset)content+='<section id="schedules"><h2>Scheduled batches</h2>'+schedules.slice(0,25).map(j=>{
   const controls=j.size>0&&['waiting','running','paused'].includes(j.state)?[j.state==='paused'?'resume':'pause','cancel']:[];
   return '<article>'+display(j.label)+' · '+escape(j.zone)+' · '+new Date(j.due).toISOString()+' · '+j.state+' · '+j.size+(j.state==='review'?' unused slots. Check wave history before any further action.':' remaining')+controls.map(op=>post('schedule-control',hidden('ref',j.ref)+hidden('revision',j.revision)+hidden('control',op),op)).join('')+'</article>';
  }).join('')+(offset?'<a href="/?tab=campaigns&schedule_offset='+Math.max(0,offset-25)+'#schedules">Previous schedules</a> ':'')+
   (schedules.length>25?'<a href="/?tab=campaigns&schedule_offset='+(offset+25)+'#schedules">More schedules</a>':'')+'</section>';
 }
 if(tab==='settings'&&can('import')){
  const term=(query.get('find')||'').slice(0,80),offset=Math.min(1000000,Math.max(0,parseInt(query.get('offset'))||0));
  const matches=all(`SELECT c.phone,n.display,t.tag,EXISTS(SELECT 1 FROM suppressed s WHERE s.phone=c.phone) blocked,
   (SELECT group_concat(name,', ') FROM members WHERE phone=c.phone) lists FROM contacts c LEFT JOIN tags t ON c.phone=t.phone LEFT JOIN contact_names n ON n.phone=c.phone
   WHERE instr(lower(n.display),lower(?)) OR instr(c.phone,?) OR instr(lower(t.tag),lower(?)) OR EXISTS(SELECT 1 FROM members m WHERE m.phone=c.phone AND instr(lower(m.name),lower(?))) ORDER BY c.phone LIMIT 51 OFFSET ?`,term,term,term,term,offset);
  content+='<section><h2>Contact directory</h2><form><input type="hidden" name="tab" value="settings"><label>Name, phone, tag or list<input name="find" value="'+escape(term)+'"></label><button>Search</button></form>'+
   matches.slice(0,50).map(x=>'<article>'+escape(x.display||'')+' '+escape(x.phone)+' · '+escape(x.lists)+(x.blocked?' · Opted out':'')+post('contact-tag',hidden('phone',x.phone)+fieldInput('tag','Segment tag',x.tag,'text','maxlength="40"'),'Save tag')+'</article>').join('')+
   (offset?'<a href="/?tab=settings&find='+encodeURIComponent(term)+'&offset='+Math.max(0,offset-50)+'">Previous 50</a> ':'')+
   (matches.length>50?'<a href="/?tab=settings&find='+encodeURIComponent(term)+'&offset='+(offset+50)+'">Next 50</a>':'')+
   '</section>';
 }
 if(tab==='settings'&&can('brand')){
  content+='<section>'+post('brand',fieldInput('accent','Client color',get('SELECT accent FROM branding')?.accent||'#216766','color'),'Save client color')+'</section>';
 }
 if(can('operation-result')&&['campaigns','settings','conversations'].includes(tab)){
  content+='<section><details id="receipts" data-scope="'+digest([services.epoch(session),id,'receipt'])+'"><summary>Check a previous request</summary>'+
   '<p>Look up your most recent queue, batch, test or reply in this tab. A request receipt does not prove delivery. Check history before retrying.</p>'+
   post('operation-result','<label>Request ID<input name="ref" autocomplete="off" pattern="[A-Za-z0-9\\-]{16,80}" required></label><output role="status"></output>','Check receipt')+'</details></section>';
 }
 const accent=get('SELECT accent FROM branding')?.accent;
 if(accent&&/^#[a-f0-9]{6}$/i.test(accent))content='<svg width="100%" height="5" aria-hidden="true"><rect width="100%" height="5" fill="'+accent+'"/></svg>'+content;
 return (running?`<p class="notice" role="status">Request in progress… <a href="/?tab=${tab}">Refresh</a></p>`:'')+(running?post('stop','','Stop after current message'):'')+content;
}

async function action(route, form, actor, token, listAccess=false) {
  const notify=msg=>services.notify(token,msg,profile.id);
  if(route==='/alert-policy'){
   const minutes=Number(field(form,'minutes'));
   if(![0,15,60,240].includes(minutes))throw Error('Invalid alert threshold.');
   run('INSERT OR REPLACE INTO alert_policies VALUES(?,?)',actor,minutes);return;
  }
  if(route==='/notice-state'){
   const seq=Number(field(form,'seq')),state=field(form,'state');
   if(!['read','dismissed'].includes(state)||!get('SELECT 1 FROM messages WHERE seq=? AND outgoing=0 AND demo=0',seq))throw Error('Refresh alerts.');
   run("INSERT INTO inbox_notices VALUES(?,?,?) ON CONFLICT(actor,seq) DO UPDATE SET state=excluded.state WHERE state!='dismissed'",actor,seq,state);return;
  }
  if(route==='/manage-chat')return transaction(()=>operation(form,actor,()=>{manage(form,actor);return {label:'Private workspace updated'}}));
  if(route==='/brand'){
   const accent=field(form,'accent');if(!/^#[a-f0-9]{6}$/i.test(accent))throw Error('Choose a color.');
   run('INSERT OR REPLACE INTO branding VALUES(1,?)',accent);return;
  }
  if(route==='/contact-tag'){
   const phone=normalize(field(form,'phone')),tag=field(form,'tag');
   if(!phone||!get('SELECT 1 FROM contacts WHERE phone=?',phone)||tag.length>40)throw Error('Refresh contacts or shorten tag.');
   run('INSERT OR REPLACE INTO tags VALUES(?,?)',phone,tag);return;
  }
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
  if(route==='/schedule-control'){
   const ref=field(form,'ref'),op=field(form,'control'),revision=Number(field(form,'revision'));
   const j=get('SELECT * FROM scheduled WHERE ref=?',ref);
   if(!j||revision!==j.revision||!['waiting','running','paused'].includes(j.state))throw Error('Schedule changed. Refresh.');
   if(j.size===0)throw Error('The last attempt is in progress. Check wave history.');
   if(op==='resume'&&j.state==='paused'&&j.size>0){
    run("UPDATE scheduled SET state='waiting',actor=?,session_ref=?,due=max(due,?),revision=revision+1 WHERE ref=?",actor,digest(token),Date.now(),ref);
   }else if(op==='pause'||op==='cancel'){
    run('UPDATE scheduled SET state=?,revision=revision+1 WHERE ref=?',op==='pause'?'paused':'cancelled',ref);
   }else throw Error('Invalid schedule action.');
   return {label:op+' '+ref};
  }
  if (route === '/stop') { stop = true; return; }
  if (route === '/import' || route === '/suppress') {
    const importing = route === '/import';
    if(importing&&form.has('phone_column')&&!/^[A-Z]$/.test(field(form,'phone_column')))throw Error('Invalid column mapping.');
    if(importing&&field(form,'consent')!=='on')throw Error('Confirm documented consent before importing.');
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
       const fingerprint=digest([base,[...new Set(contactRows(lines).map(row=>normalize(row?.[0]||'')).filter(Boolean))].sort()]);
       if(get('SELECT 1 FROM import_log WHERE fingerprint=?',fingerprint))throw Error('This list has already been imported.');
       while(db.prepare('SELECT 1 FROM customer_lists WHERE name=?').get(source))source=base+' ('+(++n)+')';
       db.prepare('INSERT INTO customer_lists VALUES(?,?,?)').run(source,notes,Date.now());
       run('INSERT INTO import_log VALUES(?,?,?,?)',fingerprint,actor,Date.now(),source);
      }
      const member=db.prepare('INSERT OR IGNORE INTO members VALUES(?,?)');
      const saveName=db.prepare('INSERT INTO contact_names VALUES(?,?) ON CONFLICT(phone) DO UPDATE SET display=excluded.display');
      for(const row of contactRows(lines)){
        if(!row)continue;
        const [a,b]=row,phone=normalize(a||'');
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
    const draft=transaction(()=>saveDraft(form,actor));
    services.audit(actor,field(form,'draft_id')?'template-edited':'template-created',id,draft.name);
    if(field(form,'intent')==='save'){notify('Draft saved without submission.');return {saved:true,label:draft.name}}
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
        checkDraftRevision(form,draft.id);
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
    if(!composition&&field(form,'params'))throw Error('Choose a saved approved template to send variable values.');
    if (!phone || db.prepare('SELECT 1 FROM suppressed WHERE phone=?').get(phone)) throw Error('Enter a valid test number outside the opt-out list.');
    running = true;
    try {
      const template = composition ? await composedTemplate(composition,templateValues(draftById(composition).body,field(form,'params')),urlValues(draftById(composition),form)) : templateFields(form);
      if(get('SELECT 1 FROM suppressed WHERE phone=?',phone)||composition&&draftById(composition)?.status!=='APPROVED')throw Error('Consent or template status changed.');
      const dispatch=reserveDispatch(actor,'test',field(form,'operation_id')||randomUUID(),()=>{
       let charge;
       operation(form,actor,()=>{
        charge=services.quota(actor,profile.id,token,null,true,'test')??true;
        return {state:'unconfirmed'};
       });
       if(!charge)throw Error('Test already requested. Check the previous outcome.');
       return charge;
      });
      let result;
      try{
       result = await send(phone,template);
       if(field(form,'operation_id'))run('UPDATE operations SET result=? WHERE actor=? AND op=?',JSON.stringify({state:result[0]}),actor,field(form,'operation_id'));
      if(result[0]==='accepted')outgoing(result[1],phone,null,templateText({composition,links:composition?urlValues(draftById(composition),form):[],template:template.name,params:field(form,'params').split(/\r?\n/)}),Date.now());
       settle(dispatch,result[0]);
      }catch(error){if(dispatch)settle(dispatch,'uncertain');throw error}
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
    const params=templateValues(draft?.body||'',field(form,'params'));
    const links=urlValues(draft,form),enabled=field(form,'button_actions')==='on';
    if(enabled&&!automaticActions)throw Error('Automatic button actions are disabled. Use manual replies.');
    if(enabled&&(!buttonsFor(draft).some(b=>b.tag||b.response||b.picture)||!services.canStillSend(actor,profile.id,'reply')))throw Error('Choose a template with actions and check reply permissions.');
    const recipientCount = transaction(() => operation(form,actor,()=>{
      const id = db.prepare('INSERT INTO campaigns(label,template,lang,sender,composition,created) VALUES (?,?,?,?,?,?)').run(label,template.name,template.language.code,config.sender,composition || null,Date.now()).lastInsertRowid;
      run('INSERT OR REPLACE INTO campaign_values VALUES(?,?)',id,JSON.stringify(params));
      if(links.length||enabled)run('INSERT INTO button_plans VALUES(?,?,?)',id,+enabled,JSON.stringify(links));
      const {source,filter}=selection(form);
      db.prepare("INSERT INTO waves VALUES(?,1,?,?,?,'Oldest first')").run(id,source,Date.now(),randomUUID());
      waveLabels(id,1,filter);
      const planned=preview(form);
      rememberBatch(form,id,1,actor);
      if(field(form,'parent')){
       if(!draft||!form.has('preview_id')||field(form,'reminder')!=='on')throw Error('Confirm one reminder with an approved template and a fresh preview.');
       run('INSERT INTO reminders VALUES(?,?,?)',id,Number(field(form,'parent')),Date.now()+86400000);
      }
      if(form.has('preview_id')&&planned.preview_id!==field(form,'preview_id'))throw Error('Audience changed. Preview again.');
      const queued=planned.selected;
      if(!listAccess)requireExact(queued,limit);
      if(queued<=services.limit('campaign')){const insert=db.prepare('INSERT INTO jobs(campaign,phone) VALUES(?,?)');for(const phone of planned.phones)insert.run(id,phone)}
      if(queued>services.limit('campaign'))throw Error('Reduce the audience to the campaign limit.');
      if (!queued) throw Error('Import eligible contacts first.');
      return queued;
    }));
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
    const request={reminder:!!get('SELECT 1 FROM reminders WHERE cid=?',campaign.id),ref:history[0].token,total:history.reduce((a,w)=>a+w.audience,0),label:campaign.label+' · Wave '+history[0].num};
    services.quota(actor,id,token,request);
    if(field(form,'local_time')){
     const {due,zone}=dueAt(form);
     transaction(()=>operation(form,actor,()=>{
      if(size>wave.pending)throw Error('Reduce the scheduled size.');
      if(get("SELECT 1 FROM scheduled WHERE cid=? AND wave=? AND state IN ('waiting','paused','running')",campaign.id,wave.num))throw Error('This wave already has an active schedule. Check scheduled batches.');
      run("INSERT INTO scheduled VALUES(?,?,?,?,?,?,?,?,'waiting',1,?,?)",randomUUID(),campaign.id,wave.num,wave.token,actor,digest(token),due,size,zone,request.ref);
      return {due};
     }));
     notify('Scheduled · '+new Date(due).toISOString());return {label:'Scheduled batch'};
    }
    if(get("SELECT 1 FROM scheduled WHERE cid=? AND wave=? AND state IN ('waiting','paused','running')",campaign.id,wave.num))throw Error('Cancel the scheduled batch first.');
    if(field(form,'operation_id')){
     let fresh=false;
     transaction(()=>operation(form,actor,()=>{fresh=true;return {state:'started',campaign:campaign.id,wave:wave.num}}));
     if(!fresh){notify('Already requested. Review wave history.');return}
    }
    void batch(campaign, wave, size, actor, notify,token,request);
  } else throw Error('Unknown action.');
}
return {
  close(){if(running)throw Error('An operation is still active.');db.close();workspaces.delete(id)},
  resolveLists,schedulePreview:dueAt,preflight,outcome(actor,op){const row=get('SELECT result FROM operations WHERE actor=? AND op=?',actor,op);return row?JSON.parse(row.result):null},metrics,workload,tick,busy:()=>running,preview(form){const {phones,...summary}=preview(form);return summary},page, action, draftById, stats, ingest, attachment,templateEvent,checkReviews,
  inboxSync(query,session){
    const v=db.prepare('SELECT total_changes() changes, (SELECT data_version FROM pragma_data_version) external').get();
    const revision=[v.changes,v.external,Math.floor(Date.now()/60000),services.epoch(session),query.get("thread"),services.maskPhones(session),services.allowed(session,'reply')].join('-');
    if(query.get('revision')===revision)return {revision};
    const scope=JSON.stringify([session.user.id,services.epoch(session),query.get('thread'),query.get('state'),query.get('assignment'),query.get('campaign'),services.maskPhones(session)]);
    const prior=syncCache.get(query.get('cursor'));
    const delta={hashes:new Map(),before:prior?.scope===scope?prior.hashes:null};
    const html=page(query,session,delta),cursor=randomUUID();
    if(syncCache.size>=8)syncCache.delete(syncCache.keys().next().value);
    if(delta.hashes.size<=10000)syncCache.set(cursor,{scope,hashes:delta.hashes});
    return {revision,html,cursor,order:delta.before?[...delta.hashes.keys()]:undefined};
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
return { async tick(){
 const jobs=registry.prepare('SELECT id FROM profiles WHERE sender IS NOT NULL').all();
 for(let i=0;i<jobs.length;i+=3)await Promise.all(jobs.slice(i,i+3).map(({id})=>workspace(id).tick()));
},workspace, activeTab, tabs, busy:()=>[...workspaces.values()].some(w=>w.busy()) };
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
  {
  const inbox=$('#live-inbox');
  document.addEventListener('input',e=>{
    if(e.target.id!=='find-chat')return;
    const term=e.target.value.trim().toLowerCase();
    document.querySelectorAll('.thread').forEach(t=>{t.hidden=!t.textContent.toLowerCase().includes(term);});
  });
  if(inbox){
    let revision='',busy=false,cursor='',refreshRead=false;
    async function syncInbox(){
      if(document.hidden||busy)return;
      busy=true;
      try{
        const q=new URLSearchParams(location.search);
        const thread=inbox.querySelector('.pane')?.dataset.thread;
        if(thread)q.set('thread',thread);
        q.set('access_epoch',$('meta[name=access-epoch]').content);
        q.set('revision',revision);q.set('cursor',cursor);
        q.set('csrf',$('meta[name="bs-csrf"]').content);
        q.set('profile_id',inbox.dataset.profile);
        const res=await fetch('/inbox-sync',{method:'POST',body:q,signal:AbortSignal.timeout(15000)});
        if(res.redirected||[401,403,409].includes(res.status)){document.body.replaceChildren();location.replace('/');return}
        if(!res.ok)throw Error();
        const data=await res.json();
        if(!data.html||thread!==inbox.querySelector('.pane')?.dataset.thread||inbox.querySelector('.pane')?.inert)return;
        $('#sync-note').textContent='';
        const fragment=document.createElement('template');
        fragment.innerHTML=data.html;
        const next=fragment.content.querySelector('#live-inbox');
        if(next?.dataset.profile!==inbox.dataset.profile)throw Error();
        const old=inbox.querySelector('.pane'),fresh=next.querySelector('.pane');
        if(!old){
          inbox.replaceChildren(...next.childNodes);
          bindInbox();
          if($('.log'))$('.log').scrollTop=$('.log').scrollHeight;
        }else if(old.dataset.thread!==fresh?.dataset.thread){
          const side=inbox.querySelector('.threads');
          inbox.querySelector('.segments').replaceWith(next.querySelector('.segments'));
          side.querySelectorAll('.thread').forEach(a=>a.remove());
          for(const a of next.querySelectorAll('.thread')){a.removeAttribute('aria-current');side.append(a)}
          $('#find-chat').dispatchEvent(new Event('input'));
          old.dataset.stale='1';
          old.querySelectorAll('form button[type=submit],form button:not([type])').forEach(b=>b.disabled=true);
          $('#sync-note').textContent='This chat left the filter. Your draft stays here. Select a listed chat to continue.';
        }else{
          if(old.dataset.stale){
            delete old.dataset.stale;
            old.querySelectorAll('form button').forEach(b=>b.disabled=false);
          }
          const log=old.querySelector('.log'),bottom=log.scrollHeight-log.scrollTop-log.clientHeight<60;
          const scroll=log.scrollTop,side=$('.threads'),top=side.scrollTop;
          const existing=new Map(Array.from(log.children,b=>[b.dataset.seq,b]));
          if(data.order){
            const changed=new Map(Array.from(fresh.querySelector('.log').children,b=>[b.dataset.seq,b]));
            const ordered=data.order.map(seq=>changed.get(seq)||existing.get(seq));
            if(ordered.some(b=>!b)){cursor='';revision='';throw Error()}
            for(const [i,b] of ordered.entries())if(log.children[i]!==b)log.insertBefore(b,log.children[i]||null);
            while(log.children.length>ordered.length)log.lastElementChild.remove();
          }else{
          for(const [index,b] of Array.from(fresh.querySelector('.log').children).entries()){
            const prev=existing.get(b.dataset.seq);
            if(!prev)log.insertBefore(b,log.children[index]||null);
            else if(!prev.isEqualNode(b))prev.replaceWith(b);
          }
          }
          log.scrollTop=bottom?log.scrollHeight:scroll;
          old.querySelector('.heading').replaceWith(fresh.querySelector('.heading'));
          const reply=old.querySelector('.reply'),incoming=fresh.querySelector('.reply');
          if(reply){
            reply.querySelector('button').disabled=!incoming;
            if(incoming){
              if(reply.elements.reply.value&&reply.elements.last_seq.value!==incoming.elements.last_seq.value){
                $('#sync-note').textContent='Conversation changed. Review the new messages and edit your draft before sending.';
                reply.querySelector('button').disabled=true;
                reply.dataset.pendingSeq=incoming.elements.last_seq.value;
                reply.elements.reply.addEventListener('input',()=>{
                  if(reply.dataset.pendingSeq&&!reply.closest('.pane[data-stale]')){
                    reply.elements.last_seq.value=reply.dataset.pendingSeq;
                    delete reply.dataset.pendingSeq;
                    reply.querySelector('button').disabled=false;
                    $('#sync-note').textContent='';
                  }
                },{once:true});
              }else reply.elements.last_seq.value=incoming.elements.last_seq.value;
            }
            else {delete reply.dataset.pendingSeq;$('#sync-note').textContent='Replies currently unavailable. Your draft is retained.';}
          }
          if(!reply&&incoming){
            old.append(incoming);
            inbox.querySelector('.inbox').dispatchEvent(new Event('reply-mounted'));
          }
          inbox.querySelector('.segments').replaceWith(next.querySelector('.segments'));
          side.querySelectorAll('.thread').forEach(a=>a.remove());
          side.append(...next.querySelectorAll('.thread'));
          $('#find-chat').dispatchEvent(new Event('input'));
          side.scrollTop=top;
        }
        revision=data.revision;cursor=data.cursor||'';
      }catch{$('#sync-note').textContent='Live updates paused. Retrying…';}
      finally{
        busy=false;
        if(refreshRead){refreshRead=false;void syncInbox()}
      }
    }
    // Keep the current draft and the exact read boundary captured by the clicked form.
    document.addEventListener('submit',async e=>{
      const form=e.target;
      if(e.defaultPrevented||form.getAttribute('action')!=='/seen'||!inbox.contains(form))return;
      e.preventDefault();
      const button=form.querySelector('button');
      if(button.disabled||form.closest('[data-stale]'))return;
      const data=new URLSearchParams(new FormData(form));data.set('inline','1');
      button.disabled=true;
      try{
        const result=await fetch('/seen',{method:'POST',body:data,signal:AbortSignal.timeout(15000)});
        if([401,403,409].includes(result.status)){document.body.replaceChildren();location.replace('/');return}
        if(result.redirected||result.status!==204)throw Error();
        if(busy)refreshRead=true;else await syncInbox();
      }catch{
        if(!form.closest('[data-stale]'))button.disabled=false;
        $('#sync-note').textContent='Read status unconfirmed. Check the next update before trying again.';
      }
    });
    setInterval(syncInbox,5000);
    document.addEventListener('visibilitychange',syncInbox);
    window.addEventListener('focus',syncInbox);
  }
  }
  document.querySelectorAll('[data-href]').forEach(row=>row.addEventListener('click',e=>{
    if(!e.target.closest('form,a,details,button,input,summary')&&!window.getSelection().toString())location.assign(row.dataset.href);
  }));
  document.querySelectorAll('[name=composition]').forEach(select=>{
    const check=()=>{
      select.form.querySelector('.manual').hidden=!!select.value;
      const choice=select.selectedOptions[0]?.dataset||{},box=select.form.querySelector('.link-fields');
      if(!box)return;
      box.replaceChildren();
      for(const name of JSON.parse(choice.links||'[]')){
        const input=document.createElement('input'),label=document.createElement('label');
        label.textContent='Link suffix · '+name;
        input.name='link_value';input.required=true;input.maxLength=256;input.placeholder='offer_123';input.dir='ltr';
        input.pattern='[a-zA-Z0-9_\\-][a-zA-Z0-9_.~\\-]{0,255}';
        label.append(input);box.append(label);
      }
      const auto=select.form.querySelector('.auto-choice');
      if(auto){auto.hidden=choice.auto!=='1';auto.querySelector('input').checked=false}
    };
    select.addEventListener('change',check);check();
  });
  if($('.log'))$('.log').scrollTop=$('.log').scrollHeight;

  $('.search')?.addEventListener('input',event=>{
    const term=event.target.value.trim().toLowerCase();
    const rows=[...document.querySelectorAll('tr[data-name]')];
    for(const row of rows)row.hidden=!row.dataset.name.toLowerCase().includes(term);
    $('#no-match').hidden=!rows.length||rows.some(row=>!row.hidden);
  });
  function bindInbox(){
  const inbox=$('.inbox');
  if(!inbox||inbox.dataset.bound)return;inbox.dataset.bound='1';
    // Drafts live only in this authenticated document. A full navigation discards them.
    const drafts=new Map(),saved=new Map();
    let serial=0,request;
    const reset=()=>{serial++;request?.abort();drafts.clear();saved.clear()};
    window.addEventListener('pagehide',reset);
    const tools=()=>{
      const reply=$('.pane .reply input[name=reply]');
      if(!reply)return;
      const thread=reply.form.elements.thread.value;
      reply.value=drafts.get(thread)??$('.pane textarea[name=draft]')?.value??'';
      for(const btn of document.querySelectorAll('.pane [data-quick]'))btn.onclick=()=>{reply.value=btn.dataset.quick;reply.oninput();reply.focus()};
      reply.oninput=()=>drafts.set(thread,reply.value);
      reply.addEventListener('input',()=>drafts.set(thread,reply.value));
      const snippets=document.createElement('details');
      snippets.innerHTML='<summary>Quick replies · this visit only</summary><label>Reusable text<textarea dir="auto" maxlength="4096"></textarea></label><button type="button">Save quick reply</button><div class="actions"></div>';
      reply.form.before(snippets);
      const field=snippets.querySelector('textarea');
      const show=()=>{
        const actions=snippets.querySelector('.actions');actions.replaceChildren();
        for(const [index,value] of saved){
          const use=document.createElement('button');use.type='button';use.textContent=value;use.dir='auto';
          use.onclick=()=>{reply.setRangeText(value,reply.selectionStart,reply.selectionEnd,'end');reply.oninput();reply.focus()};
          const del=document.createElement('button');del.textContent='Remove';del.type='button';del.onclick=()=>{saved.delete(index);show()};
          actions.append(use,del);
        }
      };
      snippets.querySelector('button').onclick=()=>{if(field.value.trim()){saved.set(crypto.randomUUID(),field.value.trim());field.value='';show()}};
      show();
    };
    tools();
    inbox.addEventListener('reply-mounted',tools);
    const status=$('#chat-status');
    const search=$('#find-chat');
    inbox.addEventListener('click',async e=>{
      const link=e.target.closest('.thread');
      if(!link||e.ctrlKey||e.shiftKey||e.metaKey||e.altKey||e.button)return;
      e.preventDefault();
      if($('.reply')?.dataset.busy)return;
      const ticket=++serial;request?.abort();request=new AbortController();
      status.textContent='Opening chat…';$('.pane').inert=true;
      try{
        const r=await fetch(link.href,{cache:'no-store',signal:request.signal});
        if(ticket!==serial)return;
        if(r.redirected||[401,403,409].includes(r.status)){reset();document.body.replaceChildren();location.replace('/');return}
        if(!r.ok)throw Error();
        const doc=new DOMParser().parseFromString(await r.text(),'text/html');
        if(ticket!==serial)return;
        const next=doc.querySelector('.inbox');
        if(doc.querySelector('meta[name=access-epoch]')?.content!==$('meta[name=access-epoch]')?.content||doc.querySelector('meta[name=bs-csrf]')?.content!==$('meta[name=bs-csrf]').content||next?.dataset.profile!==inbox.dataset.profile){
          reset();document.body.replaceChildren();location.replace('/');return;
        }
        if(next.querySelector('.thread[aria-current]')?.getAttribute('href')!==link.getAttribute('href'))throw Error();
        const pane=next.querySelector('.pane');
        $('.pane').replaceWith(pane);
        inbox.querySelector('.thread[aria-current]')?.removeAttribute('aria-current');link.setAttribute('aria-current','page');
        history.replaceState(null,'',link.href);
        const refresh=document.querySelector('main a.btn[href*="thread="]');if(refresh)refresh.href=link.href;
        tools();$('.log').scrollTop=$('.log').scrollHeight;
        status.textContent='Unsaved edits clear on refresh. Save a private draft in the team workspace when available.';
      }catch{
        if(ticket!==serial)return;
        $('.pane').inert=false;status.textContent='Chat not switched. Select it again to retry.';
      }
    });
    const alert=$('#chat-age');
    const check=()=>{
      const overdue=[...document.querySelectorAll('.thread[data-since]')].filter(t=>!t.hidden&&Number(t.dataset.since)>0&&Date.now()-Number(t.dataset.since)>=Number(alert.value)*60000);
      $('#overdue').textContent=alert.value?overdue.length+' visible chats past threshold · Refresh for new activity':'';
    };
    alert.onchange=check;search.addEventListener('input',check);setInterval(check,60000);
  }
  bindInbox();
  const reports=$('#reports');
  if(reports){
    const data=[...document.querySelectorAll('tr[data-stats]')].map(row=>({row,...JSON.parse(row.dataset.stats)}));
    const from=$('#from'),until=$('#until'),compare=$('#compare'),summary=$('#summary-report'),bars=$('#trend');
    const search=$('.search'),csv=$('#summary-csv'),print=$('#summary-print');
    let shown=[];
    const ratio=(a,b)=>b?(100*a/b).toFixed(1)+'%':'Unavailable';
    function draw(){
      const selected=[...compare.selectedOptions].map(o=>Number(o.value));
      const term=search.value.trim().toLowerCase();
      shown=data.filter(({row,id,day})=>{
        row.hidden=!row.dataset.name.toLowerCase().includes(term)||!!(from.value&&day<from.value)||!!(until.value&&(!day||day>until.value))||!!(selected.length&&!selected.includes(id));
        return !row.hidden;
      });
      const sum=k=>shown.reduce((n,c)=>n+c[k],0);
      $('#no-match').hidden=shown.length>0;
      if(csv)csv.disabled=print.disabled=!shown.length;
      bars.replaceChildren();
      summary.textContent=!shown.length?'No data for these filters.':sum('sent')+' sent · '+sum('received')+' received · '+sum('opened')+' read · '+sum('issues')+' to review · '+sum('answered')+' replies by unique recipients per campaign / '+sum('audience')+' audience entries · '+ratio(sum('answered'),sum('audience'));
      const max=Math.max(1,...shown.map(c=>c.sent));
      for(const c of shown.slice(0,30).reverse()){
        const line=document.createElement('div'),meter=document.createElement('meter');
        meter.max=max;meter.value=c.sent;meter.setAttribute('aria-label','Sent · '+c.row.dataset.name);
        line.textContent=(c.day||'Unknown date')+' · '+c.row.dataset.name+' · '+c.sent+' sent · '+ratio(c.answered,c.audience)+' reply rate ';
        line.append(meter);bars.append(line);
      }
    }
    search.addEventListener('input',draw);reports.addEventListener('input',draw);
    if(csv){
      print.onclick=()=>window.print();
      csv.onclick=()=>{
        const cell=x=>'"'+String(x).replace(/^(?=\s*[=+@\-\t\r])/,"'").replaceAll('"','""')+'"';
        const lines=shown.map(c=>[c.row.dataset.name,c.day,c.audience,c.sent,c.received,c.opened,c.answered,c.issues,ratio(c.answered,c.audience)].map(cell).join(','));
        const link=document.createElement('a');
        link.href=URL.createObjectURL(new Blob([['campaign,created_utc,audience,sent,received,read,answered,to_review,answered_per_audience',...lines].join('\r\n')],{type:'text/csv;charset=utf-8'}));
        link.download='campaign-summary.csv';link.click();setTimeout(()=>URL.revokeObjectURL(link.href),1000);
      };
    }
    draw();
  }
  const wave=$('.wave-form');
  if(wave){
    const f=wave.elements;
    function preview(){
      if(wave.dataset.stale)return;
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
    const apply=$('.wave-new form[method=get]');
    apply?.addEventListener('change',()=>{
      wave.querySelector('button').disabled=true;
      $('#wave-size').textContent='—';
      wave.dataset.stale='1';
      $('#wave-empty').hidden=false;$('#wave-empty').textContent='Apply list changes to refresh the preview before queuing.';
    });
    wave.addEventListener('input',preview);
    wave.addEventListener('change',preview);
    wave.addEventListener('submit',()=>wave.querySelector('button').disabled=true);
    preview();
  }
  async function readPhones(file,column='A',withName=false){
    if(!/^[A-Z]$/.test(column))throw Error();
    if(!/\.xlsx$/i.test(file.name)){
      if(!/\.csv$/i.test(file.name))throw Error();
      const input=await file.text();
      if(input.includes('\0'))throw Error();
      return input.split(/\r?\n/).filter(row=>row.trim()).map(row=>{
        const cells=[];let i=0;
        while(i<=row.length){
          let cell='';
          if(row[i]==='"'){
            i++;
            for(;;){
              if(i>=row.length)throw Error();
              if(row[i]==='"'){i++;if(row[i]!=='"')break;i++ ;cell+='"'}
              else cell+=row[i++];
            }
            if(i<row.length&&row[i]!==',')throw Error();
          }else{
            while(i<row.length&&row[i]!==','){if(row[i]==='"')throw Error();cell+=row[i++]}
          }
          if(cells.length>=256||/^[\s]*[=@-]/.test(cell))throw Error();
          cells.push(cell);i++;
        }
        const value=cells[column.charCodeAt(0)-65];
        if(value===undefined||/[\r\n]/.test(value))throw Error();
        if(!withName)return value;
        const name=cells[column==='A'?1:0]||'';
        return '"'+value.replaceAll('"','""')+'","'+name.replaceAll('"','""')+'"';
      }).join('\n');
    }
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
        if(docs.has(name)||u16(at+8)&1||u32(u32(at+42))!==0x04034b50)throw Error();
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
      const ref=/^([A-Z])(\d+)$/.exec(c.getAttribute('r'));
      if(!ref||ref[1]!==column&&(!withName||ref[1]!== (column==='A'?'B':'A')))continue;
      if(c.querySelector('f'))throw Error();
      const raw=c.querySelector('v')?.textContent||'';
      let phone=c.getAttribute('t')==='s'?shared[Number(raw)]:(c.querySelector('is')?.textContent||raw);
      if(ref[1]===column&&/^7\d{9}$/.test(phone))phone='0'+phone;
      if(phone&&/[\r\n]/.test(phone))throw Error();
      const row=values.get(ref[2])||['',''];
      row[ref[1]===column?0:1]=String(phone??'').replaceAll('"','""');
      values.set(ref[2],row);
    }
    return Array.from(values.values(),([a,b])=>!withName?a:'"'+a+'","'+b+'"').join('\n');
  }
  const csv=$('#csv');
  $('#include-name')?.addEventListener('change',()=>{if(csv.files.length)csv.dispatchEvent(new Event('change'))});
  $('#phone-column')?.addEventListener('change',()=>{if(csv.files.length)csv.dispatchEvent(new Event('change'))});
  csv?.addEventListener('change',async()=>{
    const file=csv.files[0],button=csv.form.querySelector('button');
    if(!file)return;
    $('#phones').value='';$('#list-file').value='';
    $('#phones').dispatchEvent(new Event('input'));
    $('#phone-column').disabled=csv.disabled=button.disabled=true;
    try{
      if(file.size>2000000)throw Error();
      const phones=await readPhones(file,$('#phone-column').value,$('#include-name').checked);
      if(!phones.trim())throw Error();
      $('#phones').value=phones;$('#list-file').value=file.name;$('#phones').dispatchEvent(new Event('input'));
    }catch{alert('Use a CSV or standard XLSX up to 2 MB with plain numbers in the selected column.')}
    finally{$('#phone-column').disabled=csv.disabled=button.disabled=false}
  });
  function contactRows(lines){
 let first=true,nameFirst=false;
 return lines.map(line=>{
   if(!line.trim())return null;
        const pair=line.trim().match(/^(?:"((?:[^"]|"")*)"|([^,;\t"]*))(?:[,;\t](?:"((?:[^"]|"")*)"|([^,;\t"]*)))?(?:[,;\t].*)?$/);
        if(!pair)return [null,""];
        let a=(pair[1]??pair[2]).replaceAll('""','"').trim(),b=(pair[3]??pair[4]??'').replaceAll('""','"').trim();
        if(first){
          first=false;
          const header=/^(?:phone(?: number)?|mobile|number|رقم الهاتف|الهاتف|الرقم|رقم)$/i;
          if(header.test(a)||(/^(?:name|الاسم|اسم)$/i.test(a)&&header.test(b))){nameFirst=!header.test(a);return null;}
        }
        if(nameFirst)[a,b]=[b,a];
        return [a,b];
 });
}
  const contacts=$('#phones');
  if(contacts){
    const form=contacts.form,summary=$('#import-review'),check=$('#check-existing');
    let known=null;
    const panel=$('#contact-search'),resultsBox=$('#contact-matches'),term=$('#contact-term'),state=$('#contact-state');
    function findContacts(){
      resultsBox.replaceChildren();panel.hidden=!known;
      if(!known)return;
      let count=0;
      const query=term.value.trim().toLowerCase(),digits=query.replace(/[\s()+-]/g,'').replace(/^(?:00964|964|0)/,'');
      for(const [phone,{source,blocked}] of known){
        if(state.value&&state.value!==(blocked?'yes':'no'))continue;
        if(query&&!source.toLowerCase().includes(query)&&!(digits&&phone.includes(digits)))continue;
        if(++count>25)continue;
        const line=document.createElement('article'),tag=document.createElement('span');
        tag.className=blocked?'pill bad':'pill';
        tag.textContent=blocked?'Opted out':'No opt-out on file';
        line.append('••• '+phone.slice(-4)+' · '+(source||'Unknown source')+' ',tag);resultsBox.append(line);
      }
      $('#contact-count').textContent=count+' matches'+(count>25?' · First 25 shown':'');
    }
    term.oninput=state.onchange=findContacts;
    window.addEventListener('pagehide',()=>{known=null;term.value='';findContacts()});
    const normalize=value=>{
      const raw=value.trim().replace(/^"(.*)"$/,'$1').replace(/[٠-٩۰-۹]/g,c=>String(c.charCodeAt(0)-(c<='٩'?1632:1776)));
      if(/^[=@-]|^(?!\+?[\d ()-]+$)/.test(raw))return 'Use a single plain phone value, no formulas or other columns.';
      const compact=raw.replace(/[\s()-]/g,'');
      if(/^(\+|00)/.test(compact)&&!/^(\+|00)964/.test(compact))return 'Unsupported international prefix. Only Iraqi mobiles are accepted.';
      if(!/^(?:\+964|00964|964|0)?7\d{9}$/.test(compact))return 'Expected 07 plus nine digits or an Iraqi country prefix.';
      return '964'+compact.slice(-10);
    };
    function review(){
      const seen=new Set(),issues=[];
      let repeats=0,invalid=0,existing=0,blocked=0,ambiguous=0;
      contactRows(contacts.value.split(/\r?\n/)).forEach((row,i)=>{
        if(!row)return;
        const line=row[0]||'',key=normalize(line);
        if(!key.startsWith('964')){invalid++;if(issues.length<5)issues.push('Row '+(i+1)+' · '+key);return}
        if(seen.has(key)){repeats++;return}
        if(known?.has(key)){
          existing++;
          if(known.get(key).blocked){blocked++;if(issues.length<5)issues.push('Row '+(i+1)+' · Opted out · remains suppressed.')}
        }
        if(/^"?[7٧۷]/.test(line.trim()))ambiguous++;
        seen.add(key);
      });
      const bytes=new Blob([contacts.value]).size;
      const details=[seen.size+' unique',repeats+' repeated',invalid+' invalid',
        known?existing+' already in this client · '+blocked+' opted out among existing contacts':'Cross-list overlap not checked'];
      if(ambiguous)details.push(ambiguous+' without prefix interpreted as Iraqi mobiles. Verify before import.');
      summary.textContent=details.join(' · ')+(issues.length?'\n'+issues.join('\n'):'');
      contacts.setCustomValidity(bytes>2000000?'Use at most 2 MB.':invalid?'Correct or remove invalid rows before importing.':!seen.size?'Add at least one phone.':'');
      if(bytes>2000000)summary.textContent='Too large · Use at most 2 MB.';
    }
    contacts.addEventListener('input',review);
    form.addEventListener('submit',e=>{review();if(!contacts.reportValidity())e.preventDefault()});
    check.onclick=async()=>{
      check.disabled=true;check.textContent='Checking…';known=null;findContacts();review();
      try{
        const r=await fetch($('#contact-export').href,{cache:'no-store'});
        if([401,403,409].includes(r.status)||r.redirected){document.body.replaceChildren();location.replace('/');return}
        if(!r.ok||!r.headers.get('content-type')?.includes('text/csv'))throw Error();
        const data=await r.text();
        if(!/^phone,(?:name,)?source,opted_out/.test(data))throw Error();
        const results=new Map();
        const rows=/^"(\d+)",(?:"(?:[^"]|"")*",)?"((?:[^"]|"")*)","(yes|no)"\r?$/gm;
        for(const match of data.matchAll(rows))results.set(match[1],{source:match[2].replaceAll('""','"'),blocked:match[3]==='yes'});
        if(!results.size&&data.trim().includes('\n'))throw Error();
        known=results;findContacts();check.textContent='Refresh client comparison';review();
      }catch{check.textContent='Comparison unavailable · Retry';review()}
      finally{check.disabled=false}
    };
    review();
  }
  const receipts=$('#receipts');
  const receiptKey=receipts?'bs-receipt:'+receipts.dataset.scope:null;
  if(receipts){
    const lookup=receipts.querySelector('form'),input=lookup.elements.ref,out=lookup.querySelector('output');
    try{input.value=sessionStorage.getItem(receiptKey)||''}catch{}
    let lookupSeq=0;
    input.addEventListener('input',()=>{lookupSeq++;out.textContent=''});
    lookup.addEventListener('submit',async e=>{
      e.preventDefault();
      const seq=++lookupSeq;
      out.textContent='Checking…';
      try{
        const body=new URLSearchParams(new FormData(lookup));
        body.set('operation_id',input.value);body.delete('ref');
        const r=await fetch('/operation-result',{method:'POST',body});
        if(r.redirected||[401,403,409].includes(r.status)){document.body.replaceChildren();location.replace('/');return}
        if(r.status===404){if(seq===lookupSeq)out.textContent='No matching receipt. Check history before retrying.';return}
        if(!r.ok)throw Error();
        const result=await r.json();
        if(seq!==lookupSeq)return;
        const states={started:'Batch requested. Check wave history.',accepted:'Accepted by provider. Delivery unverified.',rejected:'Rejected by provider.',unconfirmed:'Unconfirmed. Check the inbox before retrying.',uncertain:'Uncertain. Check the inbox before retrying.'};
        out.textContent=Number.isInteger(result)?result+' contacts queued.':Number.isFinite(result.due)?'Schedule recorded for '+new Date(result.due).toISOString()+'. Check current status.':states[result.state]||'Check history for the current status.';
      }catch{if(seq===lookupSeq)out.textContent='Receipt unavailable. No automatic retry.'}
    });
  }
  const create=$('form[action="/create"]');
  const outline=form=>{
    const f=new FormData(form),lists=f.getAll('source').map(v=>[...document.querySelectorAll('label input[name=source]')].find(el=>el.value===v)?.parentNode.textContent.trim()||v),limit=Number(f.get('audience'));
    const audience=(lists.length?lists.join(' + '):'All lists')+' · '+(limit?'Combined cap '+limit:'All eligible contacts (0)')+' · Opt-outs excluded';
    if(form===create){
      const pick=form.elements.composition;
      return [f.get('label')||'Untitled campaign',pick.value?pick.selectedOptions[0].textContent:(f.get('template')||'Manual template')+' · '+f.get('lang'),audience,'Queue only. Exact eligible selection is determined by the server.'].join('\n');
    }
    return [audience,'Preview · '+f.get('expected')+' contacts',f.has('move_pending')?'Move untouched pending recipients from prior waves.':'Leave earlier pending recipients in place.'].join('\n');
  };
  const planSummary=p=>p.unique+' unique · '+p.duplicates+' overlaps · '+p.suppressed+' suppressed · '+p.eligible+' eligible · '+p.selected+' selected'+(p.cost==null?'':' · USD '+(p.cost/100).toFixed(2)+' estimated')+(p.warnings?.length?' · '+p.warnings.join(' · '):'');
  if(create&&$('#batch-preview')){
    const live=$('#batch-preview');
    let timer,seq=0;
    function recount(){
      const ticket=++seq;
      clearTimeout(timer);
      live.textContent='Counting…';
      timer=setTimeout(async()=>{
        try{
          const res=await fetch('/audience-preview',{method:'POST',body:new URLSearchParams(new FormData(create)),signal:AbortSignal.timeout(15000)});
          if(!res.ok||res.redirected)throw Error();
          const p=await res.json();
          if(ticket===seq)live.textContent=p.selected+' selected · '+p.eligible+' available · '+(create.elements.exclude_prior.checked?p.prior:0)+' excluded from other campaigns · '+p.suppressed+' opted out';
        }catch{if(ticket===seq)live.textContent='Preview unavailable. Rehearse again.'}
      },250);
    }
    create.addEventListener('input',e=>{if(['audience','exclude_prior','source','exclude','tag','parent'].includes(e.target.name))recount()});
    recount();
    const plan=$('#campaign-plan'),rehearse=$('#rehearse');
    const review=()=>plan.textContent=outline(create);
    create.addEventListener('input',review);review();
    rehearse.onclick=async()=>{
      if(create.dataset.busy)return;
      const snapshot=()=>new URLSearchParams(new FormData(create)).toString();
      const before=snapshot();
      create.dataset.busy='1';rehearse.disabled=true;
      plan.textContent='Checking audience without queuing…';
      try{
        const r=await fetch('/audience-preview',{method:'POST',body:new URLSearchParams(before)});
        if(r.redirected||[401,403,409].includes(r.status)){document.body.replaceChildren();location.replace('/');return}
        if(!r.ok)throw Error();
        const p=await r.json();
        if(before!==snapshot())return review();
        plan.textContent='Rehearsal only · '+planSummary(p)+' · No queue or send. Checks are estimates and do not reserve funds or verify Meta access.';
      }catch{plan.textContent='Rehearsal unavailable. Nothing queued.'}
      finally{delete create.dataset.busy;rehearse.disabled=false}
    };
  }
  const preflightButton=$('#preflight');
  if(preflightButton){
   const phones=$('#phones'),out=$('#preflight-result');
   phones.addEventListener('input',()=>out.textContent='');
   preflightButton.onclick=async()=>{
    const snapshot=phones.value;out.textContent='Checking…';preflightButton.disabled=true;
    try{
     const r=await fetch('/import-preview',{method:'POST',body:new URLSearchParams(new FormData(phones.form))});
     if(r.redirected||[401,403,409].includes(r.status)){document.body.replaceChildren();location.replace('/');return}
     if(!r.ok)throw Error();
     const p=await r.json();
     if(phones.value===snapshot)out.textContent=p.valid+' valid · '+p.within_file+' repeated · '+p.existing+' existing · '+p.suppressed+' opted out · '+p.invalid+' invalid';
    }catch{out.textContent='Server comparison unavailable. Refresh and retry.'}finally{preflightButton.disabled=false}
   };
  }
  for(const batch of document.querySelectorAll('form[action="/batch"]')){
    const when=batch.elements.local_time;
    if(!when)continue;
    const status=document.createElement('p');status.setAttribute('role','status');
    const submit=batch.querySelector('button'),original=submit.textContent;
    submit.before(status);
    const redraw=()=>{
      submit.textContent=when.value?'Review schedule':original;
      status.textContent=when.value?'The server will verify the time before confirmation.':'No schedule selected. This sends immediately.';
    };
    batch.addEventListener('input',redraw);redraw();
  }
  // Guard the original POST without generating a second request or changing form data.
  document.addEventListener('submit',e=>{
    const form=e.target,route=new URL(form.action).pathname;
    if(form.closest('.pane[data-stale]')||route==='/reply'&&form.querySelector('button')?.disabled){e.preventDefault();e.stopImmediatePropagation();return}
    if(!['/create','/queue-wave','/reply','/batch','/manage-chat','/schedule-control','/import','/submit-draft','/save-draft','/test'].includes(route))return;
      const stop=()=>{e.preventDefault();e.stopImmediatePropagation()};
      if(form.dataset.busy||form.dataset.stale||!navigator.onLine){
        stop();if(!navigator.onLine)alert('Offline. Check history before trying again.');return;
      }
      let question='';
      if(route==='/batch'&&form.elements.local_time?.value&&!form.dataset.confirmed){
        stop();form.dataset.busy='1';
        const body=new URLSearchParams(new FormData(form)),status=form.querySelector('[role=status]');
        status.textContent='Checking schedule…';
        fetch('/schedule-preview',{method:'POST',body}).then(async r=>{
          if(r.redirected||[401,403,409].includes(r.status)){document.body.replaceChildren();location.replace('/');return}
          if(!r.ok)throw Error();
          const plan=await r.json();
          if(!Number.isFinite(plan.due)||new URLSearchParams(new FormData(form)).toString()!==body.toString())throw Error();
          status.textContent=body.get('size')+' recipients · '+body.get('local_time')+' '+plan.zone+' · '+new Date(plan.due).toISOString();
          if(!confirm(status.textContent+'\nSchedule this batch?'))return;
          delete form.dataset.busy;form.dataset.confirmed='1';
          try{form.requestSubmit()}finally{delete form.dataset.confirmed}
        }).catch(()=>status.textContent='Schedule not confirmed. Check the future date, named zone and UTC offset.').finally(()=>{if(!form.hasAttribute('aria-busy'))delete form.dataset.busy});
        return;
      }
      if(form.classList.contains('count-only')){
        question='Queue '+form.elements.audience.value+' recipients? Sending requires separate confirmation.';
      }else if(route==='/create'&&!form.querySelector('[name=preview_id]')){
        stop();form.dataset.busy='1';
        const body=new URLSearchParams(new FormData(form)),plan=$('#campaign-plan');
        plan.textContent='Checking recipients…';
        fetch('/audience-preview',{method:'POST',body}).then(async res=>{
         if(res.redirected||[401,403,409].includes(res.status)){document.body.replaceChildren();location.replace('/');return}
         if(!res.ok)throw Error();
         const p=await res.json();
         if(new URLSearchParams(new FormData(form)).toString()!==body.toString())throw Error();
         plan.textContent=planSummary(p);
         if(!p.selected||!confirm(plan.textContent+(body.has('button_actions')?'\nAutomatic button actions enabled.':'')+'\nConfirm queue?'))return;
         const input=document.createElement('input');input.type='hidden';input.name='preview_id';input.value=p.preview_id;form.append(input);
         delete form.dataset.busy;form.requestSubmit();input.remove();
        }).catch(()=>plan.textContent='Preview unavailable or changed. Refresh before retrying.').finally(()=>{if(!form.hasAttribute('aria-busy'))delete form.dataset.busy});
        return;
      }
      if(route==='/test')question='Send one test message now? This uses your live sender when configured.';
      if(route==='/batch'&&!form.elements.local_time?.value)question='Send up to '+form.elements.size.value+' messages now? No schedule is selected.';
      if(route==='/queue-wave'&&!question)question=outline(form)+'\nConfirm queue?';
      if((route==='/save-draft'&&e.submitter?.value!=='save')||route==='/submit-draft')question='Submit '+(form.elements.template?.value||form.closest('tr')?.dataset.name||'this draft')+' to Meta for review?';
      if(question&&!confirm(question)){stop();return}
      form.dataset.busy='1';
      queueMicrotask(()=>{
        if(e.defaultPrevented){delete form.dataset.busy;return}
        if(receiptKey&&['/batch','/create','/test','/reply'].includes(route)){
          try{sessionStorage.setItem(receiptKey,form.elements.operation_id.value)}catch{}
        }
        form.setAttribute('aria-busy','true');
        const note=document.createElement('small');note.setAttribute('role','status');
        note.textContent='Submitting… If interrupted, check history before retrying.';form.append(note);
      });
  },true);
  const body=$('#compose-body');
  if(!body)return;
  let polling=false;
  const syncReviews=async()=>{
    if(polling||document.hidden||!document.querySelector('[data-status]'))return;
    polling=true;
    try{
      const fields=new URLSearchParams({csrf:body.form.elements.csrf.value,profile_id:body.form.elements.profile_id.value,access_epoch:body.form.elements.access_epoch.value});
      const r=await fetch('/review-status',{method:'POST',body:fields,signal:AbortSignal.timeout(25000)});
      if(r.redirected||[401,403,409].includes(r.status)){document.body.replaceChildren();location.replace('/');return}
      if(!r.ok)throw Error();
      for(const t of await r.json()){
        const pill=document.querySelector('[data-id="'+t.id+'"][data-status]');
        if(!pill)continue;
        if(pill.nextElementSibling)pill.nextElementSibling.textContent='Revision '+(t.revision??'—')+(t.reason?' · '+t.reason:'');
        if(pill.dataset.status===t.status)continue;
        pill.dataset.status=t.status;pill.textContent=t.label;
        pill.className='pill '+(t.status==='APPROVED'?'ok':['REJECTED','DISABLED'].includes(t.status)?'bad':'');
      }
      $('#review-state').textContent='Status checked · '+new Date().toISOString().slice(11,16)+' UTC';
     }catch{$('#review-state').textContent='Status may be stale. Refresh before use.'}finally{polling=false;}
  };
  setInterval(syncReviews,30000);
  syncReviews();window.addEventListener('focus',syncReviews);
  document.addEventListener('visibilitychange',syncReviews);
  body.form.addEventListener('submit',()=>{
    const submit=body.form.querySelector('button:not([type])');
    if(submit)submit.disabled=true;
  });
  const fileInput=$('#compose-file'),hidden=$('#compose-image'),image=$('#preview-image'),remove=$('#remove-image');
  let blobUrl,sequence=0;
  const list=$('#buttons'),add=$('#add-button');
  $('#button-tools').addEventListener('click',e=>{
    const kind=e.target.dataset.kind;
    if(!kind||list.children.length>=10)return;
    const row=$('#button-template').content.firstElementChild.cloneNode(true);
    row.querySelector('select').value=kind;
    const quick=kind==='QUICK_REPLY';
    const group=[...list.children].filter(r=>(r.querySelector('select').value==='QUICK_REPLY')===quick);
    if(group.length)group.at(-1).after(row);else list.append(row);
    row.querySelector('[name=button_label]').focus();refresh();
  });
  list.addEventListener('click',e=>{
    const row=e.target.closest('.button-row');
    if(!row)return;
    if(e.target.matches('.remove'))row.remove();
    else if(e.target.matches('.clear-picture')){
      const f=row.querySelector('.reply-file');
      f.value='';f.setCustomValidity('');
      row.querySelector('[name=button_image]').value='';
      row.querySelector('[name=button_saved]').value='';
    }else return;
    refresh();
  });
  list.addEventListener('change',e=>{
    const f=e.target;
    if(!f.matches('.reply-file'))return;
    const file=f.files[0],row=f.closest('.button-row');
    if(!file)return;
    if(file.size>1000000||!['image/jpeg','image/png'].includes(file.type)){
      f.setCustomValidity('Use a JPEG or PNG within 1 MB.');refresh();return;
    }
    const reader=new FileReader();
    f.setCustomValidity('Reading image…');
    reader.onload=()=>{
      if(f.files[0]!==file)return;
      row.querySelector('[name=button_saved]').value='';
      row.querySelector('[name=button_image]').value=reader.result;
      f.setCustomValidity('');refresh();
    };
    reader.onerror=()=>{f.setCustomValidity('Unable to read the image.');refresh()};
    reader.readAsDataURL(file);
  });
  // Rebuilding the preview on blur removes the button between pointerdown and click.
  list.addEventListener('input',refresh);
  list.addEventListener('change',e=>{if(e.target.matches('select'))refresh()});
  body.addEventListener('input',refresh);remove?.addEventListener('change',refresh);
  function refresh(){
    const rawSamples=$('#samples').value.trim(),samples=rawSamples?rawSamples.split(/\r?\n/):[],footer=$('#footer-text').value.trim();
    const missing=new Set();
    $('#preview-text').textContent=body.value.replace(/\{\{(\d+)\}\}/g,(match,i)=>{
      if(!samples[Number(i)-1]?.trim())missing.add(i);
      return samples[Number(i)-1]?.trim()||match;
    })||'Your message will appear here.';
    $('#footer-preview').textContent=footer;
    const reason=missing.size?'Provide samples.':/[{}]/.test(body.value.replace(/\{\{[1-9]\d*\}\}/g,''))?'Check variables.':'';
    const slots=[...body.value.matchAll(/\{\{([1-9]\d*)\}\}/g)];
    const pattern=slots.length>10||slots.some((m,i)=>Number(m[1])!==i+1);
    const invalidSamples=samples.length!==slots.length||samples.some(x=>!x.trim()||x.trim().length>256||/[{}]/.test(x));
    body.setCustomValidity(reason||(pattern?'Use consecutive variables starting at {{1}}, up to 10.':invalidSamples?'Supply one plain sample per variable, up to 256 characters each.':!body.value.trim()?'Write a message.':''));
    $('#footer-text').setCustomValidity(/[{}]/.test(footer)?'Use a plain footer without variables.':'');
    const lang=body.form.elements.lang;
    lang.setCustomValidity(/^[a-z]{2,3}(?:_[A-Z]{2})?$/.test(lang.value.trim())?'':'Use a language code such as en or en_US.');
    const preview=$('#preview-buttons');preview.replaceChildren();
    const rows=[...list.children];
    $('#tap-preview').replaceChildren();
    const types=rows.map(row=>row.querySelector('select').value);
    const labels=rows.map(row=>row.querySelector('[name=button_label]').value.trim().toLowerCase());
    for(const tool of document.querySelectorAll('#button-tools button')){
      const n=types.filter(t=>t===tool.dataset.kind).length;
      tool.disabled=rows.length>=10||n>=({URL:2,PHONE_NUMBER:1,QUICK_REPLY:10})[tool.dataset.kind];
    }
    const groups=types.map(t=>t==='QUICK_REPLY');
    const mixed=groups.filter((v,i)=>i&&v!==groups[i-1]).length>1;
    rows.forEach((row,i)=>{
      const find=k=>row.querySelector('[name=button_'+k+']');
      const kind=types[i],quick=groups[i],website=kind==='URL',call=kind==='PHONE_NUMBER';
      const input=find('url'),label=find('label'),sample=find('sample'),phone=find('phone');
      const url=input.value.trim(),dynamic=website&&url.endsWith('{{1}}'),prefix=dynamic?url.slice(0,-5):url;
      row.dataset.kind=kind;
      row.querySelector('.quick').hidden=!quick;
      row.querySelector('.url').hidden=!website;
      phone.parentElement.hidden=!call;sample.parentElement.hidden=!dynamic;
      phone.required=call;sample.required=dynamic;input.required=website;
      row.querySelector('.reply-file').disabled=!quick;
      row.querySelector('.clear-picture').hidden=!find('saved').value&&!find('image').value&&!row.querySelector('.reply-file').value;
      let valid=false;
      try{const u=new URL(prefix);valid=/^https:\/\/[^/\\?#]+/i.test(prefix)&&!u.username&&!u.password&&!/[{}\\\s]/.test(prefix)&&url.length<=2000&&(!dynamic||/[\/=]$/.test(prefix))}catch{}
      input.setCustomValidity(!website||valid?'':'Use HTTPS with an optional final /{{1}} or ={{1}}.');
      const full=sample.value.trim();
      sample.setCustomValidity(!dynamic||full.length<=2000&&full.startsWith(prefix)&&/^[a-zA-Z0-9_-][a-zA-Z0-9_.~-]{0,255}$/.test(full.slice(prefix.length))?'':'Give a matching example with a short suffix.');
      phone.setCustomValidity(!call||/^\+[1-9]\d{6,14}$/.test(phone.value.trim())?'':'Use + and a country code.');
      label.setCustomValidity(!labels[i]?'Enter a label.':labels.indexOf(labels[i])<i?'Choose a different label.':'');
      find('type').setCustomValidity(mixed?'Group quick replies together before or after links and calls.':call&&types.filter(t=>t===kind).length>1?'Only one call button.':website&&types.filter(t=>t===kind).length>2?'Only two websites.':'');
      const line=document.createElement('button');line.type='button';line.dir='auto';
      line.addEventListener('mousedown',e=>e.preventDefault());
      line.textContent=(website?'↗  ':call?'☎  ':'↩  ')+(label.value||'Button label');
      line.onclick=()=>{
        const demo=$('#tap-preview');
        demo.textContent=quick?(find('response').value||'No automatic text reply'):(call?phone.value:dynamic?full:url);
        if(quick&&find('image').value){
          const img=document.createElement('img');img.src=find('image').value;img.alt='Reply image';demo.append(img);
        }else if(quick&&find('saved').value)demo.append(' · Saved reply image');
      };
      preview.append(line);
    });
    const url=blobUrl||(!remove?.checked?image.dataset.saved:'');
    image.hidden=!url;if(url)image.src=url;else image.removeAttribute('src');
    const errors=[...body.form.elements].filter(x=>x.willValidate&&!x.validity.valid).map(x=>(x.labels?.[0]?.firstChild?.textContent||x.name)+' · '+x.validationMessage);
    $('#compose-review').textContent=[body.value.length+'/1024 characters',url?'Image header':'Text only',rows.length+' buttons',missing.size?'Missing samples · '+[...missing].join(', '):'',...errors].filter(Boolean).join(' · ');
  }
  for(const field of [$('#samples'),$('#footer-text'),body.form.elements.lang,body.form.elements.template])field.addEventListener('input',refresh);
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
        if(!/^data:image\/(png|jpeg);base64,(iVBORw0KGgo|\/9j\/)/.test(reader.result)){
          fileInput.setCustomValidity('The image content is not a PNG or JPEG.');refresh();return;
        }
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

