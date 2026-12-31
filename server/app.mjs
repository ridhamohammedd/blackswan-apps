import {center as updateCenter,permitted} from './updates.mjs';
import {offer,receive,handoff,report} from './client.mjs';
import { spawn } from 'node:child_process';
import { open } from 'node:fs/promises';
import { statfsSync,createReadStream,rmSync,statSync } from 'node:fs';
import { verify,createPublicKey } from 'node:crypto';
import http from 'node:http';
import { randomBytes,randomUUID,scrypt,timingSafeEqual,createHash,createHmac,createCipheriv,createDecipheriv } from 'node:crypto';
import { promisify } from 'node:util';
import { mkdirSync,readdirSync,readFileSync,writeFileSync,existsSync,renameSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { openDashboards,dashboardScript,hideMobile } from './dashboard.mjs';
const publicUrl=process.env.BLACKSWAN_PUBLIC_URL?new URL(process.env.BLACKSWAN_PUBLIC_URL):null;
if(publicUrl&&(publicUrl.protocol!=='https:'||publicUrl.href!==publicUrl.origin+'/')) throw Error('Use an HTTPS origin without a path.');
const port=Number(process.env.BLACKSWAN_PORT||(process.env.BLACKSWAN_DESKTOP==='1'?0:8788));
const hash=s=>createHash('sha256').update(s).digest('hex');
const random=()=>randomBytes(32).toString('base64url');
const derive=promisify(scrypt);
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c]);
const val=(f,k)=>(f.get(k)??'').trim();
const number=s=>/^\d+$/.test(s??'')&&Number.isSafeInteger(Number(s))?Number(s):-1;
const date=t=>t?new Date(t).toISOString().slice(0,16).replace('T',' ')+' UTC':'—';
const clientTabs={campaigns:'Campaigns',templates:'Templates',conversations:'WhatsApp chats'};
const tabsAccess={...clientTabs,clients:'Clients',settings:'Settings',team:'Team',history:'History',profile:'Profile'};
const caps={manageInbox:'Assign chats, manage team notes and drafts',addClients:'Add clients',deleteCampaigns:'Delete campaigns',monitor:'Monitor campaigns and messages',send:'Create campaigns and send messages',templates:'Create and submit templates',contacts:'Manage opt-outs',connection:'Edit sender settings'};
const actions={'manage-chat':'send','schedule-control':'send','contact-tag':'contacts','brand':'connection',reply:'send','delete-campaign':'deleteCampaigns','add-demo':'send',stop:'send',test:'send',create:'send','queue-wave':'send',batch:'send','save-draft':'templates','submit-draft':'templates','refresh-draft':'templates','review-status':'templates',import:'contacts',suppress:'contacts',configure:'connection'};
mkdirSync('data',{recursive:true,mode:0o700});
const db=new DatabaseSync('data/profiles.db');
db.exec(`
PRAGMA journal_mode=WAL;
CREATE TABLE IF NOT EXISTS users(id INTEGER PRIMARY KEY, username TEXT UNIQUE COLLATE NOCASE,name TEXT,role TEXT,cap TEXT,clients TEXT,password TEXT,enabled INTEGER DEFAULT 1,temporary INTEGER DEFAULT 1);
CREATE TABLE IF NOT EXISTS sessions(token TEXT PRIMARY KEY,user_id INTEGER,csrf TEXT,expiry INTEGER,remember INTEGER,client TEXT,seen INTEGER,active INTEGER,notice TEXT);
CREATE TABLE IF NOT EXISTS activity(user_id INTEGER PRIMARY KEY,seen INTEGER,active INTEGER,seconds INTEGER DEFAULT 0);
CREATE TABLE IF NOT EXISTS audit(id INTEGER PRIMARY KEY,user_id INTEGER,action TEXT,client TEXT,detail TEXT,time INTEGER);
CREATE INDEX IF NOT EXISTS audit_user_action ON audit(user_id,action);
CREATE TABLE IF NOT EXISTS tickets(id INTEGER PRIMARY KEY,user_id INTEGER,kind TEXT,message TEXT,time INTEGER,reply TEXT);
CREATE TABLE IF NOT EXISTS credentials(client TEXT PRIMARY KEY,secret TEXT NOT NULL);
`);
if(publicUrl&&!process.env.BLACKSWAN_DATA_KEY)throw Error('Set BLACKSWAN_DATA_KEY in hosted mode.');
if(!process.env.BLACKSWAN_DATA_KEY&&!existsSync('credential.key'))writeFileSync('credential.key',randomBytes(32),{mode:0o600,flag:'wx'});
const key=process.env.BLACKSWAN_DATA_KEY?Buffer.from(process.env.BLACKSWAN_DATA_KEY,'base64'):readFileSync('credential.key');
if(key.length!==32)throw Error('BLACKSWAN_DATA_KEY must encode 32 bytes.');
const getUser=id=>db.prepare('SELECT * FROM users WHERE id=?').get(id);
const ownerExists=()=>!!db.prepare("SELECT 1 FROM users WHERE role='owner'").get();
const admin=s=>['owner','admin'].includes(s.user.role);
const hasTab=(s,k)=>owner(s)||navigation(s.user).has('tab_'+k);
const allClients=u=>u.role==='owner'||(u.role==='admin'&&JSON.parse(u.cap).includes('allClients'));
const manages=(s,u)=>owner(s)||u.role==='employee'&&(allClients(s.user)||JSON.parse(u.clients).every(id=>JSON.parse(s.user.clients).includes(id)));
if(!db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='navigation54'").get()){
 db.exec('BEGIN IMMEDIATE');
 try{
  db.exec('CREATE TABLE navigation54(version INTEGER)');
  for(const u of db.prepare("SELECT * FROM users WHERE role='admin'").all()){
   db.prepare('UPDATE users SET cap=? WHERE id=?').run(JSON.stringify([...new Set([...JSON.parse(u.cap),'allClients','tab_clients','tab_settings','tab_team','tab_profile'])]),u.id);
  }
  db.exec('COMMIT');
 }catch(e){db.exec('ROLLBACK');throw e;}
}
const owner=s=>s.user.role==='owner';
function clientsFor(user){
 const rows=db.prepare('SELECT id,name,instagram,facebook FROM profiles ORDER BY name').all();
 return allClients(user)?rows:rows.filter(row=>JSON.parse(user.clients).includes(row.id));
}
function navigation(user){
 const c=new Set(JSON.parse(user.cap));
 if(user.role==='employee'&&!c.has('navigation563')){
  if(['monitor','send','contacts'].some(k=>c.has(k))){c.add('tab_campaigns');c.add('tab_conversations')}
  if(c.has('templates'))c.add('tab_templates');
 }
 return c;
}
function allowed(s,action){
 if(action==='alert-policy'||action==='notice-state')return canView(s,'conversations');
 if(action==='import-preview')return allowed(s,'import');
 if(action==='operation-result')return allowed(s,'create')||allowed(s,'reply');
 if(action==='schedule-preview')return allowed(s,'batch');
 if(action==='audience-preview')return admin(s)&&allowed(s,'create');
 const section=['reply','seen'].includes(action)?'conversations':actions[action]==='templates'?'templates':['create','queue-wave','batch','delete-campaign','add-demo','stop'].includes(action)?'campaigns':null;
 if(action==='manage-chat')return canView(s,'conversations')&&(admin(s)||JSON.parse(s.user.cap).includes('manageInbox'));
 if(action==='schedule-control')return allowed(s,'batch');
 if(action==='contact-tag')return allowed(s,'import');
 if(['summary','brand'].includes(action))return admin(s)&&hasTab(s,'settings');
 if(section&&!canView(s,section))return false;
 if(action==='switch-client')return true;
 if(['import','export'].includes(action))return owner(s)&&hasTab(s,'settings');
 if(['configure','social','test','add-client'].includes(action)&&!hasTab(s,'settings'))return false;
 if(action==='add-client')return owner(s)||JSON.parse(s.user.cap).includes('addClients');
 if(action==='social')return admin(s);
 if(action==='seen'||action==='inbox-sync')return canView(s,'conversations');
 return !!actions[action]&&(admin(s)||JSON.parse(s.user.cap).includes(actions[action]));
}
const canView=(s,tab)=>Object.hasOwn(clientTabs,tab)?admin(s)||hasTab(s,tab):hasTab(s,tab);
function audit(id,action,client='',detail=''){ db.prepare('INSERT INTO audit(user_id,action,client,detail,time) VALUES(?,?,?,?,?)').run(id,action,client,String(detail).slice(0,240),Date.now()); }
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url);
var OTP=(()=>{var H=Object.create;var p=Object.defineProperty;var L=Object.getOwnPropertyDescriptor;var O=Object.getOwnPropertyNames;var v=Object.getPrototypeOf,D=Object.prototype.hasOwnProperty;var R=(e=>typeof require<"u"?require:typeof Proxy<"u"?new Proxy(e,{get:(t,r)=>(typeof require<"u"?require:t)[r]}):e)(function(e){if(typeof require<"u")return require.apply(this,arguments);throw Error('Dynamic require of "'+e+'" is not supported')});var B=(e,t)=>{for(var r in t)p(e,r,{get:t[r],enumerable:!0})},m=(e,t,r,i)=>{if(t&&typeof t=="object"||typeof t=="function")for(let s of O(t))!D.call(e,s)&&s!==r&&p(e,s,{get:()=>t[s],enumerable:!(i=L(t,s))||i.enumerable});return e};var C=(e,t,r)=>(r=e!=null?H(v(e)):{},m(t||!e||!e.__esModule?p(r,"default",{value:e,enumerable:!0}):r,e)),U=e=>m(p({},"__esModule",{value:!0}),e);var q={};B(q,{Secret:()=>c,TOTP:()=>y});var d=C(R("node:crypto"),1);var P=e=>{let t=new ArrayBuffer(8),r=new Uint8Array(t),i=e;for(let s=7;s>=0&&i!==0;s--)r[s]=i&255,i-=r[s],i/=256;return r},f=(()=>{if(typeof globalThis=="object")return globalThis;Object.defineProperty(Object.prototype,"__GLOBALTHIS__",{get(){return this},configurable:!0});try{if(typeof __GLOBALTHIS__<"u")return __GLOBALTHIS__}finally{delete Object.prototype.__GLOBALTHIS__}if(typeof self<"u")return self;if(typeof window<"u")return window;if(typeof global<"u")return global})(),T=e=>{switch(!0){case/^(?:SHA-?1|SSL3-SHA1)$/i.test(e):return"SHA1";case/^SHA(?:2?-)?224$/i.test(e):return"SHA224";case/^SHA(?:2?-)?256$/i.test(e):return"SHA256";case/^SHA(?:2?-)?384$/i.test(e):return"SHA384";case/^SHA(?:2?-)?512$/i.test(e):return"SHA512";case/^SHA3-224$/i.test(e):return"SHA3-224";case/^SHA3-256$/i.test(e):return"SHA3-256";case/^SHA3-384$/i.test(e):return"SHA3-384";case/^SHA3-512$/i.test(e):return"SHA3-512";default:throw new TypeError(`Unknown hash algorithm: ${e}`)}},A=(e,t,r)=>{if(d?.createHmac){let i=d.createHmac(e,f.Buffer.from(t));return i.update(f.Buffer.from(r)),i.digest()}else throw new Error("Missing HMAC function")},w="ABCDEFGHIJKLMNOPQRSTUVWXYZ234567",x=e=>{e=e.replace(/ /g,"").toUpperCase();let t=e.length;for(;e[t-1]==="=";)--t;t<e.length&&(e=e.substring(0,t));let r=new ArrayBuffer(e.length*5/8|0),i=new Uint8Array(r),s=0,n=0,u=0;for(let a=0;a<e.length;a++){let o=w.indexOf(e[a]);if(o===-1)throw new TypeError(`Invalid character found: ${e[a]}`);n=n<<5|o,s+=5,s>=8&&(s-=8,i[u++]=n>>>s)}return i},G=e=>{let t=0,r=0,i="";for(let s=0;s<e.length;s++)for(r=r<<8|e[s],t+=8;t>=5;)i+=w[r>>>t-5&31],t-=5;return t>0&&(i+=w[r<<5-t&31]),i},E="0123456789ABCDEF",F=e=>{e=e.replace(/ /g,"").toUpperCase();let t=new ArrayBuffer(e.length/2),r=new Uint8Array(t);for(let i=0;i<e.length;i+=2){let s=E.indexOf(e[i]),n=E.indexOf(e[i+1]);if(s===-1||n===-1)throw new TypeError(`Invalid character found: ${e.substring(i,i+2)}`);r[i/2]=s<<4|n}return r},j=e=>{let t="";for(let r=0;r<e.length;r++){let i=e[r].toString(16);i.length===1&&(t+="0"),t+=i}return t.toUpperCase()},M=e=>{let t=new ArrayBuffer(e.length),r=new Uint8Array(t);for(let i=0;i<e.length;i++)r[i]=e.charCodeAt(i)&255;return r},N=e=>{let t="";for(let r=0;r<e.length;r++)t+=String.fromCharCode(e[r]);return t},S=f.TextEncoder?new f.TextEncoder:null,I=f.TextDecoder?new f.TextDecoder:null,X=e=>{if(!S)throw new Error("Encoding API not available");return S.encode(e)},Z=e=>{if(!I)throw new Error("Encoding API not available");return I.decode(e)},k=e=>{if(d?.randomBytes)return d.randomBytes(e);if(f.crypto?.getRandomValues)return f.crypto.getRandomValues(new Uint8Array(e));throw new Error("Cryptography API not available")},c=class e{static fromLatin1(t){return new e({buffer:M(t).buffer})}static fromUTF8(t){return new e({buffer:X(t).buffer})}static fromBase32(t){return new e({buffer:x(t).buffer})}static fromHex(t){return new e({buffer:F(t).buffer})}get buffer(){return this.bytes.buffer}get latin1(){return Object.defineProperty(this,"latin1",{enumerable:!0,writable:!1,configurable:!1,value:N(this.bytes)}),this.latin1}get utf8(){return Object.defineProperty(this,"utf8",{enumerable:!0,writable:!1,configurable:!1,value:Z(this.bytes)}),this.utf8}get base32(){return Object.defineProperty(this,"base32",{enumerable:!0,writable:!1,configurable:!1,value:G(this.bytes)}),this.base32}get hex(){return Object.defineProperty(this,"hex",{enumerable:!0,writable:!1,configurable:!1,value:j(this.bytes)}),this.hex}constructor({buffer:t,size:r=20}={}){this.bytes=typeof t>"u"?k(r):new Uint8Array(t),Object.defineProperty(this,"bytes",{enumerable:!0,writable:!1,configurable:!1,value:this.bytes})}},V=(e,t)=>{if(d?.timingSafeEqual)return d.timingSafeEqual(f.Buffer.from(e),f.Buffer.from(t));{if(e.length!==t.length)throw new TypeError("Input strings must have the same length");let r=-1,i=0;for(;++r<e.length;)i|=e.charCodeAt(r)^t.charCodeAt(r);return i===0}},b=class e{static get defaults(){return{issuer:"",label:"OTPAuth",issuerInLabel:!0,algorithm:"SHA1",digits:6,counter:0,window:1}}static generate({secret:t,algorithm:r=e.defaults.algorithm,digits:i=e.defaults.digits,counter:s=e.defaults.counter,hmac:n=A}){let u=typeof t=="string"?c.fromBase32(t):t,a=P(s),o=n(r,u.bytes,a);if(!o?.byteLength||o.byteLength<19)throw new TypeError("Return value must be at least 19 bytes");let l=o[o.byteLength-1]&15;return(((o[l]&127)<<24|(o[l+1]&255)<<16|(o[l+2]&255)<<8|o[l+3]&255)%10**i).toString().padStart(i,"0")}generate({counter:t=this.counter++}={}){return e.generate({secret:this.secret,algorithm:this.algorithm,digits:this.digits,counter:t,hmac:this.hmac})}static validate({token:t,secret:r,algorithm:i,digits:s=e.defaults.digits,counter:n=e.defaults.counter,window:u=e.defaults.window,afterCounter:a,hmac:o=A}){if(typeof t!="string"||t.length!==s||!/^\d+$/.test(t))return null;let l=null,g=h=>{if(!(h>(a??-1/0)))return;let $=e.generate({secret:r,algorithm:i,digits:s,counter:h,hmac:o});V(t,$)&&(l=h-n)};g(n);for(let h=1;h<=u&&l===null&&(g(n-h),!(l!==null||(g(n+h),l!==null)));++h);return l}validate({token:t,counter:r=this.counter,window:i,afterCounter:s}){return e.validate({token:t,secret:this.secret,algorithm:this.algorithm,digits:this.digits,counter:r,window:i,afterCounter:s,hmac:this.hmac})}toString(){let t=encodeURIComponent;return`otpauth://hotp/${this.issuer.length>0?this.issuerInLabel?`${t(this.issuer)}:${t(this.label)}?issuer=${t(this.issuer)}&`:`${t(this.label)}?issuer=${t(this.issuer)}&`:`${t(this.label)}?`}secret=${t(this.secret.base32)}&algorithm=${t(this.algorithm)}&digits=${t(this.digits)}&counter=${t(this.counter)}`}constructor({issuer:t=e.defaults.issuer,label:r=e.defaults.label,issuerInLabel:i=e.defaults.issuerInLabel,secret:s=new c,algorithm:n=e.defaults.algorithm,digits:u=e.defaults.digits,counter:a=e.defaults.counter,hmac:o}={}){this.issuer=t,this.label=r,this.issuerInLabel=i,this.secret=typeof s=="string"?c.fromBase32(s):s,this.algorithm=o?n:T(n),this.digits=u,this.counter=a,this.hmac=o}},y=class e{static get defaults(){return{issuer:"",label:"OTPAuth",issuerInLabel:!0,algorithm:"SHA1",digits:6,period:30,window:1}}static counter({period:t=e.defaults.period,timestamp:r=Date.now()}={}){return Math.floor(r/1e3/t)}counter({timestamp:t=Date.now()}={}){return e.counter({period:this.period,timestamp:t})}static remaining({period:t=e.defaults.period,timestamp:r=Date.now()}={}){return t*1e3-r%(t*1e3)}remaining({timestamp:t=Date.now()}={}){return e.remaining({period:this.period,timestamp:t})}static generate({secret:t,algorithm:r,digits:i,period:s=e.defaults.period,timestamp:n=Date.now(),hmac:u}){return b.generate({secret:t,algorithm:r,digits:i,counter:e.counter({period:s,timestamp:n}),hmac:u})}generate({timestamp:t=Date.now()}={}){return e.generate({secret:this.secret,algorithm:this.algorithm,digits:this.digits,period:this.period,timestamp:t,hmac:this.hmac})}static validate({token:t,secret:r,algorithm:i,digits:s,period:n=e.defaults.period,timestamp:u=Date.now(),window:a,afterCounter:o,hmac:l}){return b.validate({token:t,secret:r,algorithm:i,digits:s,counter:e.counter({period:n,timestamp:u}),window:a,afterCounter:o,hmac:l})}validate({token:t,timestamp:r,window:i,afterCounter:s}){return e.validate({token:t,secret:this.secret,algorithm:this.algorithm,digits:this.digits,period:this.period,timestamp:r,window:i,afterCounter:s,hmac:this.hmac})}toString(){let t=encodeURIComponent;return`otpauth://totp/${this.issuer.length>0?this.issuerInLabel?`${t(this.issuer)}:${t(this.label)}?issuer=${t(this.issuer)}&`:`${t(this.label)}?issuer=${t(this.issuer)}&`:`${t(this.label)}?`}secret=${t(this.secret.base32)}&algorithm=${t(this.algorithm)}&digits=${t(this.digits)}&period=${t(this.period)}`}constructor({issuer:t=e.defaults.issuer,label:r=e.defaults.label,issuerInLabel:i=e.defaults.issuerInLabel,secret:s=new c,algorithm:n=e.defaults.algorithm,digits:u=e.defaults.digits,period:a=e.defaults.period,hmac:o}={}){this.issuer=t,this.label=r,this.issuerInLabel=i,this.secret=typeof s=="string"?c.fromBase32(s):s,this.algorithm=o?n:T(n),this.digits=u,this.period=a,this.hmac=o}};return U(q);})();
/*! Bundled license information:

otpauth/dist/otpauth.node.mjs:
  (*! otpauth 9.6.0 | (c) Héctor Molinero Fernández | MIT | https://github.com/hectorm/otpauth *)
*/

const one=(sql,...args)=>db.prepare(sql).get(...args);
const rows=(sql,...args)=>db.prepare(sql).all(...args);
const run=(sql,...args)=>db.prepare(sql).run(...args);
db.exec(`
CREATE TABLE IF NOT EXISTS devices(id INTEGER PRIMARY KEY AUTOINCREMENT,uid INTEGER,secret TEXT,label TEXT,state TEXT,stamp INTEGER,ref TEXT,UNIQUE(uid,secret));
CREATE TABLE IF NOT EXISTS factors(uid INTEGER PRIMARY KEY,box TEXT,step INTEGER);
CREATE TABLE IF NOT EXISTS recovery(uid INTEGER,digest TEXT,PRIMARY KEY(uid,digest));
CREATE TABLE IF NOT EXISTS controls(name TEXT PRIMARY KEY,value INTEGER);
CREATE TABLE IF NOT EXISTS charges(uid INTEGER,client TEXT,stamp INTEGER,cents INTEGER);
CREATE INDEX IF NOT EXISTS charges_stamp ON charges(stamp);
CREATE TABLE IF NOT EXISTS access_revisions(uid INTEGER PRIMARY KEY,rev INTEGER);
CREATE TRIGGER IF NOT EXISTS grants_changed AFTER UPDATE OF role,cap,clients,enabled ON users BEGIN
 INSERT INTO access_revisions VALUES(NEW.id,1) ON CONFLICT(uid) DO UPDATE SET rev=rev+1;
END;
CREATE TABLE IF NOT EXISTS notice_reads(uid INTEGER,event INTEGER,PRIMARY KEY(uid,event));
CREATE TABLE IF NOT EXISTS dismissed(uid INTEGER,event INTEGER,PRIMARY KEY(uid,event));
CREATE TABLE IF NOT EXISTS permits(ref TEXT PRIMARY KEY,client TEXT,label TEXT,total INTEGER,stamp INTEGER,state TEXT,actor INTEGER);
`);
if(!rows('PRAGMA table_info(sessions)').some(r=>r.name==='device'))db.exec('ALTER TABLE sessions ADD COLUMN device INTEGER');
if(!rows('PRAGMA table_info(sessions)').some(r=>r.name==='context_revision'))db.exec('ALTER TABLE sessions ADD COLUMN context_revision INTEGER DEFAULT 0');
db.exec('CREATE TRIGGER IF NOT EXISTS context_changed AFTER UPDATE OF client ON sessions WHEN OLD.client IS NOT NEW.client BEGIN UPDATE sessions SET context_revision=context_revision+1 WHERE token=NEW.token; END');
if(publicUrl)run('DELETE FROM sessions WHERE device IS NULL');
const setting=(k,d=0)=>one('SELECT value FROM controls WHERE name=?',k)?.value??d;
function set(k,v){run('INSERT OR REPLACE INTO controls VALUES(?,?)',k,v)}
function alertOwner(id,event,detail=''){
 audit(id,event,'',detail);
 const endpoint=process.env.BLACKSWAN_ALERT_URL;
 if(publicUrl&&endpoint?.startsWith('https://')){
  const text='BlackSwan · '+event+' · '+(getUser(id)?.username||'system')+' '+detail;
  fetch(endpoint,{method:'POST',redirect:'error',headers:{'content-type':'application/json'},body:JSON.stringify({text}),signal:AbortSignal.timeout(6000)})
   .then(r=>{if(!r.ok)throw Error();return r.body?.cancel()}).catch(()=>audit(null,'alert-failed'));
 }
}
const pending=new Map();
setInterval(()=>{for(const [k,v] of pending)if(v.until<Date.now())pending.delete(k)},60000).unref();
const deviceCookie=req=>/(?:^|;\s*)__Host-bs_pc=([\w-]{43})(?:;|$)/.exec(req.headers.cookie||'')?.[1];
function validDevice(req,row){
 if(!publicUrl)return true;
 const raw=deviceCookie(req);
 return !!raw&&!!one("SELECT 1 FROM devices WHERE uid=? AND id=? AND secret=? AND state='approved'",row.user_id,row.device,hash(raw));
}
const codeField='<label>Authenticator code<input name="otp" autocomplete="one-time-code" maxlength="24" required></label>';
function factorBox(uid,secret){
 const iv=randomBytes(12),c=createCipheriv('aes-256-gcm',key,iv);
 c.setAAD(Buffer.from('otp:'+uid));
 const bytes=Buffer.concat([c.update(secret),c.final()]);
 return Buffer.concat([iv,c.getAuthTag(),bytes]).toString('base64');
}
function unpack(uid,box){
 const bytes=Buffer.from(box,'base64'),c=createDecipheriv('aes-256-gcm',key,bytes.subarray(0,12));
 c.setAuthTag(bytes.subarray(12,28));c.setAAD(Buffer.from('otp:'+uid));
 return Buffer.concat([c.update(bytes.subarray(28)),c.final()]).toString();
}
function verifyFactor(uid,code,enroll='',recover=false){
 if(!allowedAttempt('otp:'+uid,12))return false;
 const existing=one('SELECT * FROM factors WHERE uid=?',uid);
 if(!!existing===!!enroll)return false;
 if(existing&&recover&&run('DELETE FROM recovery WHERE uid=? AND digest=?',uid,hash(code)).changes){
  alertOwner(uid,'recovery-used');return true;
 }
 if(!/^\d{6}$/.test(code))return false;
 const timestamp=Date.now();
 const delta=new OTP.TOTP({secret:enroll||unpack(uid,existing.box)}).validate({token:code,window:1,timestamp});
 if(delta===null)return false;
 const step=Math.floor(timestamp/30000)+delta;
 if(existing)return !!run('UPDATE factors SET step=? WHERE uid=? AND step<?',step,uid,step).changes;
 run('INSERT INTO factors VALUES(?,?,?)',uid,factorBox(uid,enroll),step);
 return true;
}
function startFactor(req,res,user,data){
 const raw=deviceCookie(req)||random(),uid=user.id;
 if(!deviceCookie(req))res.setHeader('Set-Cookie','__Host-bs_pc='+raw+'; Max-Age=31536000; Path=/; Secure; HttpOnly; SameSite=Strict');
 let d=one('SELECT * FROM devices WHERE uid=? AND secret=?',uid,hash(raw));
 if(!d){
  const ref=randomBytes(5).toString('hex');
  run('INSERT INTO devices(uid,secret,label,state,stamp,ref) VALUES(?,?,?,?,?,?)',uid,hash(raw),val(data,'machine').slice(0,50)||'Unnamed PC','pending',Date.now(),ref);
  d=one('SELECT * FROM devices WHERE uid=? AND secret=?',uid,hash(raw));
  alertOwner(uid,'device-request',ref);
 }
 if(d.state==='revoked')return html(res,login('This device was revoked. Contact the owner.'),403);
 if(user.role!=='owner'&&d.state!=='approved')return html(res,layout('Device approval','<section><h1>Approval requested</h1><p>Confirm this request with your owner using reference <b>'+esc(d.ref)+'</b>. After approval, sign in again on this PC.</p><a href="/">Sign in</a></section>'));
 // Password, account status, maintenance and per-user browser approval were checked.
 if(user.role!=='owner'){
   signIn(res,user,data.has('remember'),null,d.id);
   audit(uid,'sign-in');
   return redirect(res,landing({user}));
 }
 const id=random(),enroll=one('SELECT 1 FROM factors WHERE uid=?',uid)?'':new OTP.Secret({size:20}).base32;
 if(pending.size>=500)pending.delete(pending.keys().next().value);
 pending.set(id,{uid,device:d.id,pass:user.password,until:Date.now()+300000,enroll,remember:data.has('remember')});
 const help=enroll?'<p>In your authenticator, add a time-based account for BlackSwan · '+esc(user.username)+'. Enter this private setup key and keep it confidential.</p><code style="overflow-wrap:anywhere">'+enroll+'</code>':'<p>Enter the current six digits or one unused recovery code.</p>';
 return html(res,layout('Two-step verification','<section><h1>'+(enroll?'Set up your authenticator':'Verify sign-in')+'</h1>'+help+form(null,'/factor','<input type="hidden" name="challenge" value="'+id+'">'+codeField,'Verify')+'</section>'));
}
function finishFactor(req,res,data){
 const id=val(data,'challenge'),c=pending.get(id);pending.delete(id);
 const u=c&&getUser(c.uid),d=u&&one('SELECT * FROM devices WHERE uid=? AND id=? AND secret=?',u.id,c.device,hash(deviceCookie(req)||''));
 if(!d||u.role!=='owner'||!u.enabled||u.password!==c.pass||c.until<Date.now()||d.state==='revoked'||(d.state!=='approved'&&u.role!=='owner')||(setting('maintenance')&&u.role!=='owner')||!verifyFactor(u.id,val(data,'otp'),c.enroll,true)){
  if(u)audit(u.id,'verification-failed');
  return html(res,login('Verification failed or expired. Sign in again and use a fresh code.'),401);
 }
 if(d.state!=='approved')alertOwner(u.id,'owner-device-added',d.ref);
 run("UPDATE devices SET state='approved',stamp=? WHERE id=?",Date.now(),d.id);
 signIn(res,u,c.remember,null,d.id);audit(u.id,'sign-in');
 if(c.enroll){
  const codes=Array.from({length:8},()=>randomBytes(10).toString('hex'));
  for(const code of codes)run('INSERT INTO recovery VALUES(?,?)',u.id,hash(code));
  alertOwner(u.id,'factor-enrolled');
  return html(res,layout('Recovery codes','<section><h1>Save recovery codes</h1><p>Keep these eight single-use codes offline. Each replaces one authenticator code. This list is shown once.</p><pre>'+codes.join('\n')+'</pre><a class="btn" href="'+landing({user:u})+'">Continue</a></section>'));
 }
 return redirect(res,landing({user:u}));
}
const limits={
 devices:[3,50,'Approved browsers per staff account'],
 daily:[5000,1000000,'Attempts per person per UTC day'],
 campaign:[10000,1000000,'Recipients per campaign across all waves'],
 approval:[2000,1000000,'Require owner approval above this audience'],
 dayUSD:[10000,100000000,'Company daily budget (US cents)'],
 monthUSD:[100000,100000000,'Monthly budget per client (US cents)'],
 rate:[0,100000,'Estimated cost per attempt (US cents)']
};
const limit=k=>setting(k,limits[k][0]);
const maskPhones=s=>!owner(s);
function budgetWindow(uid,client,now){
 const day=Math.floor(now/86400000)*86400000,date=new Date(now),month=Date.UTC(date.getUTCFullYear(),date.getUTCMonth());
 const daily=one('SELECT coalesce(sum(cents),0) n FROM charges WHERE stamp>=?',day).n;
 const monthly=one('SELECT coalesce(sum(cents),0) n FROM charges WHERE stamp>=? AND client=?',month,client).n;
 return {
  attempts:limit('daily')-one('SELECT count(*) n FROM charges WHERE stamp>=? AND uid=?',day,uid).n,
  cents:Math.min(limit('dayUSD')-daily,(setting('budget:'+client)||limit('monthUSD'))-monthly)
 };
}
function quota(uid,client,token,request,charge=false,action='batch'){
 const user=getUser(uid);
 if(!user?.enabled||user.temporary||!allowed({user},'batch')||!allowed({user},action)||!clientsFor(user).some(c=>c.id===client)||!one('SELECT 1 FROM sessions WHERE token=? AND user_id=? AND client=? AND expiry>?',token,uid,client,Date.now()))throw Error('Session ended or access changed.');
 if(setting('halt')||setting('maintenance'))throw Error('Outbound messages are paused by the owner.');
 if(request){
  const {total,ref,label}=request;
  if(total>limit('campaign'))throw Error('This campaign exceeds the recipient limit.');
  if(request.reminder||total>limit('approval')){
   const previous=one('SELECT state FROM permits WHERE ref=?',ref);
   if(!previous){
    run('INSERT INTO permits VALUES(?,?,?,?,?,?,?)',ref,client,(request.reminder?'Reminder · ':'')+label,total,Date.now(),'pending',uid);
    alertOwner(uid,'approval-requested',total+' recipients');
   }
   if(previous?.state!=='approved')throw Error(previous?.state==='denied'?'The owner declined this audience.':'Waiting for owner approval in Security Center. Retry the batch after approval.');
  }
 }
 const now=Date.now(),rate=limit('rate');
 if(publicUrl&&rate===0)throw Error('Set an estimated cost in Security Center before sending.');
 const available=budgetWindow(uid,client,now);
 if(available.attempts<1)throw Error('Daily account limit reached.');
 if(available.cents<rate)throw Error('Estimated spend limit reached.');
 if(charge)return {chargeRow:run('INSERT INTO charges VALUES(?,?,?,?)',uid,client,now,rate).lastInsertRowid};
}
const stamp=t=>t?new Date(t).toISOString().slice(0,16).replace('T',' ')+' UTC':'—';
function securityNotifications(uid,button,expanded){
 const items=rows("SELECT a.rowid AS rid, a.action, a.time, EXISTS(SELECT 1 FROM notice_reads r WHERE r.uid=? AND r.event=a.rowid) AS seen FROM audit a WHERE action IN ('sign-in','login-failed','backup-failed','session-revoked','verification-failed','desktop-rejected','worker-failed','schedule-paused','schedule-review','alert-failed') AND rowid NOT IN (SELECT event FROM dismissed WHERE uid=?) ORDER BY rowid DESC LIMIT 30",uid,uid);
 const unread=items.filter(item=>!item.seen).length;
 const labels={'sign-in':'Sign-in','login-failed':'Sign-in failed','backup-failed':'Backup failed',
   'session-revoked':'Session revoked','verification-failed':'Verification failed','desktop-rejected':'Desktop rejected',
   'worker-failed':'Worker failed','schedule-paused':'Schedule paused','schedule-review':'Schedule needs review','alert-failed':'Alert failed'};
 return `<details id="security-notifications"${expanded?' open':''}>
   <summary><span class="bell">${icon('bell')}</span><span>Security notifications</span>
   <span class="alert-count${unread?' has-unread':''}">${unread?unread+' unread':(items.length?'All read':'None')}</span></summary>
   ${items.length?`<ul aria-label="Recent security notifications" tabindex="0">${items.map(x=>`
     <li><div><strong>${esc(labels[x.action]||x.action)}</strong>
       <small>${stamp(x.time)} &middot; ${x.seen?'Read':'Unread'}</small></div>
       <div class="alert-actions">${x.seen?'':button('readNotice',x.rid,'Mark read')}${button('dismiss',x.rid,'Dismiss')}</div>
     </li>`).join('')}</ul>`:'<p>No recent notifications</p>'}
 </details>`;
}
function center(s,expandNotifications=false){
 const button=(op,id,label,extra='')=>form(s,'/security','<input type="hidden" name="op" value="'+op+'"><input type="hidden" name="id" value="'+id+'">'+extra,label);
 const users=rows('SELECT * FROM users ORDER BY username'),devices=rows("SELECT * FROM devices WHERE state!='revoked' ORDER BY state DESC,stamp DESC");
 const active=rows('SELECT * FROM sessions WHERE expiry>? ORDER BY seen DESC',Date.now());
 const browserDetails=d=>{
  const sessions=active.filter(a=>a.device===d.id);
  const last=Math.max(0,...sessions.map(a=>a.seen||0));
  return '<small>'+sessions.length+' sessions · '+(last?'Last seen '+stamp(last):'Last sign-in or request '+stamp(d.stamp))+'</small>';
 };
 const latest=one("SELECT * FROM audit WHERE action IN ('backup-created','backup-failed') ORDER BY rowid DESC LIMIT 1");
 const logs=rows('SELECT a.*,u.username FROM audit a LEFT JOIN users u ON a.user_id=u.id ORDER BY a.rowid DESC LIMIT 60');
 const lastGood=one("SELECT * FROM audit WHERE action='backup-created' ORDER BY rowid DESC LIMIT 1");
 const age=lastGood?Math.floor((Date.now()-lastGood.time)/60000):null;
 const backupState=latest?.action==='backup-failed'?'Failed':age==null||age<0?'Unknown':age>60?'Stale':'Recent';
 const day=Math.floor(Date.now()/86400000)*86400000;
 const health=one("SELECT count(*) n FROM audit WHERE time>=? AND action IN ('login-failed','verification-failed')",day);
 const spend=one('SELECT coalesce(sum(cents),0) n FROM charges WHERE stamp>=?',day).n;
 const ownerEnrolled=!!one('SELECT 1 FROM factors WHERE uid=?',s.user.id);
 const clients=rows('SELECT * FROM profiles');
 const month=Date.UTC(new Date(day).getUTCFullYear(),new Date(day).getUTCMonth());
 let storage='Unavailable',external='Not configured or no result';
 try{const disk=statfsSync('.');storage=(disk.bavail*disk.bsize/1073741824).toFixed(1)+' GB free';}catch{}
 if(publicUrl)try{external=stamp(statSync('/var/lib/blackswan-health/last').mtimeMs)}catch{}
 const monthly=clients.map(c=>{
  const spent=one('SELECT coalesce(sum(cents),0) n FROM charges WHERE stamp>=? AND client=?',month,c.id).n;
  const value=setting('budget:'+c.id);
  return '<article><b>'+esc(c.name)+'</b><p>$'+(spent/100).toFixed(2)+' of $'+((value||limit('monthUSD'))/100).toFixed(2)+' estimated this month</p>'+form(s,'/security','<input type="hidden" name="op" value="budget"><input type="hidden" name="client" value="'+esc(c.id)+'">'+input('amount','Monthly limit in cents (0 uses default)','number',value,'min="0" max="100000000" required'),'Set client limit')+'</article>';
 }).join('');
 const permits=rows("SELECT * FROM permits WHERE state='pending' ORDER BY stamp DESC");
 const account=id=>esc(getUser(id)?.username||'System');
 const mode=(k,a,b)=>button(k,setting(k)?0:1,setting(k)?b:a);
 return `<div class="security"><h1>Security Center</h1><p>Owner only · ${publicUrl?'Team server':'Local PC'} · v${VERSION} · Running for ${Math.floor(process.uptime()/60)} min · <a href="/security">Refresh</a></p>
 <div class="grid"><div><section><h2>Access and activity</h2>
 <p>${new Set(active.map(a=>a.user_id)).size} signed in · ${active.length} session${active.length===1?'':'s'} · ${health.n} failed sign-ins today</p>
 <p>${publicUrl?(ownerEnrolled?'Owner MFA active':'Owner MFA pending')+' · Staff require device approval · '+devices.filter(d=>d.state==='approved').length+' approved browsers · '+devices.filter(d=>d.state==='pending').length+' pending':'Device approval and two-step sign-in apply on the team server.'}</p>
 <h3>Server health</h3><p>Scheduler · ${polling?"Processing":lastWorker?stamp(lastWorker):"Awaiting first check"} · Last verified webhook · ${stamp(setting("lastWebhook"))}</p><p>Disk · ${storage}</p>${publicUrl?'<p>Last external backup · '+external+'</p>':''}<p>Last local snapshot · ${latest?esc(latest.action)+' '+stamp(latest.time):'No result yet'}</p>
 <p>External alerts · ${publicUrl&&process.env.BLACKSWAN_ALERT_URL?'Endpoint configured':'Audit log only'}</p>
 </section><section id="backup-health"><div class="heading"><h2>Snapshot health</h2><span class="pill">${backupState}</span></div>
 <p>Last success · ${lastGood?stamp(lastGood.time):'Unknown in recent activity'} · ${age!=null&&age>=0?age+' min ago':'Age unknown'}</p>
 <small>Every 30 minutes · Stale after 60 minutes · Next regular run · ${stamp(nextSnapshot)}</small>
 <p>SQLite verification · ${verifiedSnapshot(lastGood?.detail)} · Daily restic success · ${healthMark('last')} · Last restore check · ${healthMark('checked')} · Last job error · ${healthMark('failed')} · Expected timer 03:15 UTC if enabled</p>
 <small>Recent failures · ${logs.filter(l=>l.action==='backup-failed').length} in the last ${logs.length} audit entries. A snapshot is not proof of recovery.</small>
 ${form(s,'/backup','','Back up now')}</section>
 <section><h2>Dispatch review</h2><small>Reconcile with the provider and campaign records first. Acknowledging never retries a send, changes a charge or resumes a schedule.</small>
 ${rows("SELECT * FROM dispatch_log WHERE state IN ('preparing','review') ORDER BY stamp").map(r=>'<article>'+esc(r.client)+' · '+esc(r.kind)+' · '+stamp(r.stamp)+' · '+esc(r.ref)+' · '+(r.state==='preparing'?'Interrupted before dispatch. No committed charge.':'Provider outcome requires review. Estimated attempt retained.')+button('reviewDispatch',0,'Acknowledge review','<input type="hidden" name="ref" value="'+esc(r.ref)+'"><input name="confirm" placeholder="Type REVIEWED" required>')+'</article>').join('')||'<p>No interrupted dispatches.</p>'}</section>
 <section><h2>Active sessions</h2>${rows('SELECT * FROM sessions WHERE expiry>? ORDER BY seen DESC',Date.now()).map(x=>'<article>'+account(x.user_id)+' · Last seen '+stamp(x.seen)+(x.token===s.token?' · Current':button('closeSession',0,'Sign out this session','<input type="hidden" name="ref" value="'+sessionRef(x.token)+'">'))+'</article>').join('')}</section>
 ${securityNotifications(s.user.id,button,expandNotifications)}
 <section><h2>Emergency controls</h2><p>${setting('halt')||setting('maintenance')?'Sending paused':publicUrl&&!limit('rate')?'Live sends blocked until you set a rate':'Sending enabled'} · ${setting('maintenance')?'Owner access only':'Normal access'}</p>
 <p>Pausing stops new attempts. An in-flight request may finish. Maintenance signs out staff and stops sending. Incoming webhooks remain active.</p>
 ${mode('halt','Pause all sends','Enable sends')}${mode('maintenance','Start maintenance','End maintenance')}${button('all',0,'Sign out everyone, including me')}</section>
 <section><h2>Campaign approvals</h2><p>Approval covers the current campaign and its waves. The sender must retry the batch.</p>
 ${permits.map(p=>'<article><b>'+esc(clients.find(c=>c.id===p.client)?.name)+' · '+esc(p.label)+'</b><p>'+p.total+' recipients · '+account(p.actor)+' · '+stamp(p.stamp)+'</p>'+button('approveWave',p.ref,'Approve')+button('denyWave',p.ref,'Decline')+'</article>').join('')||'<small>No pending requests</small>'}</section>
 </div><div><section><h2>Sending and privacy</h2><p>Today · $ ${(spend/100).toFixed(2)} estimated. Each live attempt, including replies and tests, reserves your rate even if delivery fails. This is not a Meta invoice.</p>
 ${form(s,'/security','<input type="hidden" name="op" value="limits">'+Object.entries(limits).map(([k,[,max,label]])=>input(k,label,'number',limit(k),'required min="'+(k==='rate'&&!publicUrl?0:1)+'" max="'+max+'"')).join('')+'<p>Only the owner can view or export recipient phone numbers.</p>','Save controls')}</section></div></div>
 <section><details><summary>Monthly client budgets</summary>${monthly}</details></section><section><h2>Accounts and sessions</h2>${users.map(u=>'<article><b>'+esc(u.username)+' · '+esc(u.role)+'</b> · '+(u.enabled?'Enabled':'Suspended')+' · '+active.filter(a=>a.user_id===u.id).length+' sessions '+(publicUrl?(u.role!=='owner'?' · Password and device approval':ownerEnrolled?' · MFA on':' · Enrollment pending'):'')+'<div class="actions">'+button('out',u.id,'Sign out account')+(u.role!=='owner'?button(u.enabled?'suspend':'enable',u.id,u.enabled?'Suspend':'Enable')+(publicUrl?button('reset',u.id,'Clear legacy MFA and revoke devices',codeField):''):'')+'</div></article>').join('')}</section>
 ${publicUrl?'<section id="device-list"><h2>Devices</h2><label>Search devices<input type="search" data-filter="#device-list article" placeholder="User, PC or reference"></label><label>Approval status<select id="device-state"><option value="">All states</option><option value="pending">Pending</option><option value="approved">Approved</option></select></label><p>Confirm the reference with the employee before approval. Labels are self-reported. Revoke before approving a replacement if at the limit.</p>'+devices.map(d=>'<article data-state="'+esc(d.state)+'"><b>'+account(d.uid)+' · '+esc(d.label)+'</b> · '+'<span class="pill">'+esc(d.state)+'</span> · Reference '+esc(d.ref)+browserDetails(d)+'<div class="actions">'+(d.state==='pending'&&getUser(d.uid).role!=='owner'?button('approve',d.id,'Approve'):'')+button('revoke',d.id,d.state==='approved'?'Revoke':'Reject')+'</div></article>').join('')+'</section>':''}
 <section><h2>Recent activity</h2>${logs.map(l=>'<p><small>'+stamp(l.time)+'</small> '+esc(l.username||'System')+' · '+esc(l.action)+' · '+esc(l.detail)+'</p>').join('')}</section></div>`;
}
function securityAction(s,data){
 const op=val(data,'op'),id=number(val(data,'id')),uid=s.user.id;
 let detail=String(id);
 if(op==='reviewDispatch'){
  const ref=val(data,'ref');
  if(val(data,'confirm')!=='REVIEWED'||!run("UPDATE dispatch_log SET state='reviewed' WHERE ref=? AND state IN ('preparing','review')",ref).changes)throw Error('Confirm the pending review.');
  audit(uid,'dispatch-reviewed','',ref);return;
 }
 if(op==='closeSession'){
  const match=rows('SELECT token,user_id FROM sessions WHERE expiry>?',Date.now()).find(x=>sessionRef(x.token)===val(data,'ref'));
  if(!match||match.token===s.token)throw Error('Refresh active sessions.');
  run('DELETE FROM sessions WHERE token=?',match.token);
  audit(uid,'session-revoked','',String(match.user_id));return;
 }
 if(op==='dismiss'||op==='readNotice'){
  if(!one('SELECT 1 FROM audit WHERE rowid=?',id))throw Error('Refresh activity.');
  run(op==='dismiss'?'INSERT OR IGNORE INTO dismissed VALUES(?,?)':'INSERT OR IGNORE INTO notice_reads VALUES(?,?)',uid,id);
  audit(uid,'notification-'+op,'',id);return;
 }
 if(op==='budget'){
  const client=val(data,'client'),amount=number(data.get('amount'));
  if(!one('SELECT 1 FROM profiles WHERE id=?',client)||amount<0||amount>100000000)throw Error('Check client and amount.');
  set('budget:'+client,amount);detail=client+' · '+amount+' cents';
 }else if(op==='limits'){
  for(const [k,[,max]] of Object.entries(limits)){
   const n=number(data.get(k));
   if(n<(k==='rate'&&!publicUrl?0:1)||n>max)throw Error('Check all limits.');
  }
  for(const k of Object.keys(limits))set(k,number(data.get(k)));
  detail='Policy saved';
 }else if(op==='all'){db.exec('DELETE FROM sessions');pending.clear()}
 else if(op==='halt'||op==='maintenance'){
  if(![0,1].includes(id))throw Error('Invalid switch.');
  set(op,id);
  if(id&&op==='maintenance'){db.exec("DELETE FROM sessions WHERE user_id IN (SELECT id FROM users WHERE role!='owner')");pending.clear()}
 }else if(['approveWave','denyWave'].includes(op)){
  if(!run("UPDATE permits SET state=? WHERE ref=? AND state='pending'",op==='approveWave'?'approved':'denied',val(data,'id')).changes)throw Error('Refresh approval requests.');
  detail=val(data,'id');
 }else if(op==='approve'||op==='revoke'){
  const d=one('SELECT * FROM devices WHERE id=?',id);
  if(!d)throw Error('Unknown device.');
  if(op==='approve'&&(getUser(d.uid)?.role==='owner'||d.state!=='pending'||one("SELECT count(*) n FROM devices WHERE uid=? AND state='approved'",d.uid).n>=limit('devices')))throw Error('Check device state and limit.');
  run('UPDATE devices SET state=? WHERE id=?',op==='approve'?'approved':'revoked',id);
  run('DELETE FROM sessions WHERE device=?',id);
  detail=d.ref;
 }else if(['out','suspend','enable','reset'].includes(op)){
  const target=getUser(id);
  if(!target||(target.role==='owner'&&op!=='out'))throw Error('Invalid account.');
  if(op==='reset'){
   if(!publicUrl||!verifyFactor(uid,val(data,'otp')))throw Error('Use a fresh authenticator code.');
   run('DELETE FROM factors WHERE uid=?',id);run('DELETE FROM recovery WHERE uid=?',id);
   run('DELETE FROM devices WHERE uid=?',id);
  }
  if(op==='suspend'||op==='enable'){set('suspended:'+id,Number(op==='suspend'));run('UPDATE users SET enabled=? WHERE id=?',Number(op==='enable'),id)}
  run('DELETE FROM sessions WHERE user_id=?',id);
  for(const [k,c] of pending)if(c.uid===id)pending.delete(k);
  detail=target.username;
 }else throw Error('Unknown control.');
 alertOwner(uid,'security-'+op,detail);notice(s,'Control applied. Review recent activity below.');
}

const dashboard=openDashboards(db,{listToken:(client,name)=>createHmac('sha256',key).update(JSON.stringify(['list-v1',client,name])).digest('hex'),quota,limit,maskPhones,epoch,
 launchState(){return {hosted:!!publicUrl,hooks:hooksEnabled,paused:!!(setting('halt')||setting('maintenance')),heartbeat:lastWorker}},
 resolveSession(uid,client,ref){
  return rows('SELECT * FROM sessions WHERE user_id=? AND client=? AND expiry>?',uid,client,Date.now()).find(x=>hash(JSON.stringify(x.token))===ref&&(!publicUrl||one("SELECT 1 FROM devices WHERE id=? AND uid=? AND state='approved'",x.device,uid)))?.token;
 },
 actorName(actor){return db.prepare('SELECT name FROM users WHERE id=?').get(actor)?.name},
 staff(client){return rows('SELECT * FROM users WHERE enabled=1').filter(u=>allowed({user:u},'manage-chat')&&allowed({user:u},'reply')&&clientsFor(u).some(c=>c.id===client)).map(u=>({id:u.id,name:u.username}))},
 seal(value,aad){
 const iv=randomBytes(12),c=createCipheriv('aes-256-gcm',key,iv);c.setAAD(Buffer.from(aad));
 const bytes=Buffer.concat([c.update(value,'utf8'),c.final()]);return Buffer.concat([iv,c.getAuthTag(),bytes]).toString('base64')},
 unseal(value,aad){
 const bytes=Buffer.from(value,'base64'),d=createDecipheriv('aes-256-gcm',key,bytes.subarray(0,12));d.setAAD(Buffer.from(aad));d.setAuthTag(bytes.subarray(12,28));return Buffer.concat([d.update(bytes.subarray(28)),d.final()]).toString()},
 allowed,canView,updatePanel,addClient,clientFields,clientDetails,webhookInfo,serverSettings,audit,notify:(token,msg,client)=>db.prepare('UPDATE sessions SET notice=? WHERE token=? AND client=?').run(msg,token,client),
 canStillSend(id,client,action='batch'){
  const user=getUser(id);
  return user?.enabled===1&&!user.temporary&&allowed({user},'batch')&&allowed({user},action)&&clientsFor(user).some(c=>c.id===client);
 },
 saveSender(client,token){
  const iv=randomBytes(12),cipher=createCipheriv('aes-256-gcm',key,iv);cipher.setAAD(Buffer.from(client));
  const ciphertext=Buffer.concat([cipher.update(token),cipher.final()]);
  db.prepare('INSERT OR REPLACE INTO credentials VALUES(?,?)').run(client,Buffer.concat([iv,cipher.getAuthTag(),ciphertext]).toString('base64'));
 },
 loadSender(client){
  const row=db.prepare('SELECT secret FROM credentials WHERE client=?').get(client);
  if(!row)return null;
  const bytes=Buffer.from(row.secret,'base64'),decipher=createDecipheriv('aes-256-gcm',key,bytes.subarray(0,12));
  decipher.setAAD(Buffer.from(client));decipher.setAuthTag(bytes.subarray(12,28));
  return Buffer.concat([decipher.update(bytes.subarray(28)),decipher.final()]).toString('utf8');
 }
});
const logo=readFileSync(new URL('./brand.png',import.meta.url));
function checkUsername(name){
 if(!/^[a-z0-9_.-]{2,40}$/i.test(name))throw Error('Use 2–40 letters, numbers, dots, hyphens or underscores.');
 return name;
}
function checkPassword(pwd){
 if(pwd.length<12||pwd.length>128)throw Error('Use a password of 12–128 characters.');
 return pwd;
}
async function passwordHash(pwd){
 const salt=randomBytes(16);
 return salt.toString('hex')+':'+Buffer.from(await derive(pwd,salt,64)).toString('hex');
}
async function matches(pwd,stored){
 const [salt,expected]=(stored||'00'.repeat(16)+':'+'00'.repeat(64)).split(':');
 return timingSafeEqual(Buffer.from(await derive(pwd,Buffer.from(salt,'hex'),64)),Buffer.from(expected,'hex'))&&!!stored;
}
function cookie(token,remember=false,clear=false){
 return 'bs_session='+token+'; Path=/; HttpOnly; SameSite=Strict'+(publicUrl?'; Secure':'')+(clear?'; Max-Age=0':remember?'; Max-Age=2592000':'');
}
const entrances=new Set();
function revealOnce(token){
 if(entrances.size>=1024)entrances.delete(entrances.values().next().value);
 entrances.add(token);
}
function signIn(res,user,remember,client=null,device=null){
 const assigned=clientsFor(user);
 client=assigned.length===1?assigned[0].id:null;
 const token=random();
 db.prepare('INSERT INTO sessions(token,user_id,csrf,expiry,remember,client,device) VALUES(?,?,?,?,?,?,?)').run(hash(token),user.id,random(),Date.now()+(remember?2592000000:43200000),Number(remember),client,device);
 revealOnce(hash(token));
 res.setHeader('Set-Cookie',cookie(token,remember));
}
function epoch(s){
 return hash(JSON.stringify([s.csrf,s.context_revision,one('SELECT rev FROM access_revisions WHERE uid=?',s.user.id)?.rev,s.user.cap,s.user.role,s.user.clients,s.client,s.user.temporary,s.user.enabled,setting('mask',1)]));
}
function session(req){
 const token=/(?:^|;\s*)bs_session=([a-zA-Z0-9_-]{43})(?:;|$)/.exec(req.headers.cookie||'')?.[1];
 if(!token)return null;
 const row=db.prepare('SELECT * FROM sessions WHERE token=? AND expiry>?').get(hash(token),Date.now());
 const user=row&&getUser(row.user_id);
 if(!user?.enabled||!validDevice(req,row)||(setting('maintenance')&&user.role!=='owner'))return null;
 return {...row,user};
}
const notice=(s,msg)=>db.prepare('UPDATE sessions SET notice=? WHERE token=?').run(msg,s.token);
const redirect=(res,path)=>res.writeHead(303,{Location:path}).end();
function landing(s){
 if(s.user.temporary)return '/profile';
 const clients=clientsFor(s.user);
 if(clients.length===1){
   if(s.token&&s.client!==clients[0].id)db.prepare('UPDATE sessions SET client=? WHERE token=?').run(clients[0].id,s.token);
   return '/';
 }
 return hasTab(s,'clients')?'/clients':'/choose';
}
const html=(res,body,status=200)=>res.writeHead(status,{'Content-Type':'text/html; charset=utf-8'}).end(body);
const form=(s,path,fields,label)=>'<form method="post" action="'+path+'">'+(s?'<input type="hidden" name="csrf" value="'+s.csrf+'">':'')+fields+'<button>'+esc(label)+'</button></form>';
const input=(name,label,type='text',value='',attrs='required')=>'<label>'+esc(label)+'<input name="'+name+'" type="'+type+'" value="'+esc(value)+'" '+attrs+'></label>';
const pass=(name,label,current=false)=>input(name,label,'password','','required minlength="12" maxlength="128" autocomplete="'+(current?'current-password':'new-password')+'"');
const css=`:root{color-scheme:light;--bg:#f2f4f7;--panel:#f2f4f7;--line:#e7ebf1;--muted:#b4aba2;--gold:#ffbc55;--ink:#f9f5ef;--green:#69dbac;--red:#ff91a3}
*{box-sizing:border-box}body{background:radial-gradient(ellipse at 48% 0,#fff4dd88,transparent 660px),var(--bg);color:var(--ink);font:15px/1.5 "Segoe UI",system-ui,sans-serif;margin:0;min-height:100vh}
.wrap{width:min(1400px,94%);margin:auto}header{background:#f2f4f7;border-bottom:1px solid var(--line)}
.top,.heading,.actions,.brand,nav,.reply,.filters{display:flex;align-items:center;gap:12px;flex-wrap:wrap}
.top,.heading{justify-content:space-between}.top{padding:19px 0 15px}.brand{font-size:22px;font-weight:700;line-height:1.15;letter-spacing:-.6px;overflow-wrap:anywhere;flex-wrap:nowrap;max-width:100%}
.logo{width:44px;background:var(--gold);border-radius:12px;padding:2px}.brand small,.state,.pill,.metrics small,th{font:600 11px/1.45 Consolas,monospace;text-transform:uppercase;letter-spacing:.75px}.brand small{display:block;color:var(--muted);margin-top:3px;letter-spacing:1.4px}
nav{gap:4px;padding:0 0 13px}nav a,.btn,button,summary{display:inline-flex;align-items:center;justify-content:center;gap:8px;border:1px solid transparent;padding:9px 14px;border-radius:8px;cursor:pointer;line-height:1.3;font-size:14px;font-weight:600;transition:background .14s,color .14s,border-color .14s}
nav a{color:#c8bfb6;white-space:nowrap}nav a[aria-current],.card button,button#add-button{color:var(--gold);background:#e7ebf1;border-color:#e7ebf1}
a{color:var(--gold);text-decoration:none}a:hover,nav a:hover,.btn:hover,summary:hover{color:#fff;background:#e7ebf1}svg{flex-shrink:0}
main.wrap{padding:29px 0 50px}h1,h2,h3,p{margin:0 0 14px}h1{font-size:28px;letter-spacing:-.85px}h2{font-size:19px;letter-spacing:-.35px}h3{font-size:17px}.heading{margin-bottom:17px}.heading h1,.heading h2{margin:0}.actions{gap:8px}
p,.username,small,.hint{color:var(--muted)}.hint,small{font-size:13px}.hint{margin:14px 0 0}small{display:block}.subtitle{margin:-10px 0 24px}
section,article,.card,.empty{min-width:0;background:var(--panel);padding:23px;border:1px solid var(--line);border-radius:14px;margin-bottom:20px;overflow-wrap:anywhere;box-shadow:0 5px 18px #0001}
.grid,.cards,.pair,.composer,.inbox{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:20px;align-items:start}.grid>*{min-width:0}.cards{grid-template-columns:repeat(3,minmax(0,1fr));align-items:stretch}
.card{margin:0;position:relative;display:flex;flex-direction:column;justify-content:space-between;background:linear-gradient(135deg,#f2f4f7,#f2f4f7);--tone:var(--gold)}
.card:hover{border-color:#80643b}.card h2{font-size:22px;margin:0 0 17px;letter-spacing:-.5px}.avatar,.add span{background:color-mix(in srgb,var(--tone) 12%,transparent);color:var(--tone);border:1px solid color-mix(in srgb,var(--tone) 32%,transparent);display:grid;place-items:center;height:42px;width:42px;border-radius:11px;font-weight:700}
.hue1{--tone:#69ddba}.hue2{--tone:#b8a0ff}.hue3{--tone:#8fbdff}.hue4{--tone:#ff94b2}
.state,.pill{display:inline-flex;align-items:center;vertical-align:middle;border-radius:6px;color:#c0b7ad;background:#ffffff08;padding:5px 8px;letter-spacing:.45px;border:1px solid #ffffff0d}
.state:before{content:"";width:6px;height:6px;background:currentColor;border-radius:50%;margin-right:6px}.online{color:var(--green);background:#f2f4f7}.pill{color:#edbd70;background:#e7ebf1}
.metrics{display:grid;grid-template-columns:1fr 1fr 1.4fr 1.2fr;gap:0;border-radius:9px;background:#f2f4f7;padding:14px 0;margin:0 -4px 20px;text-align:center}
.metrics div+div{border-left:1px solid #e7ebf1}.metrics b{font:600 18px/1.3 Consolas,monospace;display:block;margin-top:5px}.metrics small{font-size:10px;letter-spacing:.1px}.metrics div:nth-child(2) b,.metrics div:nth-child(3) b{color:var(--gold)}
.card button:after{content:'';position:absolute;inset:0}.card:hover button{background:#e7ebf1}.card.add{border:1.5px dashed #755930;background:#e5a04005;align-items:center;justify-content:center;gap:15px;min-height:235px;font-size:17px}
.card.add:hover{background:#e5a0400e}.add span{width:55px;height:55px;border-radius:50%}.add svg{height:27px;width:27px}
button,input,textarea,select{font-family:inherit}button{background:var(--gold);color:#f2f4f7}button:hover{background:#ffd083}button:disabled{opacity:.5;cursor:default}
.btn,.quiet button,header button,summary,button.remove{color:#e7ded4;background:#e7ebf1;border-color:#e7ebf1}.instagram{color:#ffafd4}.facebook{color:#a0c6ff}
.quiet button:hover,header button:hover{background:#e7ebf1}.delete summary,.danger button,button.remove{color:var(--red);background:#e7ebf1;border-color:#e7ebf1}summary{list-style:none}details[open] summary{margin-bottom:12px}details p{max-width:230px}details form+form{margin-top:18px}
label{display:block;font-size:14px;font-weight:500;color:#e7dfd6;margin-bottom:15px}
input:not([type=checkbox]):not([type=radio]),textarea,select{line-height:1.4;font-family:inherit;font-size:15px;width:100%;display:block;background:#f2f4f7;color:var(--ink);border:1px solid #e7ebf1;padding:11px 12px;border-radius:8px;margin-top:6px;min-width:0}
input[type=checkbox]{accent-color:var(--gold);vertical-align:middle;width:16px;height:16px;margin:0 6px 2px 0}textarea{resize:vertical;min-height:90px}#compose-body{min-height:140px}
fieldset{min-width:0;border:1px solid #e7ebf1;border-radius:10px;margin:10px 0 18px;padding:16px}legend{padding:0 6px;font-weight:600}fieldset label:last-child{margin-bottom:0}
:focus-visible{outline:2px solid var(--gold);outline-offset:3px}.notice{background:#e7ebf1;color:#f6d499;border:1px solid #e7ebf1;padding:13px 17px;border-radius:10px;margin-bottom:18px;overflow-wrap:anywhere}
form>small{margin-bottom:16px}.scroll{overflow:auto}table{width:100%;border-collapse:collapse;text-align:left;font-size:14px}th,td{padding:14px 12px;vertical-align:middle;border-bottom:1px solid var(--line);overflow-wrap:normal}th{color:var(--muted);background:#f2f4f7;white-space:nowrap}
td.num{font:600 17px Consolas,monospace}td:first-child{min-width:165px}td:last-child{overflow-wrap:anywhere}tr[data-href]{cursor:pointer}tr[data-href]:hover{background:#e7ebf1}.rowlink{font-weight:600;font-size:16px}td small{margin-top:5px}
.filters{align-items:end;margin-bottom:20px}.filters label{margin:0;flex:1;min-width:145px}.filters .btn,.filters button{min-height:43px}
.login{width:min(440px,93%);margin:auto;padding:clamp(28px,11vh,130px) 0 35px}.login-panel{padding:32px;box-shadow:0 22px 80px #0004}.login .brand{margin-bottom:32px}.login h1{margin-bottom:4px}.login p{margin-bottom:22px}.login button{width:100%;min-height:44px}.login details{margin-top:20px;text-align:center}.login details section{padding:12px;text-align:left;margin:0}.login summary{color:#cbbfaf;background:none;border:0;font-size:13px}
.composer{grid-template-columns:minmax(0,1.6fr) minmax(0,1fr)}.button-row{padding:14px;background:#f2f4f7;border-radius:10px;margin-top:12px}.button-row .pair{gap:12px}#add-button{margin-top:14px}
.button-row[data-kind]{border-inline-start:4px solid #186294}.button-row[data-kind=PHONE_NUMBER]{border-color:#21824d}.button-row[data-kind=URL]{border-color:#4759c7}
#button-tools{display:flex;flex-wrap:wrap;gap:8px;margin-top:14px}
#button-tools button{color:white;background:#185780;margin:0}
#button-tools [data-kind=URL]{background:#394eb3}
#button-tools [data-kind=PHONE_NUMBER]{background:#176b46}
#button-tools button:disabled{opacity:.5}
#preview-buttons button{display:block;width:100%;margin-top:5px;background:white;color:#17649b;overflow-wrap:anywhere}
#tap-preview{white-space:pre-wrap;overflow-wrap:anywhere}
#tap-preview:not(:empty){background:#e1f4eb;color:#183a2f;border-radius:12px;padding:12px;margin-top:12px}
#tap-preview img{display:block;max-width:100%}
.preview{position:sticky;top:20px;background:#f2f4f7}.bubble{padding:12px 14px;background:#e7ebf1;border-radius:13px 13px 13px 3px;max-width:82%;margin:9px 0;width:fit-content;overflow-wrap:anywhere}.bubble>div[dir]{white-space:pre-wrap}.out{margin-left:auto;background:#f2f4f7;border-radius:13px 13px 3px 13px}.preview .bubble{width:100%;max-width:100%}.bubble small{font-size:12px;color:#c2cbc7;margin-top:4px}#preview-image{max-width:100%;border-radius:8px}#preview-buttons>div{text-align:center;color:#8defcc;border-top:1px solid #ffffff30;margin-top:12px;padding-top:10px}
.inbox{grid-template-columns:minmax(210px,28%) minmax(0,1fr);padding:0;gap:0;overflow:hidden}.threads{overflow:auto;max-height:67vh}.thread{display:block;padding:16px;color:var(--ink);border-bottom:1px solid var(--line)}.thread .pill{float:right}.thread[aria-current]{background:#e7ebf1;box-shadow:inset 3px 0 var(--gold)}.pane{padding:20px;border-left:1px solid var(--line);min-width:0}.bubble img,.bubble audio,.bubble video{display:block;max-width:min(100%,360px);max-height:330px}.threads #find-chat{width:calc(100% - 24px);margin:12px}.log{overflow:auto;height:clamp(215px,calc(100vh - 490px),570px);min-height:200px;background:#f2f4f7;padding:12px;border-radius:10px}.reply{flex-wrap:nowrap;margin-top:14px}.reply button{white-space:nowrap}.reply input[name]{margin:0}.empty{text-align:center;padding:32px}
/* Use the same white background and center point as the Windows startup window. */
body:has(.splash),body:has(.login-panel){--swan-size:min(320px,68vw,53vh);--start-top:clamp(14px,calc(50vh - 262px),220px);background:#fff;color:#f2f4f7;color-scheme:light;--ink:#f2f4f7;--muted:#696660;--line:#e6e3df}
.login:has(.splash){padding:0;width:100%}.splash{min-height:100vh;display:grid;place-content:center;justify-items:center;padding:16px;text-align:center}
.swan{width:var(--swan-size);height:var(--swan-size);display:block;animation:welcome 1.18s ease-in-out both}
.splash[data-bridge="1"] .swan{animation:none}
.launch{width:min(410px,92vw)}.opening{position:absolute;width:1px;height:1px;clip-path:inset(50%);overflow:hidden}
.splash:has(#offer:not([hidden])) .swan{width:min(200px,36vh);height:min(200px,36vh);animation:none}
#offer{margin:12px 0 0;animation:rise .42s ease-in-out both;border-color:#dfdcd6;background:#fff;box-shadow:0 18px 60px #30230810}#offer h2{margin-bottom:6px}#offer p{margin:0 0 10px}#offer .actions{justify-content:center;margin-top:16px}#offer button{width:auto}#offer progress{display:block;width:100%;height:10px;accent-color:#d68c14;margin:16px 0 10px}#offer #skip{color:#20324a;background:#f4f3f1;border-color:#e7e3dd}
.login:has(.login-panel){width:min(380px,88%);padding:calc(var(--start-top) + 115px) 0 36px}
.login .login-panel{padding:0;margin:0;background:none;border:0;box-shadow:none}
.login-panel .brand{display:block;text-align:center;margin:0 0 22px;font-size:24px;line-height:1.1}
.login-panel .brand small{color:#787269;letter-spacing:2.2px;font:600 10px/1.8 'Segoe UI',system-ui,sans-serif;letter-spacing:2.2px}
.login-panel .logo{position:absolute;top:calc(var(--start-top) + 55px);left:50%;transform:translate(-50%,-50%);width:112px;display:block;padding:0;background:#fff;border-radius:0}
.login-panel.enter .logo{animation:dock .78s cubic-bezier(.65,0,.35,1) both}
.login-panel.enter .brand>div,.login-panel.enter h1,.login-panel.enter p,.login-panel.enter form{animation:rise .56s ease-in-out both;animation-delay:.4s}
.login-panel.enter h1,.login-panel.enter p{animation-delay:.48s}.login-panel.enter form{animation-delay:.55s}
.login-panel h1{font-size:22px;text-align:center;letter-spacing:-.45px}.login-panel>p{text-align:center;font-size:14px;margin-bottom:20px}
.login-panel label{color:#000;font-weight:550}.login-panel input:not([type=checkbox]):not([type=radio]){background:#fff;color:#000;-webkit-text-fill-color:#000;caret-color:#000;border:1px solid #b8c2ce;min-height:46px}.login-panel input:not([type=checkbox]):not([type=radio]):focus{background:#fff;border-color:#d28b21;outline:3px solid #ffc25736}.login-panel button{background:#ffbd57;min-height:47px;color:#000;font-size:15px}.login-panel button:hover{background:#ffcb7c}
.login:has(.login-panel) .notice{background:#fff2ec;color:#8e381f;border-color:#f4d4c4;text-align:center;font-size:14px;margin-top:0}
html.entry{background:#fff}.entry body{background:#fff}.entry .surface{background:radial-gradient(ellipse at 48% 0,#fff4dd88,transparent 660px),var(--bg);min-height:100vh;animation:openCircle .78s cubic-bezier(.66,0,.24,1) backwards}
@keyframes welcome{0%{transform:scale(.8)}70%{transform:scale(1.025)}100%{transform:scale(1)}}
@keyframes dock{from{top:50vh;width:var(--swan-size)}to{top:calc(var(--start-top) + 55px);width:112px}}
@keyframes rise{from{opacity:0;transform:translateY(17px)}to{opacity:1;transform:none}}
@keyframes openCircle{from{clip-path:circle(0 at 50vw 50vh)}to{clip-path:circle(76vmax at 50vw 50vh)}}
@media(prefers-reduced-motion:reduce){.splash *,.login-panel *,.entry .surface,#offer{animation:none!important;transition:none!important}}
.campaign-title{margin:0 0 20px;overflow-wrap:anywhere}.campaign-title h2{margin-bottom:4px;color:var(--gold)}.wave-review,.wave-new{align-self:stretch}.wave-review{background:linear-gradient(150deg,#e7ebf1,#f2f4f7 70%)}.wave-review strong{display:block;font-size:44px;line-height:1.18;letter-spacing:-1.5px;color:var(--gold);font-variant-numeric:tabular-nums}.wave-review .breakdown{display:grid;grid-template-columns:1fr auto;gap:12px;padding:16px 0;border-top:1px solid var(--line);border-bottom:1px solid var(--line);color:#d9d1c7}.breakdown b{font-variant-numeric:tabular-nums;text-align:right;color:var(--ink)}.wave-review .notice{margin:12px 0 0}.wave-form .pair label{margin-bottom:4px}.move{margin:16px 0}.move small{padding-left:26px;margin-top:4px}.wave-send form{min-width:155px}.wave-send summary{white-space:nowrap}
.security form{margin:10px 0}.security article{padding:16px 0;border-top:1px solid var(--line);overflow-wrap:anywhere}.security .actions{align-items:flex-end}.security .grid{align-items:start;grid-template-columns:repeat(auto-fit,minmax(min(100%,385px),1fr))}.security small{display:block;margin:6px 0}.security p{overflow-wrap:anywhere}.security article button{background:#e7ebf1;color:#ffc879}.security article button:hover{background:#e7ebf1}.security section{margin-bottom:18px}.security h2{color:var(--gold)}.security article label{margin-bottom:8px}
.identity{text-align:right;padding:0 8px;max-width:min(365px,78vw);overflow-wrap:anywhere}.identity span{color:var(--gold);font-size:12px;text-transform:capitalize;margin-left:4px}.identity small{white-space:nowrap;text-overflow:ellipsis;overflow:hidden}.top>.actions{margin-left:auto;justify-content:flex-end;max-width:100%}
.search[type=search]:not([type=checkbox]){margin:0;padding:8px 11px;width:min(255px,70vw);font-size:14px}
.segments{display:flex;flex-wrap:wrap;gap:6px;margin-bottom:15px}.segments a{padding:7px 13px;border-radius:20px;background:#f2f4f7;color:var(--muted);font-size:14px}.segments a[aria-current]{background:var(--gold);color:#f2f4f7;font-weight:600}.thread em{font-style:normal;color:#ffc675;font-size:12px}.pill.ok{background:#f2f4f7;color:#81e6b4}.pill.bad{color:#ff99ab;background:#e7ebf1}.namecell{overflow-wrap:anywhere;max-width:380px}
[hidden]{display:none!important}
@media(max-width:1160px){.cards{grid-template-columns:repeat(2,minmax(0,1fr))}nav a{padding:8px 10px}.wrap{width:95%}}
@media(max-width:800px){.grid,.cards,.composer,.inbox{grid-template-columns:minmax(0,1fr)}.threads{max-height:200px}.pane{border-left:0}.preview{position:static}section,article,.card{padding:17px}nav{gap:2px}nav a{font-size:13px;padding:8px}.wrap{width:93%}.grid{gap:0}.top{gap:8px}main.wrap{padding-top:20px}}
@media(max-width:490px){.pair{grid-template-columns:minmax(0,1fr);gap:0}.brand{font-size:19px}.metrics small{font-size:9px}.login-panel{padding:22px}.btn,button{padding:9px}.card .heading{gap:6px}.state,.pill{font-size:10px}.reply{flex-wrap:wrap}}
`;
const icons={
 bell:'M18 9a6 6 0 0 0-12 0c0 5-2 6-2 8h16c0-2-2-3-2-8M10 20a2.5 2.5 0 0 0 4 0',
 campaigns:'M3 10v4l12 5V5L3 10ZM6 15l1 6h4l-2-5M19 9a4 4 0 0 1 0 6',
 templates:'M5 3h10l4 4v14H5z M14 3v5h5M9 12h6M9 16h4',
 conversations:'M20 11a8 8 0 0 1-12 7l-5 2 1.5-5A8 8 0 1 1 20 11ZM9 11h.1m3 0h.1m3 0h.1',
 settings:'M4 6h7m4 0h5M4 12h2m4 0h10M4 18h10m4 0h2M11 4v4h4V4zM6 10v4h4v-4zM14 16v4h4v-4z',
 clients:'M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z',
 team:'M14 20v-2a5 5 0 0 0-5-5H7a5 5 0 0 0-5 5v2M8 4a3 3 0 1 0 .01 6A3 3 0 0 0 8 4Zm8 0a3 3 0 0 1 0 6m1 3a5 5 0 0 1 5 5v2',
 history:'M3 5v5h5M3 10a9 9 0 1 1 2 8M12 7v6l3 2',
 profile:'M12 3a4 4 0 1 0 .01 8A4 4 0 0 0 12 3ZM4 21a8 7 0 0 1 16 0',
 instagram:'M8 3h8q5 0 5 5v8q0 5-5 5H8q-5 0-5-5V8q0-5 5-5ZM12 8a4 4 0 1 0 .01 8A4 4 0 0 0 12 8ZM17 7h.1',
 facebook:'M14 21v-8h3l.5-3H14V8q0-2 2-2h2V3h-3q-5 0-5 5v2H7v3h3v8',
 arrow:'M4 12h16m-6-6 6 6-6 6',plus:'M12 4v16M4 12h16'
};
const icon=key=>`<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${icons[key]}"/></svg>`;
const logoMark='<img src="/brand.png" class="logo" alt="">';
const brand=`<div class="brand">${logoMark}<div>BlackSwan<small>WhatsApp Marketing</small></div></div>`;
const external=(key,label,url)=>url?`<a class="btn ${key}" target="_blank" rel="noopener noreferrer" href="${esc(url)}">${icon(key)}${label}</a>`:'';
function sessionRef(token){return hash('session-ref:'+token)}
function layout(title,content,s=null,msg='',current=title.toLowerCase()){
 if(s&&!owner(s))msg=hideMobile(msg);
 let header='';
 if(s){
   const assigned=clientsFor(s.user);
   const selected=!s.user.temporary&&current!=='clients'&&assigned.find(c=>c.id===s.client);
   const names=assigned.map(c=>c.name).join(', ')||'No assigned clients';
   const identity='<div class="identity"><b>'+esc(s.user.name)+'</b> <span>'+esc(s.user.role)+'</span><small title="'+esc(names)+'">'+esc(names)+'</small></div>';
   const requests=owner(s)?one("SELECT (SELECT count(*) FROM devices WHERE state='pending')+(SELECT count(*) FROM permits WHERE state='pending') AS n").n:0;
   const suite=owner(s)||publicUrl&&permitted(s);
   const tabs={clients:'Clients',profile:'Profile',settings:'Settings',team:'Team',history:'History',...(suite?{suite:'Management Suite'+(requests?' ('+requests+')':'')}: {})};
   const sub=['security','updates'].includes(current);
   const nav=Object.entries(tabs).filter(([k])=>!s.user.temporary&&(k==='suite'||canView(s,k))).map(([k,v])=>{
     const path=k==='suite'?(owner(s)?'/security':'/updates'):'/'+k;
     return '<a href="'+path+'" '+(current===k||sub&&k==='suite'?'aria-current="page"':'')+'>'+icon(k==='suite'?'settings':k)+v+'</a>';
   }).join('');
   const local=sub?{...(owner(s)?{security:'Security Center'}:{}),...(publicUrl&&permitted(s)?{updates:'Update Center'}:{})}:selected&&Object.hasOwn(dashboard.tabs,current)?clientTabs:{};
   const secondary=Object.entries(local).filter(([k])=>sub||canView(s,k)).map(([k,v])=>'<a href="'+(sub?'/':'/?tab=')+k+'" '+(k===current?'aria-current="page"':'')+'>'+v+'</a>').join('');
   header=`<header><div class="wrap top">${selected?`<div class="brand">${logoMark}<b>${esc(selected.name)}</b></div>`:brand}
   <div class="actions">${selected?external('instagram','Instagram',selected.instagram)+external('facebook','Facebook',selected.facebook):''}<button type="button" id="theme" aria-pressed="false">Dark mode</button>${identity}${form(s,'/logout','','Sign out')}</div></div>
   ${nav?'<nav class="wrap" aria-label="Main navigation">'+nav+'</nav>':''}${secondary?'<nav class="wrap secondary"><b>'+ (sub?'Management Suite':esc(selected.name))+'</b>'+secondary+'</nav>':''}</header>`;
 }
 const reveal=s&&entrances.delete(s.token)&&!s.user.temporary;
 return `<!doctype html><html lang="en" dir="ltr" translate="no" class="notranslate${reveal?' entry':''}"><head><meta charset="utf-8"><meta name="google" content="notranslate"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)} · BlackSwan</title><style>${css}
:root{--panel:white;--bg:#f6f8fc;--line:#dce2eb;--muted:#526177;--gold:#925100;--ink:#172338;--green:#13704f;--red:#b02142}
body header,body section,body article,body .card,body input,body textarea,body select,body .empty{background:white;color:var(--ink);border-color:var(--line)}
body section,body .card{box-shadow:0 4px 18px #20314b08}
body nav a,body summary,body th,body .btn,body button,body .score>div,body .notice,body .pill,body .state{background:#edf2f8;color:#263853;border-color:#dbe3ec}
body nav a[aria-current],body nav a:hover,body .btn:hover,body button:hover,body summary:hover,body a:hover,body .card button{background:#fff0cc;color:#754300;border-color:#f2ce81}
body button[type=submit],body form button:not(.remove){background:#ffbf56;color:#392600}
body .secondary{border-top:1px solid var(--line);padding-top:12px;gap:10px}
body .secondary b{margin-right:14px}body .score strong,body h2,body .notice strong{color:#754300}
body tr:hover,body .scroll,body details,body fieldset{background:#f8faff;color:var(--ink)}
body label,body legend,body .thread,body .bubble,body .username,body .identity,body td,body .metrics strong,body input::placeholder{color:#354659}body input[type=radio]{width:auto;display:inline-block}main.login input::placeholder{color:#5a6471!important;-webkit-text-fill-color:#5a6471;opacity:1}
main.login input:-webkit-autofill{-webkit-text-fill-color:#000!important;caret-color:#000}
main.login input:not([type=checkbox]){color:#000;caret-color:#000}
body .remove{color:#992039;background:#fff0ef}
[hidden]{display:none!important}
:focus-visible{outline:3px solid #2473ce;outline-offset:3px}
header .logo{background:white}
body :is(h1,h2,h3,small,summary,article,label,output,.brand,.actions,.notice,#trend,button,.thread){overflow-wrap:anywhere}
body :is(.brand,.identity,.top,.actions,.heading,.pane,.thread,.card,.grid>*),select,input{min-width:0;max-width:100%}
#campaign-plan,#import-review,.access-summary{white-space:pre-line}
#trend{margin:16px 0}#trend>div{padding:10px 0;border-top:1px solid var(--line)}
#trend meter{width:100%;height:14px;display:block}
#connection{margin-top:8px}#connection button{margin-left:8px}
#reports select{min-height:92px}#reports{margin-bottom:16px}#reports p,body .access-summary{max-width:none}
body a.thread[aria-current]{background:#fff2d1;color:#523000}
body .bubble.out{background:#def4ec;color:#12362b}
body .bubble:not(.out){background:#edf2f8;color:#253651}
body .bubble{unicode-bidi:plaintext;line-height:1.55}
body .preview{max-width:430px;width:100%;justify-self:center}
body .preview .bubble{width:100%;max-width:100%}
body button:disabled{opacity:.6;cursor:not-allowed}
body [aria-busy=true] button{cursor:progress}
.night{color-scheme:dark}
.night body{--panel:#182438;--bg:#101927;--muted:#b1bfd1;--line:#354662;--gold:#ffcb74;--ink:#eff4fa;--red:#ff97ac;--green:#71ddb9;background:var(--bg);color:var(--ink)}
.night body :is(header,section,article,.card,fieldset,details,.scroll,input,textarea,select,.thread,.pane,.button-row,dialog,.uc .drop,.uc .score>div,.log,.metrics){background:#182438;color:#eef4fc;border-color:#40526b}
.night body :is(label,legend,td,.identity,.username,small,.hint,.subtitle,.bubble small,.metrics strong,input::placeholder){color:#c8d5e7}
.night body :is(.notice,th,.pill,.state,.bubble,.btn,nav a,summary,tr:hover,.thread:hover,.segments a,.empty){background:#253853;color:#f0f6ff;border-color:#415572}
.night body :is(h1,h2,h3,.score strong,.notice strong,.metrics b,.rowlink){color:#ffcf81}
.night body :is(a[aria-current],.bubble.out){background:#244b48;color:#e1fff4}
.night body #preview-buttons>div,.night body .thread em{background:#263d58;color:#d8ecff}
.night body .bubble:not(.out){background:#263d58;color:#ecf4ff}
.night body .uc .Updated{color:#77eac6}.night body .uc .Failed{color:#ffb0bf}
@media(max-width:680px){
 .wrap{max-width:94vw}.heading,.top,nav,.actions{flex-wrap:wrap}.top .identity{text-align:left}
 .metrics{grid-template-columns:1fr 1fr;row-gap:10px}.metrics small{font-size:11px}
 .wrap section:not(.inbox),.card{padding:15px}.segments{display:flex;flex-wrap:wrap}
 .wrap .actions{max-width:100%}.wrap button,.wrap .btn{white-space:normal}
 .wrap fieldset{padding:10px}.uc .score{grid-template-columns:repeat(2,minmax(0,1fr))}
}
@media(prefers-reduced-motion:reduce){*,*::before,*::after{animation:none!important;transition:none!important;scroll-behavior:auto!important}}
@media print{
 body:has(#reports) :is(header,button,.btn,.grid,.actions,summary,form,#connection,.search,#reports label,td:last-child,th:last-child){display:none!important}
 body:has(#reports) .scroll{overflow:visible}body:has(#reports) table{min-width:0;width:100%}
 body:has(#reports) :is(td,th){padding:5px;min-width:0;font-size:10pt}
 body:has(#reports),body:has(#reports) *{background:white!important;color:black!important;box-shadow:none!important}
}

#security-notifications{margin:0 0 18px;padding:0;min-width:0;scroll-margin-top:6rem;border:1px solid var(--line);border-radius:18px;background:var(--panel);color:var(--ink);box-shadow:0 3px 12px #10182808;overflow:hidden;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif}
#security-notifications summary{display:grid;grid-template-columns:auto minmax(0,1fr) auto auto;align-items:center;gap:12px;list-style:none;cursor:pointer;width:100%;padding:16px 18px;margin:0;border:0;border-radius:0;background:transparent;color:inherit;text-align:left;font-size:16px;line-height:1.3;font-weight:600;letter-spacing:-.02em}
#security-notifications summary::-webkit-details-marker{display:none}
#security-notifications summary::after{content:"";width:7px;height:7px;margin:0 4px 4px;border:solid var(--muted);border-width:0 1.8px 1.8px 0;transform:rotate(45deg)}
#security-notifications[open] summary::after{transform:rotate(225deg);margin-top:6px}
#security-notifications .bell{display:grid;place-items:center;width:34px;height:34px;border-radius:11px;background:#f5ac2924;color:var(--gold)}
#security-notifications .alert-count{white-space:nowrap;font-size:12px;color:var(--muted);letter-spacing:0}
#security-notifications .has-unread{color:var(--gold);background:#f5ac2924;padding:5px 10px;border-radius:20px}
#security-notifications ul{list-style:none;max-height:min(320px,45vh);overflow:auto;overscroll-behavior:contain;scrollbar-width:thin;margin:0;padding:0 18px}
#security-notifications li{display:flex;flex-wrap:wrap;gap:8px;justify-content:space-between;align-items:center;padding:14px 0;border-top:1px solid var(--line);font-size:14px}
#security-notifications strong{font-weight:600}
#security-notifications small,#security-notifications p{font-size:12px;color:var(--muted);margin:4px 0 0;font-variant-numeric:tabular-nums}
#security-notifications p{padding:0 18px 18px}
#security-notifications .alert-actions{display:flex;gap:6px;flex-wrap:wrap}
#security-notifications form{display:block;margin:0;padding:0}
#security-notifications button{min-height:32px;margin:0;padding:6px 11px;border:0;border-radius:20px;font-size:13px;font-weight:500;line-height:1.3;color:var(--gold);background:#f5ac291c;box-shadow:none}
#security-notifications form:last-child button{color:var(--muted);background:#8996a91c}
#security-notifications button:hover,#security-notifications summary:hover{background:#8996a92b}
#security-notifications :focus-visible{outline:2px solid var(--gold);outline-offset:-3px}
@media(max-width:480px){#security-notifications summary{padding:14px 12px;gap:8px;font-size:15px;grid-template-columns:1fr auto auto}#security-notifications .bell{display:none}}
</style>
 ${s?'<meta name="access-epoch" content="'+epoch(s)+'"><meta name="bs-csrf" content="'+s.csrf+'">':''}</head><body>${reveal?'<div class="surface">':''}${header}${s?'<div id="connection" hidden class="notice wrap" role="status"><span></span><button>Refresh</button><button>Dismiss</button></div>':''}<main class="${s?'wrap':'login'}">${msg?'<p role="status" class="notice">'+esc(msg)+'</p>':''}${content}</main>${reveal?'</div>':''}${s?'<script src="/ui.js"></script>':''}</body></html>`;
}
const desktop=process.env.BLACKSWAN_DESKTOP==='1'&&!publicUrl;
const addressFile='team-server-address.txt';
const serverAddress=()=>desktop&&existsSync(addressFile)?readFileSync(addressFile,'utf8').trim().replace(/^\uFEFF/,''):'';
function serverSettings(s){
 if(!s||!owner(s)||s.user.temporary)return '';
 if(publicUrl)return '<section id="pc-owner" hidden><h2>Team server</h2><p>Sign in as the owner on this PC to manage its connection.</p><a class="btn">Sign in on this PC</a></section>';
 if(!desktop)return '';
 return `<section><h2>Team server</h2><p>Use your team's HTTPS address on this PC. Leave it blank to use local data.</p>${form(s,'/server-address',input('address','Server address','url',serverAddress(),'placeholder="https://dashboard.example.com"'),'Save server address')}</section>`;
}
function login(msg='',enter=false,pc=false){
 const setup=!ownerExists()&&!publicUrl&&!serverAddress();
 const title=setup?'Create owner account':pc?'Sign in on this PC':'Sign in';
 return layout(title,`<section class="login-panel${enter?' enter':''}">${brand}<h1>${title}</h1>
 <p>${setup?'Choose a username and a password of at least 12 characters.':pc?'Use your local owner account.':'Sign in to access your clients.'}</p>
 ${form(null,setup?'/setup':'/login',input('username','Username','text','','required autocomplete="username" maxlength="40"')+pass('password','Password',!setup)+(publicUrl?input('machine','Device label (optional)','text','','maxlength="50" placeholder="Office laptop"'):'')+(pc?'<input type="hidden" name="pc_owner" value="1">':'<label><input type="checkbox" name="remember"> Remember this PC</label>'),setup?'Create account':'Sign in')}
 </section>`,null,msg);
}
function clientFields(s,c={}){
 return input('name','Client name','text',c.name,'required maxlength="80" placeholder="Business name"')+
 input('contact_name','Contact person','text',c.contact_name,'maxlength="90" placeholder="Optional"')+
 input('contact_phone','Business phone','tel',c.contact_phone,'maxlength="40" placeholder="Optional"')+
 (admin(s)?input('instagram','Instagram','url',c.instagram,'placeholder="https://www.instagram.com/…"')+
 input('facebook','Facebook','url',c.facebook,'placeholder="https://www.facebook.com/…"'):'');
}
function clientDetails(data,canEditSocial){
 const contact=val(data,'contact_name'),phone=val(data,'contact_phone');
 if(contact.length>90||phone.length>40)throw Error('Check the contact name and business phone.');
 if(!canEditSocial)return [contact,phone,'',''];
    const urls=['instagram','facebook'].map(network=>{
      const value=val(data,network);
      if(!value)return '';
      const u=URL.parse(value),host=network+'.com';
      if(!u||u.protocol!=='https:'||u.username||u.password||u.port||![host,'www.'+host,'m.'+host].includes(u.hostname)||!u.pathname.slice(1)||value.length>2048)throw Error('Use an HTTPS page link on '+host+'.');
      return u.href;
    });
 return [contact,phone,...urls];
}
function addClient(s){
 return allowed(s,'add-client')?`<section id="add-client"><h2>Add client</h2><p>Create a separate workspace for contacts, templates and campaigns.</p>${form(s,'/add-client',clientFields(s),'Add client')}</section>`:'';
}
function cards(s,clients){
 const items=clients.map((c,i)=>{
   const a=canView(s,'campaigns')?dashboard.workspace(c.id).stats():{};
   if(!canView(s,'conversations')){delete a.unread;delete a.unanswered}
   const initials=c.name.trim().split(/\s+/).slice(0,2).map(v=>Array.from(v)[0]).join('').toUpperCase();
   const metric=(label,n)=>`<div><small>${label}</small><b>${(n??0).toLocaleString('en-US')}</b></div>`;
   return `<form class="card hue${i%5}" method="post" action="/switch-client">
   <input type="hidden" name="client" value="${c.id}"><input type="hidden" name="csrf" value="${s.csrf}">
   <div class="heading"><span class="avatar">${esc(initials)}${a.accent&&/^#[a-f0-9]{6}$/i.test(a.accent)?'<svg width="10" height="10"><circle cx="5" cy="5" r="5" fill="'+a.accent+'"/></svg>':''}</span><div class="actions">${a.demo?'<span class="pill">Includes demo</span>':''}${a.connected==null?'':'<span class="state '+(a.connected?'online':'')+'">'+(a.connected?'Configured':'Setup needed')+'</span>'}</div></div>
   <h2>${esc(c.name)}</h2><div class="metrics" ${a.active==null?'hidden':''}>${metric('Active',a.active)+(a.unread==null?'':metric('Unread',a.unread)+metric('Unanswered',a.unanswered))+metric('Total sent',a.total)}</div>
   <button aria-label="Open ${esc(c.name)}">Open dashboard ${icon('arrow')}</button></form>`;
 }).join('');
 const add=allowed(s,'add-client')?`<a class="card add" href="/settings#add-client"><span>${icon('plus')}</span><b>Add client</b></a>`:'';
 return `<div class="heading"><h1>Clients <span class="pill">${clients.length}</span></h1><a class="btn" href="${hasTab(s,'clients')?'/clients':'/choose'}">Refresh</a></div>
 <p class="subtitle">Choose a client to open their dashboard. Counts show active campaigns and live messages only.</p>
 ${clients.length?'<label>Find a client<input data-filter="form.card" type="search" placeholder="Search client names"></label><output aria-live="polite"></output>':''}
 <div class="cards">${items||'<section>No clients assigned. Contact your administrator.</section>'}${add}</div>`;
}
function webhookInfo(){
 return hooksEnabled?'Webhook enabled at <code>'+esc(publicUrl.origin)+'/webhook</code>. Subscribe to WhatsApp messages in Meta.':'For live receipts and inbound messages, run the HTTPS team server with the webhook settings in the guide. Local demo chats work offline.';
}
function presence(s,active){
 const now=Date.now(), fresh=db.prepare('SELECT * FROM sessions WHERE token=?').get(s.token), prior=db.prepare('SELECT * FROM activity WHERE user_id=?').get(s.user.id);
 const last=Math.max(fresh.active||0,prior?.active||0);
 const seconds=active&&fresh.active&&now-fresh.active<75000?Math.min(30,Math.floor((now-last)/1000)):0;
 db.prepare('UPDATE sessions SET seen=?,active=? WHERE token=?').run(now,active?now:null,s.token);
 db.prepare('INSERT INTO activity VALUES(?,?,?,?) ON CONFLICT(user_id) DO UPDATE SET seen=excluded.seen,active=coalesce(excluded.active,activity.active),seconds=activity.seconds+excluded.seconds').run(s.user.id,now,active?now:null,seconds);
}
function startPresence(){
 for(const form of document.querySelectorAll('form[action="/edit-user"],form[action="/create-user"]')){
   const summary=document.createElement('p');summary.className='notice access-summary';summary.setAttribute('aria-live','polite');
   form.querySelector('button').before(summary);
   const refresh=()=>{
     const checked=[...form.querySelectorAll('[name=cap]:checked')],caps=checked.map(x=>x.value);
     const admin=form.elements.role?.value==='admin',settings=caps.includes('tab_settings');
     const has=k=>caps.includes(k),tabs=checked.filter(x=>x.value.startsWith('tab_')).map(x=>x.parentElement.textContent.trim());
     if(admin)for(const key of ['Campaigns','Templates','WhatsApp chats'])if(!tabs.includes(key))tabs.push(key);
     const clients=admin&&has('allClients')?'All current and future clients':[...form.querySelectorAll('[name=client_id]:checked')].map(x=>x.parentElement.textContent.trim()).join(', ')||'None';
     const actions=[];
     if((admin||has('send'))&&(admin||has('tab_campaigns')))actions.push('Queue and send campaigns');
     if((admin||has('send'))&&(admin||has('tab_conversations')))actions.push('Reply');
     if((admin||has('templates'))&&(admin||has('tab_templates')))actions.push('Submit templates');
     if((admin||has('deleteCampaigns'))&&(admin||has('tab_campaigns')))actions.push('Delete campaigns');
     if((admin||has('contacts'))&&(admin||has('tab_conversations')))actions.push('Manage opt-outs');
     if(settings&&(admin||has('connection')))actions.push('Sender settings');
     if(settings&&admin)actions.push('Aggregate reports and social links');
     if(settings&&(has('addClients')||form.querySelector('[data-retained]')))actions.push('Add clients');
     if(admin&&has('updates'))actions.push('Publish desktop releases');
     summary.textContent=form.elements.enabled&&!form.elements.enabled.checked?'Disabled · No sign-in':'Access on save · '+(admin?'Admin':'Employee')+'\nClients · '+clients+'\nTabs · '+(tabs.join(', ')||'None')+'\nKey actions · '+(actions.join(', ')||'None')+'\nSecurity Center · Owner only';
   };
   form.addEventListener('change',refresh);refresh();
 }
 const theme=document.querySelector('#theme');
 if(theme){
   function apply(dark){
     document.documentElement.classList.toggle('night',dark);
     theme.setAttribute('aria-pressed',String(dark));theme.textContent=dark?'Light mode':'Dark mode';
   }
   try{apply(localStorage.getItem('bs-theme')==='dark')}catch{apply(false)}
   theme.onclick=()=>{
     apply(!document.documentElement.classList.contains('night'));
     try{localStorage.setItem('bs-theme',theme.getAttribute('aria-pressed')==='true'?'dark':'light')}catch{}
   };
 }
 const banner=document.querySelector('#connection');
 const network=ok=>{
   if(!banner)return;
   banner.hidden=false;
   banner.querySelector('span').textContent=ok?'Back online. Refresh to verify current data before retrying.':'Connection lost. Displayed data may be stale. Check history before retrying any action.';
 };
 if(banner){
   banner.querySelector('button').onclick=()=>location.reload();
   banner.querySelector('button:last-child').onclick=()=>banner.hidden=true;
   if(!navigator.onLine)network(false);
   window.addEventListener('offline',()=>network(false));
   window.addEventListener('online',()=>network(true));
 }
 const message=document.querySelector('main > p.notice[role=status]');
 if(message){
   const close=document.createElement('button');close.type='button';close.textContent='Dismiss';close.className='remove';close.onclick=()=>message.remove();message.append(' ',close);
 }
 for(const nav of document.querySelectorAll('nav'))nav.addEventListener('keydown',e=>{
   const links=[...nav.querySelectorAll('a')],i=links.indexOf(e.target);
   if(i<0||e.altKey||e.ctrlKey||e.metaKey)return;
   const target={ArrowRight:(i+1)%links.length,ArrowLeft:(i+links.length-1)%links.length,Home:0,End:links.length-1}[e.key];
   if(Number.isInteger(target)){e.preventDefault();links[target].focus()}
 });
 // Do not reveal a restored client page while revalidating the current session.
 window.addEventListener('pagehide',()=>{document.body.hidden=true});
 window.addEventListener('pageshow',event=>{if(event.persisted)location.reload()});

 for(const input of document.querySelectorAll('input[data-filter]')){
   const state=input.closest('#device-list')?.querySelector('#device-state');
   const update=()=>{
     const term=input.value.trim().toLowerCase();
     let matches=0;
     for(const item of document.querySelectorAll(input.dataset.filter)){
       const value=item.querySelector('h2')?.textContent||item.textContent;
       item.hidden=!value.toLowerCase().includes(term)||!!(state?.value&&item.dataset.state!==state.value);
       if(!item.hidden)matches++;
     }
     const result=input.parentElement.nextElementSibling;
     if(result?.matches('output'))result.textContent=matches+' matching';
   };
   input.addEventListener('input',update);state?.addEventListener('change',update);
 }
 for(const item of document.querySelectorAll('.security form')){
  const op=item.elements.namedItem('op')?.value;
  if(['reset','all','revoke','suspend','out'].includes(op))item.addEventListener('submit',e=>{
   const target=item.closest('article')?.querySelector('b')?.textContent||'all accounts';
   if(!confirm(item.querySelector('button').textContent+' · '+target+'? Affected sessions will be closed.'))e.preventDefault();
  });
 }
 const local=document.querySelector('#pc-owner');
 if(local){
   const port=sessionStorage.getItem('desktopPort');
   if(/^\d{1,5}$/.test(port)&&Number(port)>0&&Number(port)<=65535){
     local.querySelector('a').href='http://127.0.0.1:'+port+'/pc-login';local.hidden=false;
   }
 }
 const csrf=document.querySelector('meta[name="bs-csrf"]')?.content;
 if(!csrf)return;
 let last=Date.now();
 for(const event of ['pointerdown','keydown','wheel','touchstart'])document.addEventListener(event,()=>{last=Date.now();},{passive:true});
 const ping=()=>void fetch('/presence',{method:'POST',body:new URLSearchParams({csrf,epoch:document.querySelector('meta[name=access-epoch]')?.content||'',active:document.visibilityState==='visible'&&document.hasFocus()&&Date.now()-last<120000?'1':'0'})}).then(r=>{if(r.status===409||r.status===401||r.status===403||r.redirected){document.body.replaceChildren();location.replace('/')}else if(!r.ok)network(false)}).catch(()=>network(false));
 ping();setInterval(ping,30000);document.addEventListener('visibilitychange',ping);window.addEventListener('online',ping);
}

function profilePage(s){
 if(s.user.temporary)return '<section><h1>Change temporary password</h1>'+form(s,'/password',pass('current','Current password',true)+pass('next','New password'),'Change password')+'</section>';
 const rows=db.prepare('SELECT * FROM tickets WHERE user_id=? ORDER BY id DESC').all(s.user.id);
 return '<h1>My profile</h1><div class="grid"><section><h2>'+esc(s.user.name)+'</h2><p>'+esc(s.user.username)+' · '+esc(s.user.role)+'</p>'+
 form(s,'/password',pass('current','Current password',true)+pass('next','New password'),'Change password')+'</section>'+
 '<section><h2>Contact the administrator</h2>'+form(s,'/ticket','<label>Request<select name="kind"><option value="password">Password change</option><option value="info">Profile information change</option><option value="help">Support ticket</option></select></label><label>Details<textarea name="message" required maxlength="1500"></textarea></label>','Send request')+'</section></div>'+
 '<section><h2>My requests</h2>'+rows.map(t=>'<p><b>'+esc(t.kind)+'</b> · '+date(t.time)+' · '+(t.reply?'Resolved':'Open')+'<br>'+esc(t.message)+(t.reply?'<br>Admin: '+esc(t.reply):'')+'</p>').join('')+'</section>';
}
function permissions(user,profiles,s){
 const cap=user?[...navigation(user)]:JSON.parse('["tab_clients","tab_profile","tab_settings"]'), access=JSON.parse(user?.clients||'[]');
 const nav='<fieldset><legend>Navigation · client tabs open inside a client</legend>'+Object.entries(tabsAccess).map(([id,label])=>'<label><input type="checkbox" name="cap" value="tab_'+id+'"'+(cap.includes('tab_'+id)?' checked':'')+'> '+label+'</label>').join('')+'<small>Employees with Team see a directory. History shows their own activity. Only admins and the owner can import or export contacts.</small></fieldset>';
 return nav+(!owner(s)&&cap.includes('addClients')?'<small data-retained>Add clients grant retained by owner</small>':'')+(owner(s)?'<label><input type="checkbox" name="cap" value="updates"'+(cap.includes('updates')?' checked':'')+'> Manage desktop releases (admins only)</label>':'')+'<fieldset><legend>Account permissions</legend><small>Admins have all client actions except Add clients by default. Settings is required for client and sender changes.</small>'+Object.entries(caps).filter(([key])=>key!=='addClients'||owner(s)).map(([id,label])=>'<label><input type="checkbox" name="cap" value="'+id+'"'+(cap.includes(id)?' checked':'')+'> '+esc(label)+'</label>').join('')+
 '</fieldset><fieldset><legend>Assigned clients</legend>'+(owner(s)?'<label><input type="checkbox" name="cap" value="allClients"'+(cap.includes('allClients')?' checked':'')+'> All current and future clients (admin only)</label>':'')+profiles.map(c=>'<label><input type="checkbox" name="client_id" value="'+c.id+'"'+(access.includes(c.id)?' checked':'')+'> '+esc(c.name)+'</label>').join('')+'</fieldset>';
}
function teamPage(s){
 const profiles=clientsFor(s.user);
  const matches=profiles.filter(c=>c.name.trim().toLowerCase()==='samer'),samer=matches.length===1?matches[0]:null;
  const presets='<label>Employee preset<select id="employee-preset"><option value="">Custom</option><option value="inbox">Inbox only</option><option value="marketing">Marketing employee</option>'+
    (samer?'<option value="samer" data-client="'+esc(samer.id)+'">Samer employee</option>':'')+
    '</select></label><small>Check assigned clients and permissions before saving. Only the owner can import contacts or export recipient numbers.</small>';
 if(!admin(s)){
   const visible=db.prepare('SELECT * FROM users WHERE enabled=1 ORDER BY name').all().map(u=>{
     const shared=clientsFor(u).filter(c=>profiles.some(p=>p.id===c.id));
     return shared.length?'<article><h3>'+esc(u.name)+'</h3>'+esc(u.role)+'<small>'+esc(shared.map(c=>c.name).join(', '))+'</small></article>':'';
   }).join('');
   return '<h1>Team</h1><div class="grid">'+visible+'</div>';
 }
 const roles=current=>owner(s)?'<label>Role<select name="role"><option value="employee">Employee</option><option value="admin"'+(current==='admin'?' selected':'')+'>Admin</option></select></label>':'';
 const rows=db.prepare('SELECT * FROM users ORDER BY username').all().map(user=>{
  if(!manages(s,user)&&!allClients(s.user))return '';
  const editable=user.role!=='owner'&&manages(s,user);
  const record=owner(s)?db.prepare('SELECT * FROM activity WHERE user_id=?').get(user.id):null;
  const counts=owner(s)?Object.fromEntries(db.prepare("SELECT action,sum(CASE WHEN action='messages-queued' THEN CAST(detail AS INTEGER) ELSE 1 END) n FROM audit WHERE user_id=? AND action IN ('campaign-created','template-created','template-submitted','messages-queued','message-accepted') GROUP BY action").all(user.id).map(row=>[row.action,row.n])):{};
  const now=Date.now();
  const state=!user.enabled?'Deactivated':!record?.seen||now-record.seen>75000?'Offline':record.active&&now-record.active<=75000?'Active in app':'Idle';
  const id='<input type="hidden" name="id" value="'+user.id+'">';
  return '<article><h3>'+esc(user.name)+'</h3><p>'+esc(user.username)+' · '+esc(user.role)+' · '+(user.enabled?'Enabled':'Disabled')+'</p>'+
   (owner(s)?'<details><summary>Effective access and workload</summary><p>'+esc(user.enabled&&!user.temporary?[...Object.keys(actions),'manage-chat','import','export','brand'].filter(a=>allowed({user},a)).join(', '):'No active access')+'</p>'+clientsFor(user).map(c=>{
    const w=dashboard.workspace(c.id).workload(user.id);
    return '<p>'+esc(c.name)+' · '+w.assigned+' assigned · '+w.unresolved+' unresolved · Median first reply, 30 days · '+(w.median===null?'No sample':w.median+' s ('+w.n+')')+'</p>';
   }).join('')+'</details>':'')+
   (owner(s)?'<p>'+state+' · '+Math.round((record?.seconds||0)/60)+' estimated active minutes</p><small>Last seen '+date(record?.seen)+'</small><p>Campaigns '+(counts['campaign-created']||0)+' · Messages queued '+(counts['messages-queued']||0)+' · Templates '+(counts['template-created']||0)+' · Submitted '+(counts['template-submitted']||0)+' · Meta accepted '+(counts['message-accepted']||0)+'</p><a href="/history?user='+user.id+'">View history</a>':'')+
   (editable?'<details><summary>Edit access</summary>'+form(s,'/edit-user',id+input('name','Display name','text',user.name)+roles(user.role)+'<label><input type="checkbox" name="enabled"'+(user.enabled?' checked':'')+'> Enabled</label>'+permissions(user,profiles,s),'Save access')+
    form(s,'/reset-user',id+pass('password','New temporary password'),'Reset password')+'</details>':'')+'</article>';
 }).join('');
 const tickets=db.prepare('SELECT t.*,u.username FROM tickets t JOIN users u ON u.id=t.user_id WHERE reply IS NULL ORDER BY t.id DESC').all().filter(t=>allClients(s.user)||manages(s,getUser(t.user_id)));
 return '<h1>Team</h1><div class="grid"><section><h2>Create team account</h2>'+form(s,'/create-user',input('username','Username')+input('name','Display name')+pass('password','Temporary password')+roles('employee')+presets+permissions(null,profiles,s),'Create account')+'</section>'+
 '<section><h2>Open requests</h2>'+(tickets.map(t=>'<article><b>'+esc(t.username)+' · '+esc(t.kind)+'</b><p>'+esc(t.message)+'</p>'+form(s,'/resolve-ticket','<input type="hidden" name="id" value="'+t.id+'"><label>Reply<textarea name="reply" maxlength="1500" required></textarea></label>','Reply and close')+'</article>').join('')||'<p>No open requests.</p>')+'</section></div><label>Find team members or activity<input type="search" data-filter="#staff article"></label><output></output><div class="grid" id="staff">'+rows+'</div>';
}
const backupRoot=process.env.BLACKSWAN_BACKUP_DIR||'backups';
mkdirSync(backupRoot,{recursive:true,mode:0o700});
// Single-page, numeric-only report. No embedded HTML, external resources or customer text.
function totalsPDF(totals,query){
 const period=['from','until'].map(k=>query.get(k)?new Date(query.get(k)).toISOString().slice(0,10):'open');
 const labels={entries:'Audience entries',people:'Unique people',attempts:'Attempts',sent:'Sent',received:'Received',opened:'Read',rejected:'Rejected',uncertain:'Uncertain',provider_failed:'Provider failures',answered:'Answered',read_pct:'Read / received (%)',response_pct:'Answered / entries (%)',estimated_usd:'Estimated USD'};
 const text=(x,y,size,value)=>'BT /F1 '+size+' Tf '+x+' '+y+' Td ('+String(value).replace(/[()\\]/g,'\\$&')+') Tj ET\n';
 let stream='0.06 0.14 0.20 rg 0 738 595 104 re f 1 1 1 rg\n'+text(42,804,11,'BLACKSWAN   /   WHATSAPP MARKETING')+text(42,762,25,'Campaign performance')+
 '0.08 0.18 0.24 rg\n'+text(42,705,11,'Created UTC    '+period.join('   to   ')+'    /    End excluded')+text(42,684,10,'Campaign selection    '+(query.getAll('campaign_ids').length||'All')+'    /    Demo campaigns excluded');
 let y=639;
 for(const [k,label] of Object.entries(labels)){
  stream+='0.83 0.89 0.91 RG 42 '+(y-10)+' m 550 '+(y-10)+' l S\n'+text(42,y,12,label)+text(437,y,12,totals[k]??'Unavailable');
  y-=36;
 }
 stream+=text(42,134,10,'Cost uses the current estimate per attempt. A missing rate or denominator is unavailable.')+text(42,108,10,'Generated '+new Date().toISOString());
 const objects=['<< /Type /Catalog /Pages 2 0 R >>','<< /Type /Pages /Kids [3 0 R] /Count 1 >>','<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>','<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>','<< /Length '+stream.length+' >>\nstream\n'+stream+'endstream'];
 let out='%PDF-1.4\n',xref='xref\n0 6\n0000000000 65535 f \n';
 objects.forEach((obj,i)=>{xref+=String(out.length).padStart(10,'0')+' 00000 n \n';out+=(i+1)+' 0 obj\n'+obj+'\nendobj\n'});
 return Buffer.from(out+xref+'trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n'+out.length+'\n%%EOF\n','ascii');
}
function healthMark(file){
 if(publicUrl)try{return stamp(statSync('/var/lib/blackswan-health/'+file).mtimeMs)}catch{}
 return 'Unknown';
}
function verifiedSnapshot(name){
 if(!/^snapshot-[0-9T.-]+Z-[a-f0-9]{8}$/.test(name))return 'Unknown';
 try{return JSON.parse(readFileSync(join(backupRoot,name,'manifest.json'),'utf8')).verified?'Passed at creation':'Unknown'}catch{return 'Missing'}
}
function snapshot(){
 const name='snapshot-'+new Date().toISOString().replace(/[:.]/g,'-')+'-'+randomUUID().slice(0,8), pending=join(backupRoot,'.'+name);
 mkdirSync(pending,{mode:0o700});
 const files=readdirSync('data').filter(n=>/^(profiles|campaigns|client-[0-9a-f-]{36})\.db$/.test(n)).sort();
 for(const file of files){
  const source=new DatabaseSync(join('data',file));
  try{source.prepare('VACUUM INTO ?').run(join(pending,file));}finally{source.close();}
 }
 const copied=new DatabaseSync(join(pending,'profiles.db'));
 try{copied.exec('DELETE FROM sessions');}finally{copied.close();}
 for(const file of files){
  const copy=new DatabaseSync(join(pending,file),{readOnly:true});
  try{if(!copy.prepare("SELECT 1 FROM sqlite_master WHERE type='table' LIMIT 1").get()||copy.prepare('PRAGMA quick_check').get().quick_check!=='ok')throw Error('Snapshot check failed');}finally{copy.close()}
 }
 writeFileSync(join(pending,'manifest.json'),JSON.stringify({files,verified:true,created:new Date().toISOString()}),{mode:0o600});
 renameSync(pending,join(backupRoot,name));
 // Existing Team installations retain all local snapshots until the operator opts in.
 if(publicUrl&&process.env.BLACKSWAN_PRUNE_LOCAL_7D==='1'){
  for(const dir of readdirSync(backupRoot))if(/^snapshot-\d{4}-[0-9T-]+Z-[0-9a-f]{8}$/.test(dir)&&statSync(join(backupRoot,dir)).mtimeMs<Date.now()-7*86400000)rmSync(join(backupRoot,dir),{recursive:true});
 }
 return name;
}
function automaticBackup(){
 if(!ownerExists())return;
 try{audit(null,'backup-created','',snapshot());}
 catch(error){console.error('Backup failed:',error.message);alertOwner(null,'backup-failed','Check server logs and backup storage.');}
}
let polling=false,lastWorker=0;
setInterval(async()=>{
 if(polling)return;
 polling=true;
 try{await dashboard.tick();lastWorker=Date.now()}catch{audit(null,'worker-failed')}finally{polling=false}
},5000).unref();
let nextSnapshot=Date.now()+1800000;
setInterval(()=>{nextSnapshot=Date.now()+1800000;automaticBackup()},1800000).unref();
setInterval(()=>db.prepare('DELETE FROM sessions WHERE expiry<?').run(Date.now()),3600000).unref();
function historyPage(s,q){
 if(!owner(s)){
   const ids=clientsFor(s.user).map(c=>c.id);
   const rows=db.prepare('SELECT * FROM audit WHERE user_id=? ORDER BY id DESC LIMIT 250').all(s.user.id).filter(a=>!a.client||ids.includes(a.client)).slice(0,50);
   return '<h1>My history</h1><section>'+rows.map(a=>'<p>'+date(a.time)+' · '+esc(a.action.replaceAll('-',' '))+' · '+esc(hideMobile(a.detail))+'</p>').join('')+'</section>';
 }
 const user=number(q.get('user')),action=q.get('action')||'',page=Math.max(1,Math.min(1000000,number(q.get('page'))));
 const rows=db.prepare(`SELECT a.*,u.username,p.name AS client_name FROM audit a LEFT JOIN users u ON u.id=a.user_id LEFT JOIN profiles p ON p.id=a.client
 WHERE (?=-1 OR coalesce(a.user_id,0)=?) AND (?='' OR a.action=?) ORDER BY a.id DESC LIMIT 51 OFFSET ?`).all(user,user,action,action,(page-1)*50);
 const option=(value,label,current)=>`<option value="${esc(value)}"${value===current?' selected':''}>${esc(label)}</option>`;
 const users=db.prepare('SELECT id,name,username FROM users ORDER BY username').all().map(u=>option(u.id,u.name+' · '+u.username,user)).join('');
 const actions=db.prepare('SELECT DISTINCT action FROM audit ORDER BY action').all().map(r=>option(r.action,r.action.replaceAll('-',' '),action)).join('');
 const backups=readdirSync(backupRoot,{withFileTypes:true}).filter(entry=>entry.isDirectory()&&/^snapshot-\d{4}/.test(entry.name)).map(entry=>entry.name).sort().reverse();
 const link=(label,n)=>`<a class="btn" href="/history?${esc(new URLSearchParams({user:user<0?'':user,action,page:n}))}">${label}</a>`;
 return `<h1>History</h1><section><form class="filters" action="/history">
 <label>User<select name="user"><option value="">All users</option>${option(0,'System',user)+users}</select></label>
 <label>Action<select name="action"><option value="">All actions</option>${actions}</select></label><button>Apply filters</button><a class="btn" href="/history">Reset</a></form>
 <div class="scroll"><table><thead><tr><th>Time</th><th>User</th><th>Client</th><th>Action</th><th>Details</th></tr></thead><tbody>
 ${rows.slice(0,50).map(r=>`<tr><td>${date(r.time)}</td><td>${esc(r.username||'System')}</td><td>${esc(r.client_name||'—')}</td><td>${esc(r.action.replaceAll('-',' '))}</td><td>${esc(r.detail)}</td></tr>`).join('')||'<tr><td colspan="5">No matching actions.</td></tr>'}
 </tbody></table></div><div class="actions">${page>1?link('Previous',page-1):''}${rows.length>50?link('Next',page+1):''}</div></section>
 <section><h2>Server backups</h2><p>Latest snapshot · ${esc(backups[0]||'Waiting for the first backup')}</p>${form(s,'/backup','','Back up now')}</section>`;
}
function accessValues(data,s,existing=null){
 const role=val(data,'role')||'employee', name=val(data,'name');
 if(!['employee','admin'].includes(role)||(role==='admin'&&!owner(s)))throw Error('You cannot assign this role.');
 if(!name||name.length>80)throw Error('Enter a display name up to 80 characters.');
 const choices=clientsFor(s.user).map(c=>c.id);
 return [name,role,JSON.stringify([...new Set(['navigation563'].concat(data.getAll('cap').filter(c=>(Object.hasOwn(caps,c)&&(owner(s)||c!=='addClients'))||(c.startsWith('tab_')&&Object.hasOwn(tabsAccess,c.slice(4)))||(owner(s)&&role==='admin'&&['allClients','updates'].includes(c))).concat(!owner(s)&&existing&&JSON.parse(existing.cap).includes('addClients')?['addClients']:[])))]),
 JSON.stringify([...new Set(data.getAll('client_id'))].filter(c=>choices.includes(c))),existing?Number(data.has('enabled')):1];
}
function editable(s,id){
 const user=getUser(id);
 if(!user||user.role==='owner'||!manages(s,user)||(!owner(s)&&setting('suspended:'+id)))throw Error('You cannot manage this account.');
 return user;
}
const accountPaths=new Set(['/logout','/password','/ticket','/create-user','/edit-user','/reset-user','/resolve-ticket','/backup']);
async function account(route,data,s,res){
 const id=s.user.id;
 if(route==='/logout'){
  db.prepare('DELETE FROM sessions WHERE token=?').run(s.token);
  res.setHeader('Set-Cookie',cookie('',false,true));audit(id,'sign-out');return '/';
 }
 if(route==='/password'){
  const current=data.get('current')||'',next=checkPassword(data.get('next')||'');
  if(current.length>128||!await matches(current,s.user.password))throw Error('Incorrect current password.');
  if(next===current)throw Error('Choose a different password.');
  const encoded=await passwordHash(next);
  if(!one('SELECT 1 FROM sessions WHERE token=?',s.token)||!getUser(id)?.enabled||getUser(id).password!==s.user.password)throw Error('Sign in again.');
  db.prepare('UPDATE users SET password=?,temporary=0 WHERE id=?').run(encoded,id);
  db.prepare('DELETE FROM sessions WHERE user_id=?').run(id);
  const updated=getUser(id);
  signIn(res,updated,!!s.remember,s.client,s.device);audit(id,'password-changed');return landing({user:updated});
 }
 if(route==='/ticket'){
  const kind=val(data,'kind'),message=val(data,'message');
  if(!['password','info','help'].includes(kind)||!message||message.length>1500)throw Error('Enter a request of up to 1,500 characters.');
  db.prepare('INSERT INTO tickets(user_id,kind,message,time) VALUES(?,?,?,?)').run(id,kind,message,Date.now());
  audit(id,'ticket-opened','',kind);return '/profile';
 }
 if(!admin(s))throw Error('Administrator permission required.');
 if(route==='/create-user'){
  const username=checkUsername(val(data,'username')),encoded=await passwordHash(checkPassword(data.get('password')||''));
  if(db.prepare('SELECT 1 FROM users WHERE username=?').get(username))throw Error('That username already exists.');
  db.prepare('INSERT INTO users(username,name,role,cap,clients,enabled,password) VALUES(?,?,?,?,?,?,?)').run(username,...accessValues(data,s),encoded);
  audit(id,'user-created','',username);
 }else if(route==='/edit-user'){
  const user=editable(s,number(val(data,'id'))),values=accessValues(data,s,user);
  db.prepare('UPDATE users SET name=?,role=?,cap=?,clients=?,enabled=? WHERE id=?').run(...values,user.id);
  db.prepare('DELETE FROM sessions WHERE user_id=?').run(user.id);
  audit(id,'permissions-updated','',user.username);
 }else if(route==='/reset-user'){
  const user=editable(s,number(val(data,'id'))),encoded=await passwordHash(checkPassword(data.get('password')||''));
  db.prepare('UPDATE users SET password=?,temporary=1 WHERE id=?').run(encoded,user.id);
  db.prepare('DELETE FROM sessions WHERE user_id=?').run(user.id);
  audit(id,'password-reset','',user.username);
 }else if(route==='/resolve-ticket'){
  const ticket=number(val(data,'id')),reply=val(data,'reply');
  const target=db.prepare('SELECT user_id FROM tickets WHERE id=?').get(ticket);
  if(!target||(!allClients(s.user)&&!manages(s,getUser(target.user_id))))throw Error('Request unavailable.');
  if(!reply||reply.length>1500||!db.prepare('UPDATE tickets SET reply=? WHERE id=? AND reply IS NULL').run(reply,ticket).changes)throw Error('Enter a reply for an open ticket.');
  audit(id,'ticket-resolved','',String(ticket));
 }else if(route==='/backup'&&owner(s)){
  audit(id,'backup-created','',snapshot());return '/history';
 }else throw Error('Action unavailable.');
 return '/team';
}

const seedPath=process.env.BLACKSWAN_OWNER_FILE;
if(seedPath&&!ownerExists()){
 const seed=JSON.parse(readFileSync(seedPath,'utf8'));
 if(!/^[0-9a-f]{32}:[0-9a-f]{128}$/.test(seed.password_hash))throw Error('Invalid owner setup file.');
 db.prepare("INSERT INTO users(username,name,role,cap,clients,password) VALUES(?,?,'owner','[]','[]',?)").run(checkUsername(seed.username),String(seed.name).slice(0,80),seed.password_hash);
 audit(null,'owner-initialized');
}
if(publicUrl&&!ownerExists())throw Error('Set BLACKSWAN_OWNER_FILE for the first hosted startup.');
let origin=publicUrl?.origin||'http://127.0.0.1:'+port;
const throttles=new Map();
function allowedAttempt(key,max){
 const now=Date.now(), prior=throttles.get(key);
 if(!prior&&throttles.size>=20000)return false;
 if(!prior||prior.until<now){throttles.set(key,{until:now+900000,count:1});return true;}
 return ++prior.count<=max;
}
setInterval(()=>{for(const [key,item] of throttles)if(item.until<Date.now())throttles.delete(key);},900000).unref();
async function body(req,limit){
 const chunks=[];let bytes=0;
 for await(const chunk of req){bytes+=chunk.length;if(bytes>limit)throw Error('Request too large.');chunks.push(chunk);}
 return new URLSearchParams(Buffer.concat(chunks).toString('utf8'));
}
const hooksEnabled=!!(publicUrl&&process.env.BLACKSWAN_WEBHOOK_VERIFY_TOKEN&&process.env.BLACKSWAN_META_APP_SECRET);
async function webhook(req,res,url){
 if(!hooksEnabled)return res.writeHead(404).end();
 const q=url.searchParams;
 if(req.method==='GET'&&q.get('hub.mode')==='subscribe'&&q.get('hub.verify_token')===process.env.BLACKSWAN_WEBHOOK_VERIFY_TOKEN&&/^\d+$/.test(q.get('hub.challenge')||''))return res.writeHead(200,{'Content-Type':'text/plain'}).end(q.get('hub.challenge'));
 const sig=req.headers['x-hub-signature-256'];
 if(req.method!=='POST'||!/^sha256=[a-f0-9]{64}$/.test(sig||''))return res.writeHead(403).end();
 const chunks=[];let size=0;
 for await(const chunk of req){size+=chunk.length;if(size>4000000)return res.writeHead(413).end();chunks.push(chunk);}
 const bytes=Buffer.concat(chunks),expected=createHmac('sha256',process.env.BLACKSWAN_META_APP_SECRET).update(bytes).digest();
 if(!timingSafeEqual(expected,Buffer.from(sig.slice(7),'hex')))return res.writeHead(403).end();
 try{
   const payload=JSON.parse(bytes);
   for(const entry of payload.entry||[])for(const change of entry.changes||[]){
     if(change.field==='message_template_status_update'&&entry.id){
       for(const c of db.prepare('SELECT id FROM profiles WHERE waba=?').all(String(entry.id)))dashboard.workspace(c.id).templateEvent(change.value,entry.time);
       continue;
     }
     if(change.field!=='messages'||!change.value?.metadata?.phone_number_id)continue;
     const client=db.prepare('SELECT id,waba FROM profiles WHERE sender=?').get(change.value.metadata.phone_number_id);
     if(client&&(!client.waba||client.waba===entry.id))dashboard.workspace(client.id).ingest(change.value);
   }
   set('lastWebhook',Date.now());
   return res.writeHead(200).end('OK');
 }catch{return res.writeHead(400).end();}
}
function validatedOrigin(value){
 const u=URL.parse(value);
 if(!u||u.protocol!=='https:'||u.href!==u.origin+'/'||u.username||u.password)throw Error('Enter an HTTPS server address without a path.');
 return u.origin;
}
async function checkHost(value){
 const host=validatedOrigin(value);
 const response=await fetch(host+'/blackswan-team-status',{redirect:'error',signal:AbortSignal.timeout(7000)});
 if(!response.ok||!/^BlackSwan-Team\/(?:5\.(?:[6-9]|[1-9]\d+)|(?:[6-9]|[1-9]\d+)\.\d+)$/.test(await response.text()))throw Error('Update the team server to version 5.6 and check the address.');
 return host;
}
const VERSION='5.6.5';
const bootKey=random();
const json=(res,obj)=>res.writeHead(200,{'Content-Type':'application/json'}).end(JSON.stringify(obj));
const updateRoutes=publicUrl?updateCenter({verifyFactor,matches,alertOwner,db,audit,esc,session,origin,layout,body,allowedAttempt}):null;
function updatePanel(s){
 return '';
}
async function startupInfo(res){
 const address=serverAddress();
 if(!address)return json(res,{next:'/resume'});
 let host;
 try{host=await checkHost(address)}catch{return json(res,{error:'Could not reach the team server. Check your connection and try again.'})}
 // This hint only affects routing. No session, identity or login token travels in the URL.
 const resumed=process.env.BS_NEW===VERSION&&/^[a-f0-9]{32}$/.test(process.env.BS_BOOT_ID||'');
 const next=host+'/desktop-entry#'+new URL(origin).port+(resumed?'~updated':'');
 try{
  const release=await offer(host,VERSION);
  const failed=existsSync('last-update-error.txt')&&release&&readFileSync('last-update-error.txt','utf8').split('\n')[0]===release.version;
  if(failed||!release)rmSync('last-update-error.txt',{force:true});
  const device=await report(host,VERSION,failed?'failed':release?'pending':'ready',release?.version);
  return json(res,{next,release,device,failed:!!failed});
 }catch{
  void report(host,VERSION,'failed');
  return json(res,{error:'The desktop update check failed. Check your connection or contact the owner.'});
 }
}
let installing=false;
async function downloadUpdate(data,res){
 if(installing||data.get('key')!==bootKey||!serverAddress()||dashboard.busy())return res.writeHead(409).end();
 installing=true;
 const file=join(process.cwd(),'BlackSwan-'+randomUUID()+'.download');
 const progress=obj=>res.write(JSON.stringify(obj)+'\n');
 res.writeHead(200,{'Content-Type':'application/x-ndjson'});
 let host,m,started=false;
 try{
  host=validatedOrigin(serverAddress());m=await offer(host,VERSION);
  if(!m||m.sha256!==data.get('digest'))throw Error();
  void report(host,VERSION,'downloading',m.version);
  await receive(host,m,file,obj=>{if(res.destroyed)throw Error();progress(obj)});
  const still=await offer(host,VERSION);
  if(res.destroyed||still?.sha256!==m.sha256||dashboard.busy())throw Error();
  await report(host,VERSION,'installing',m.version);
  progress({install:true});
  await handoff(file,m,VERSION);started=true;
 }catch{
  if(host)void report(host,VERSION,'failed',m?.version);
  if(!res.destroyed)progress({error:'Could not complete the verified download.'});
 }finally{
  if(!started){rmSync(file,{force:true});installing=false}res.end();
 }
}
function splash(bridge=false){
 const failure=desktop&&existsSync('update-error.txt');
 if(failure)renameSync('update-error.txt','last-update-error.txt');
 return layout('Welcome',`<div class="splash" data-bridge="${Number(bridge)}" data-failure="${Number(failure)}" data-key="${bootKey}">
 <img class="swan" src="/brand.png" width="320" height="320" alt="BlackSwan">
 <div class="launch" aria-live="polite"><small class="opening" id="step">Opening BlackSwan…</small>
 <section id="offer" hidden><h2></h2><p></p><progress aria-label="Download progress" max="100" value="0" hidden></progress><small></small>
 <div class="actions"><button id="download">Download &amp; install</button><button class="remove" id="skip">Later</button></div></section></div>

 </div><script src="/launch.js"></script>`);
}
async function launch(){
 const $=s=>document.querySelector(s),root=$('.splash'),step=$('#step'),offer=$('#offer'),download=$('#download'),skip=$('#skip'),bar=$('progress'),detail=$('#offer small');
 if(root.dataset.bridge==='1'){
   const [port,reason]=location.hash.slice(1).split('~');try{sessionStorage.setItem('desktopPort',port);}catch{}
   location.replace(reason==='updated'?'/resume?afterUpdate=1':'/resume');return;
 }
 const pause=new Promise(r=>setTimeout(r,matchMedia('(prefers-reduced-motion: reduce)').matches?100:1260));
 let info;
 try{info=await (await fetch('/startup-info')).json();}catch{info={error:'Connection lost. Try opening BlackSwan again.'};}
 await pause;
 const go=()=>location.replace(info.next||'/start');
 if(!info.error&&!info.warning&&!info.release&&root.dataset.failure!=='1'){go();return;}
 step.hidden=true;offer.hidden=false;offer.setAttribute('aria-labelledby','update-title');$('#offer h2').id='update-title';
 const m=info.release;
 const problem=info.error||info.warning||((info.failed||root.dataset.failure==='1')?'The previous installation did not complete. Your existing app was retained. Retry or contact your administrator.':'');
 $('#offer h2').textContent=m?(m.rollback?'Restoring ':'BlackSwan ')+m.version+(m.mandatory?' · Required':' is available'):info.error?'Server unavailable':'Update unavailable';
 $('#offer p').textContent=problem||(m.notes||'A new desktop version is ready.');
 skip.onclick=go;
 if(!m){
   download.hidden=true;skip.textContent=info.next?'Continue':'Try again';
   if(info.error&&location.hostname==='127.0.0.1'){
    download.hidden=false;download.textContent='Sign in on this PC';download.onclick=()=>location.replace('/pc-login');
   }
   return;
 }
 const mb=n=>(n/1048576).toFixed(1)+' MB';
 skip.hidden=m.mandatory;
 detail.textContent=mb(m.bytes)+' · The app will restart automatically.';
 let downloading=false;
 download.onclick=async()=>{
   if(downloading)return;
   downloading=true;bar.value=0;
   bar.hidden=false;download.hidden=skip.hidden=true;

   detail.textContent='Starting download…';
   let installing=false;
   try{
     const r=await fetch('/download-update',{method:'POST',body:new URLSearchParams({key:root.dataset.key,digest:m.sha256})});
     if(!r.ok)throw Error();
     const reader=r.body.pipeThrough(new TextDecoderStream()).getReader();
     let pending='';
     for(;;){
       const {done,value}=await reader.read();
       if(done)break;
       const lines=(pending+value).split('\n');pending=lines.pop();
       for(const line of lines){
         const e=JSON.parse(line);
         if(e.error){installing=false;throw Error();}
         if(e.install){installing=true;detail.textContent='Verified. Installing and restarting…';continue;}
         bar.value=e.percent;detail.textContent=e.percent+'% · '+mb(e.received)+' of '+mb(m.bytes);
       }
     }
     if(!installing)throw Error();
   }catch{
     downloading=false;
     detail.textContent='Update failed. Check your connection and folder permissions.';
     bar.hidden=true;skip.hidden=m.mandatory;skip.textContent='Later';download.hidden=false;download.textContent='Try again';

   }
 };
 if(m.mandatory&&!info.failed&&root.dataset.failure!=='1')download.click();
}
const server=http.createServer(async(req,res)=>{
 res.setHeader('Cache-Control','no-store');
 res.setHeader('X-Content-Type-Options','nosniff');
 // Chromium can omit the Origin on a top-level form POST under no-referrer.
 // Preserve the origin for the same-site form while suppressing external referrers.
 res.setHeader('Referrer-Policy','same-origin');
 res.setHeader('Content-Security-Policy',"default-src 'none'; style-src 'unsafe-inline'; script-src 'self'; connect-src 'self'; img-src 'self' blob:; media-src 'self'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'");
 let s,destination='/';
 try{
  if(req.headers.host!==new URL(origin).host||!req.url?.startsWith('/')||req.url.startsWith('//'))return res.writeHead(403).end();
  const url=new URL(req.url,origin), route=url.pathname;
  if(updateRoutes&&(route==='/updates'||route==='/updates.js'||route.startsWith('/updates/')||route.startsWith('/desktop-release/v2')||route==='/desktop-report'))return await updateRoutes(req,res,route,session(req));
  if(route==='/webhook')return await webhook(req,res,url);
  if(req.method==='GET'&&route==='/blackswan-team-status')return res.writeHead(200,{'Content-Type':'text/plain; charset=utf-8'}).end('BlackSwan-Team/5.6');
  if(req.method==='GET'&&route==='/brand.png')return res.writeHead(200,{'Content-Type':'image/png'}).end(logo);
  if(req.method==='GET'){
   if(publicUrl&&route==='/desktop-release')return res.writeHead(204).end();
   if(route==='/start'||route==='/desktop-entry')return html(res,splash(route==='/desktop-entry'));
   if(route==='/launch.js')return res.writeHead(200,{'Content-Type':'text/javascript'}).end('('+launch.toString()+')()');
   if(route==='/startup-info')return await startupInfo(res);
  }
  s=session(req);
  if(req.method==='POST'){
   if(req.headers.origin!==origin||!req.headers['content-type']?.startsWith('application/x-www-form-urlencoded'))return html(res,layout('Request blocked','<section><h1>This request could not be verified</h1><p>Open the sign-in page again and retry.</p><a href="/start">Back to log in</a></section>'),403);
   const data=await body(req,route==='/save-draft'?23000000:['/import','/import-preview'].includes(route)?6000000:24000);
   if(route==='/download-update'&&desktop)return await downloadUpdate(data,res);
   if(installing&&['/batch','/test','/reply'].includes(route))return res.writeHead(409).end();
   if(route==='/server-address'){
    s=session(req);
    if(!desktop||!s||!owner(s)||s.user.temporary||data.get('csrf')!==s.csrf)return res.writeHead(403).end();
    const address=val(data,'address');
    try{
     const host=address?await checkHost(address):'';
     if(session(req)?.user.role!=='owner')return res.writeHead(403).end();
     writeFileSync(addressFile+'.new',host);renameSync(addressFile+'.new',addressFile);
     audit(s.user.id,'server-updated');
     if(host){
       db.prepare('DELETE FROM sessions WHERE token=?').run(s.token);
       res.setHeader('Set-Cookie',cookie('',false,true));
     }
     return redirect(res,'/start');
    }catch{return html(res,layout('Team server',serverSettings(s),s,'Could not verify the address. Use an HTTPS BlackSwan 5.6 server.'),400);}
   }
   if(route==='/setup'&&!publicUrl&&!ownerExists()&&!serverAddress()){
    const username=checkUsername(val(data,'username')),encoded=await passwordHash(checkPassword(data.get('password')||''));
    if(ownerExists())return res.writeHead(409).end();
    const created=db.prepare("INSERT INTO users(username,name,role,cap,clients,password,temporary) VALUES(?,?,'owner','[]','[]',?,0)").run(username,username,encoded);
    signIn(res,getUser(created.lastInsertRowid),data.has('remember'));audit(Number(created.lastInsertRowid),'owner-initialized');automaticBackup();
    return redirect(res,landing({user:getUser(created.lastInsertRowid)}));
   }
   if(route==='/factor'&&publicUrl)return finishFactor(req,res,data);
   if(route==='/login'){
    const pc=desktop&&data.has('pc_owner');
    const username=val(data,'username'),pwd=data.get('password')||'';
    if(!/^[a-z0-9_.-]{2,40}$/i.test(username)||pwd.length>128||!allowedAttempt('ip:'+(publicUrl&&process.env.BLACKSWAN_PROXY==='1'?req.headers['x-real-ip']||req.socket.remoteAddress:req.socket.remoteAddress),120)||!allowedAttempt('user:'+username.toLowerCase(),10))
     return html(res,login('Sign-in failed or too many attempts. Try again shortly.',false,pc),429);
    const user=db.prepare('SELECT * FROM users WHERE username=?').get(username);
    const valid=await matches(pwd,user?.password),current=user&&getUser(user.id);
    if(!valid||!current?.enabled||current.password!==user.password||(pc&&current.role!=='owner')){
      audit(user?.id??null,'login-failed');
      if(user&&throttles.get('user:'+username.toLowerCase())?.count===5)alertOwner(user.id,'repeated-login-failures');
      return html(res,login('Incorrect username or password.',false,pc),401);
    }
    if(setting('maintenance')&&current.role!=='owner')return html(res,login('Maintenance in progress.'),503);
    throttles.delete('user:'+username.toLowerCase());
    if(publicUrl)return startFactor(req,res,current,data);
    signIn(res,current,data.has('remember'));audit(current.id,'sign-in');return redirect(res,pc&&!current.temporary?'/local':landing({user:current}));
   }
   s=session(req);
   if(route==='/presence'&&(!s||data.get('csrf')!==s.csrf))return res.writeHead(401).end();
   if(!s||data.get('csrf')!==s.csrf)return redirect(res,'/start');
   if(s.user.temporary&&!['/logout','/password','/presence'].includes(route))return res.writeHead(403).end();
   if(route==='/security'){
    if(!owner(s))return res.writeHead(403).end();
    destination='/security';securityAction(s,data);
    if(['readNotice','dismiss'].includes(data.get('op')))destination='/security?notifications=open#security-notifications';
    return redirect(res,destination);
   }
   if(route==='/presence'){if(data.get('epoch')&&data.get('epoch')!==epoch(s))return res.writeHead(409).end();presence(s,val(data,'active')==='1');return res.writeHead(204).end();}
   if(accountPaths.has(route)){
    destination=['/password','/ticket'].includes(route)?'/profile':route==='/backup'?'/history':route==='/logout'?'/':'/team';
    if(['/password','/ticket'].includes(route)&&!s.user.temporary&&!hasTab(s,'profile')||route==='/backup'&&!owner(s)||['/create-user','/edit-user','/reset-user','/resolve-ticket'].includes(route)&&(!admin(s)||!hasTab(s,'team')))return res.writeHead(403).end();
    return redirect(res,await account(route,data,s,res));
   }
   const clients=clientsFor(s.user),selected=clients.find(c=>c.id===s.client);
   if(!allowed(s,route.slice(1)))return res.writeHead(403).end('Permission required.');
   if(route==='/switch-client'||route==='/add-client'){
     let client=val(data,'client');
     if(route==='/add-client'){
       destination='/settings#add-client';
       const name=val(data,'name');
       if(!name||name.length>80)throw Error('Enter a client name up to 80 characters.');
       if(db.prepare('SELECT 1 FROM profiles WHERE name=?').get(name))throw Error('That client already exists.');
       client=randomUUID();
       db.exec('BEGIN IMMEDIATE');
       try{
         db.prepare('INSERT INTO profiles(id,name,contact_name,contact_phone,instagram,facebook) VALUES(?,?,?,?,?,?)').run(client,name,...clientDetails(data,admin(s)));
         if(!allClients(s.user))db.prepare('UPDATE users SET clients=? WHERE id=?').run(JSON.stringify([...JSON.parse(s.user.clients),client]),s.user.id);
         audit(s.user.id,'client-created',client,name);db.exec('COMMIT');
       }catch(e){db.exec('ROLLBACK');throw e;}
     }else if(!clients.some(c=>c.id===client))return res.writeHead(403).end();
     db.prepare('UPDATE sessions SET client=?,notice=NULL WHERE token=?').run(client,s.token);
     audit(s.user.id,'client-opened',client);
     return redirect(res,'/');
   }
   if(!selected||data.get('profile_id')!==selected.id||(data.has('access_epoch')&&data.get('access_epoch')!==epoch(s)))return html(res,layout('Client changed','<section>Client changed. <a href="/choose">Select a client again</a>.</section>',s),409);
   if(route==='/inbox-sync'){
     data.set('tab','conversations');
     return json(res,dashboard.workspace(selected.id).inboxSync(data,s));
   }
   if(route==='/operation-result'){
    const result=dashboard.workspace(selected.id).outcome(s.user.id,val(data,'operation_id'));
    return result?json(res,result):res.writeHead(404).end();
   }
   if(route==='/import-preview')return json(res,dashboard.workspace(selected.id).preflight(data));
   // Validate before resolving list tokens, even on forms opened before a downgrade.
   if(!admin(s)&&['/create','/queue-wave','/batch','/schedule-preview','/schedule-control'].includes(route)){
    const fields={
     '/create':['label','template','lang','composition','params','link_value','audience'],
     '/queue-wave':['id','previous','from_settings','audience'],
     '/schedule-control':['ref','revision','control']
    };
    const batch=['id','from_settings','wave','wave_token','size','local_time','time_zone','offset','confirm'];
    const keys=new Set(['profile_id','tab','csrf','access_epoch','operation_id',...(fields[route]||batch)]);
    for(const key of data.keys()){
     if(!keys.has(key))return res.writeHead(403).end('Reopen Campaigns to use your current permissions.');
     if(key!=='link_value'&&data.getAll(key).length!==1)return res.writeHead(400).end('Duplicate field.');
    }
    if(route==='/create'||route==='/queue-wave'){
     const n=data.get('audience');
     if(!/^[1-9][0-9]*$/.test(n)||!Number.isSafeInteger(Number(n))||Number(n)>limit('campaign'))
      return res.writeHead(400).end('Enter a positive recipient count within the campaign limit.');
     data.set('exclude_prior','1');
    }
   }
   if(route==='/schedule-preview'){
    try{return json(res,dashboard.workspace(selected.id).schedulePreview(data))}
    catch{return res.writeHead(422).end()}
   }
   if(admin(s)&&!owner(s)&&['/audience-preview','/create','/queue-wave'].includes(route)&&!dashboard.workspace(selected.id).resolveLists(data))
     return res.writeHead(409).end('List selection expired. Reopen Campaigns.');
   if(route==='/audience-preview'){
     const plan=dashboard.workspace(selected.id).preview(data);
     const available=budgetWindow(s.user.id,selected.id,Date.now());
     const warnings=[];
     if(!plan.selected)warnings.push('No eligible recipients');
     if(!selected.sender)warnings.push('No sender configured');
     if(!val(data,'composition'))warnings.push('Choose a saved approved template or verify a manual template separately');
     if(setting('halt')||setting('maintenance'))warnings.push('Sending paused');
     if(plan.selected>limit('campaign'))warnings.push('Above campaign limit');
     if(plan.selected>limit('approval')||number(val(data,'parent'))>0)warnings.push('Owner approval required');
     if(plan.selected>available.attempts)warnings.push('Exceeds your remaining daily attempts');
     if(plan.cost==null)warnings.push('Cost estimate not configured');
     else if(plan.cost>available.cents)warnings.push('Exceeds remaining estimated budget');
     return json(res,{...plan,warnings});
    }
   if(route==='/review-status'){
    const prior=epoch(s),result=await dashboard.workspace(selected.id).checkReviews(),fresh=session(req);
    if(!fresh||epoch(fresh)!==prior||!allowed(fresh,'review-status'))return res.writeHead(409).end();
    return json(res,result);
   }
   destination='/?tab='+dashboard.activeTab(data.get('tab'));
   if(route==='/queue-wave'||(data.has('from_settings')&&['/batch','/stop'].includes(route)))destination='/?tab=campaigns&settings='+number(data.get('id'));
   if(['/reply','/seen','/manage-chat'].includes(route))destination+='&campaign='+Math.max(0,number(data.get('campaign')))+'&thread='+Math.max(0,number(data.get('thread')));
   if(['/reply','/seen','/manage-chat'].includes(route)&&['mine','assigned','free'].includes(data.get('assignment')))destination+='&assignment='+data.get('assignment');
   if(['/reply','/seen','/manage-chat'].includes(route)&&['read','unread','unanswered'].includes(data.get('state')))destination+='&state='+data.get('state');
   const result=await dashboard.workspace(selected.id).action(route,data,s.user.id,s.token,admin(s));
   const kind=result?.saved?'draft-saved':({'/create':'campaign-created','/queue-wave':'wave-queued','/save-draft':'template-submitted','/submit-draft':'template-submitted','/delete-campaign':'campaign-deleted','/social':'client-updated'})[route]||route.slice(1);
   audit(s.user.id,kind,selected.id,result?.label||val(data,'label')||val(data,'template')||val(data,'draft_id')||val(data,'id'));
   if(result?.recipientCount)audit(s.user.id,'messages-queued',selected.id,result.recipientCount);
   if(route==='/seen'&&data.get('inline')==='1')return res.writeHead(204).end();
   return redirect(res,destination);
  }
  if(req.method!=='GET')return res.writeHead(405).end();

  if(route==='/pc-login'&&desktop)return html(res,login('',false,true));
  if(route==='/local'){
    if(!desktop||!s||!owner(s)||s.user.temporary)return res.writeHead(403).end();
    return html(res,layout('Settings',serverSettings(s)+'<a href="/start">Back to BlackSwan</a>',s));
  }
  if(route==='/resume'){
    const updated=publicUrl&&url.searchParams.get('afterUpdate')==='1';
    if(s&&(s.remember||updated)){
      revealOnce(s.token);
      if(updated&&!s.user.temporary&&s.client&&clientsFor(s.user).some(c=>c.id===s.client))return redirect(res,'/');
      return redirect(res,landing(s));
    }
    if(s)db.prepare('DELETE FROM sessions WHERE token=?').run(s.token);
    res.setHeader('Set-Cookie',cookie('',false,true));
    return html(res,login('',true));
  }
  if(!s)return html(res,login());
  if(route==='/ui.js')return res.writeHead(200,{'Content-Type':'text/javascript'}).end(startPresence.toString()+';('+dashboardScript.toString()+')();');
  if(s.notice&&['/','/choose','/clients','/profile','/team','/history','/settings','/security'].includes(route))notice(s,null);
  if(s.user.temporary&&route!=='/profile')return redirect(res,'/profile');
  if(!s.user.temporary&&Object.hasOwn(tabsAccess,route.slice(1))&&!hasTab(s,route.slice(1)))return res.writeHead(403).end('Permission required.');
  if(route==='/security')return owner(s)?html(res,layout('Security Center',center(s,url.searchParams.get('notifications')==='open'),s,s.notice,'security')):res.writeHead(403).end();
  if(route==='/profile')return html(res,layout('Profile',profilePage(s),s,s.notice||(s.user.temporary?'Change your temporary password to activate this account.':'')));
  if(route==='/team')return html(res,layout('Team',teamPage(s),s,s.notice));
  if(route==='/history')return html(res,layout('History',historyPage(s,url.searchParams),s,s.notice));
  const clients=clientsFor(s.user),selected=clients.find(c=>c.id===s.client);
  if(route==='/clients'||route==='/choose'){
    if(route==='/choose'&&clients.length===1)return redirect(res,landing(s));
    if(s.client){
      db.prepare('UPDATE sessions SET client=NULL WHERE token=?').run(s.token);
      s.context_revision=one('SELECT context_revision FROM sessions WHERE token=?',s.token).context_revision;
      s.client=null;
    }
    return html(res,layout('Clients',cards(s,clients),s,s.notice));
  }
  if(route==='/settings'){
    if(selected)return redirect(res,'/?tab=settings');
    return html(res,layout('Settings','<h1>Settings</h1><div class="grid"><div>'+addClient(s)+serverSettings(s)+updatePanel(s)+'</div><section><h2>Settings</h2><p>Open a client to manage its dashboard settings.</p>'+(hasTab(s,'profile')?'<a class="btn" href="/profile">Profile and password</a>':'')+'</section></div>',s,s.notice));
  }
  if(!selected)return redirect(res,landing(s));
  const workspace=dashboard.workspace(selected.id);
  if(route==='/'){
    const tab=dashboard.activeTab(url.searchParams.get('tab'));
    if(!canView(s,tab)){
      if(url.searchParams.has('tab'))return res.writeHead(403).end('Permission required.');
      const first=Object.keys(dashboard.tabs).find(k=>canView(s,k));
      return first?redirect(res,'/?tab='+first):html(res,layout('Dashboard','<section>No dashboard access assigned. Contact your administrator.</section>',s));
    }
    return html(res,layout(dashboard.tabs[tab],workspace.page(url.searchParams,s),s,s.notice,tab));
  }
  if(url.searchParams.get('profile')!==selected.id)return res.writeHead(403).end();
  if(!owner(s)&&['/chat-media','/sent-image'].includes(route))return res.writeHead(403).end();
  if(route==='/sent-image'&&canView(s,'conversations')){
    const sent=workspace.sentImage(number(url.searchParams.get('seq')));
    if(sent?.image)return res.writeHead(200,{'Content-Type':sent.mime}).end(sent.image);
  }
  if(route==='/chat-media'&&canView(s,'conversations')){
    const prior=epoch(s),media=await workspace.attachment(number(url.searchParams.get('seq'))).catch(()=>null);
    const current=session(req);
    if(!current||epoch(current)!==prior||!canView(current,'conversations'))return res.writeHead(409).end();
    if(!media)return res.writeHead(404,{'Content-Type':'text/plain'}).end('Media unavailable. Check the original WhatsApp inbox.');
    if(media.download)res.setHeader('Content-Disposition','attachment; filename="whatsapp-attachment.'+media.ext+'"');
    return res.writeHead(200,{'Content-Type':media.mime,'Content-Length':media.bytes.length}).end(media.bytes);
  }
  if(route==='/draft-image'&&allowed(s,'save-draft')){
   const draft=workspace.draftById(number(url.searchParams.get('id')));
   if(draft?.image)return res.writeHead(200,{'Content-Type':draft.mime}).end(draft.image);
  }
  if(['/report','/contacts.csv'].includes(route)&&!allowed(s,'export'))return res.writeHead(403).end('Owner permission required.');
  if(['/summary.csv','/summary.pdf'].includes(route)&&(!allowed(s,'summary')||!canView(s,'campaigns')))return res.writeHead(403).end();
  if(route==='/contacts.csv'){
    audit(s.user.id,'contacts-exported',selected.id);
    return res.writeHead(200,{'Content-Type':'text/csv; charset=utf-8','Content-Disposition':'attachment; filename="contacts.csv"'}).end(workspace.contactsCSV());
  }
  if(['/summary.csv','/summary.pdf'].includes(route)&&canView(s,'campaigns')&&allowed(s,'summary')){
    const totals=workspace.metrics(url.searchParams);
    audit(s.user.id,'summary-exported',selected.id,route);
    if(route==='/summary.pdf')return res.writeHead(200,{'Content-Type':'application/pdf','Content-Disposition':'attachment; filename="summary.pdf"','Cache-Control':'no-store'}).end(totalsPDF(totals,url.searchParams));
    return res.writeHead(200,{'Content-Type':'text/csv; charset=utf-8','Content-Disposition':'attachment; filename="summary.csv"'}).end(Object.keys(totals).join(',')+'\r\n'+Object.values(totals).join(','));
  }
  if(route==='/report'&&canView(s,'campaigns')&&allowed(s,'export')){
   const cell=value=>'"'+String(value??'').replace(/^(?=\s*[=+@\-\t\r])/,"'").replaceAll('"','""')+'"';
   const rows=workspace.report(number(url.searchParams.get('id'))).map(row=>[row.phone,row.status,row.sent,row.received,row.opened,row.answered,row.attempted?new Date(row.attempted).toISOString():'',row.detail,row.wave].map(cell).join(','));
   return res.writeHead(200,{'Content-Type':'text/csv; charset=utf-8','Content-Disposition':'attachment; filename="campaign-results.csv"'}).end(['phone,status,sent,received,read,answered,attempted_utc,detail,wave',...rows].join('\r\n'));
  }
  return res.writeHead(404).end();
 }catch(error){
  if(res.headersSent){res.end();return;}
  const message=error instanceof Error?error.message:'Request failed.';
  if(s&&req.method==='POST'&&req.url!=='/webhook'){notice(s,message);return redirect(res,destination);}
  if(req.method==='POST')return html(res,login(publicUrl?'Could not process request. Please sign in again.':message),400);
  console.error(message);return res.writeHead(500).end('Dashboard unavailable. Check server logs.');
 }
});
server.listen(port,'127.0.0.1',()=>{
 if(!publicUrl)origin='http://127.0.0.1:'+server.address().port;
 console.log('Open '+origin+' and keep this window open while sending.');
 setTimeout(automaticBackup,10000).unref();
});



