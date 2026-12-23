#!/usr/bin/env python3
"""BlackSwan Team 5.6.1. Explicit steps only, no implicit service stop, start or database restore."""
from pathlib import Path as P
import base64, hashlib, http.client, json, os, re, shutil, sqlite3, subprocess, sys, time
from contextlib import closing
kit=P(__file__).resolve().parent
code=P('/opt/blackswan')
old=P('/opt/blackswan.pre561')
stage=P('/opt/blackswan.stage561')
state=P('/var/lib/blackswan')
env=P('/etc/blackswan.env')
unit=P('/etc/systemd/system/blackswan.service')
caddy=P('/etc/caddy')
pub=P('/etc/blackswan/update-public.pem')
drop=P(str(unit)+'.d/561-public-key.conf')
vault=P('/var/backups/blackswan-before-561')
node=P('/usr/local/bin/node')
host='app.blackswansystem.tech'
def require(ok,reason):
 if not ok:raise RuntimeError(reason)
def run(*args):
 return subprocess.check_output(args,text=True,stderr=subprocess.DEVNULL).strip()
def prop(name):
 return run('systemctl','show','blackswan.service','-p',name,'--value')
def sha(path):
 with path.open('rb') as f:return hashlib.file_digest(f,'sha256').hexdigest()
def hashes(root):
 require(root.is_dir() and not root.is_symlink(),'Unexpected code directory')
 files=list(root.iterdir())
 require(all(f.is_file() and not f.is_symlink() for f in files),'Extra directory or symlink in app code. Reconcile with operator.')
 return {f.name:sha(f) for f in files}
def version(root):
 manifest=json.loads((kit/'versions.json').read_text())
 found=hashes(root)
 return next((v for v,x in manifest.items() if x==found),'unrecognized')
def environment():
 require(env.is_file() and not env.is_symlink(),'Expected existing environment file')
 # Check only for expected settings. Never echo environment contents.
 opts={}
 for row in env.read_text().splitlines():
  name,sep,value=row.partition('=')
  if sep and not name.strip().startswith('#'):opts[name.strip()]=value.strip().strip('"').strip("'")
 require(len(base64.b64decode(opts.get('BLACKSWAN_DATA_KEY',''),validate=True))==32,'Review existing data key configuration. Never generate a replacement.')
 for name,val in [('BLACKSWAN_PUBLIC_URL','https://'+host),('BLACKSWAN_PORT','8788'),('BLACKSWAN_UPDATE_PUBLIC_KEY',str(pub)),('BLACKSWAN_BACKUP_DIR',str(state/'backups')),('BLACKSWAN_PRUNE_LOCAL_7D','0')]:
  require(opts.get(name,val)==val,'Nonstandard '+name+'. Reconcile before deployment.')
def host_checks(phase):
 require(os.geteuid()==0,'Use the approved root operator account')
 require(prop('ActiveState')==('inactive' if phase in ('backup','apply') else 'active'),'Unexpected service state. Check the runbook.')
 require(prop('User')=='blackswan' and prop('Group')=='blackswan' and prop('WorkingDirectory')==str(state),'Unexpected service account or working directory')
 require(prop('FragmentPath')==str(unit) and str(env) in prop('EnvironmentFiles'),'Unexpected unit or environment location')
 require(str(node)+' '+str(code/'app.mjs') in prop('ExecStart'),'Unexpected Node or entry point')
 require(run(str(node),'--version').startswith('v24.'),'Expected Node 24')
 require((caddy/'Caddyfile').is_file() and unit.is_file(),'Missing Caddyfile or service unit')
 environment()
 require((state/'data/profiles.db').is_file(),'Missing profiles.db. Never initialize a replacement.')
 require(not any(x.is_symlink() for x in [unit,unit.parent,caddy,state,state/'data',pub,pub.parent,drop,drop.parent,old,stage,vault]),'Unexpected symlink. Review the existing installation.')
 require(version(kit/'server')=='5.6.1','Staged server checksum mismatch')
 for f in (kit/'server').glob('*.mjs'):run(str(node),'--check',str(f))
 ver=version(code)
 print('Recognized server:',ver)
 if phase=='verify':
  require(ver=='5.6.1','Server code does not match 5.6.1')
 else:
  require(ver in ('5.5','5.6.0'),'Code differs from the handoff. Stop and preserve local changes.')
  require(not any(p.exists() for p in [old,stage,drop]),'A previous deployment or configuration exists. Inspect it first.')
  if phase!='apply':require(not vault.exists(),'An earlier recovery directory exists. Preserve it and review.')
  if ver=='5.6.0':require(pub.is_file() or (state/pub.name).is_file(),'Missing prior verification key. Resolve before updating.')
 key=kit/'update-public.pem'
 require(key.is_file() and not key.is_symlink() and key.stat().st_size<512,'Missing verification file')
 pem=key.read_bytes()
 require(re.fullmatch(rb'-----BEGIN PUBLIC KEY-----\s+[A-Za-z0-9+/=\r\n]+-----END PUBLIC KEY-----\s*',pem),'Expected public PEM only')
 der=base64.b64decode(b''.join(pem.splitlines()[1:-1]),validate=True)
 require(len(der)==44 and der[:12].hex()=='302a300506032b6570032100','Expected Ed25519 public key')
 print('Public PEM SHA-256:',sha(key))
 for p in [pub,state/pub.name]:
  if p.exists():require(p.is_file() and not p.is_symlink() and p.read_bytes()==pem,'Existing key differs. Never rotate automatically.')
 if phase=='verify':require(pub.is_file() and drop.is_file(),'Check public key installation')
 if phase in ('check','backup'):
  need=sum(p.stat().st_size for p in state.rglob('*') if p.is_file())*3+2**30
  require(shutil.disk_usage(vault.parent).free>need,'Insufficient backup space. Review capacity.')
  require(shutil.disk_usage(state).free>need//3,'Insufficient working space.')
def inventory(folder):
 result={}
 for f in sorted(folder.glob('*.db')):
  require(f.is_file() and not f.is_symlink(),'Unexpected database path')
  with closing(sqlite3.connect(f.as_uri()+'?mode=ro',uri=True)) as db:
   require(db.execute('PRAGMA quick_check').fetchall()==[('ok',)],'Database integrity check failed')
   if f.name=='profiles.db':
    require(db.execute("SELECT count(*) FROM users WHERE role='owner' AND enabled=1").fetchone()[0]>0,'No enabled owner')
   else:
    require(not db.execute("SELECT 1 FROM jobs WHERE status='sending' LIMIT 1").fetchone(),'Dispatch in progress or interrupted. Reconcile before proceeding.')
   tables={r[0] for r in db.execute("SELECT name FROM sqlite_master WHERE type='table'")}
   for t in ('users','profiles','credentials','tickets','contacts','suppressed','campaigns','jobs','messages','compositions','waves','attachments','receipts','prior_attempts','desktop_builds','desktop_events'):
    if t not in tables:continue
    h=hashlib.sha256();n=0
    for row in db.execute('SELECT * FROM '+t+' ORDER BY rowid'):
     h.update(repr(row).encode());h.update(b'\n');n+=1
    result[f.name+'/'+t]=[n,h.hexdigest()]
 require('profiles.db/users' in result and 'profiles.db/profiles' in result,'Missing account or workspace tables')
 print('Users:',result['profiles.db/users'][0],' Clients:',result['profiles.db/profiles'][0],' Databases:',len(list(folder.glob('*.db'))))
 return result
def sources():
 return [p for p in (code,state,unit,drop.parent,env,caddy,pub.parent) if p.exists()]
def mirror(p):return vault/'original'/p.relative_to('/')
def compare():
 for p in sources():
  copy=mirror(p)
  if p.is_file():require(sha(p)==sha(copy),'Source changed after backup')
  else:run('diff','-qr','--no-dereference',str(p),str(copy))
def backup():
 vault.mkdir(mode=0o700)
 for p in sources():
  require(not p.is_symlink() and (not p.is_dir() or not any(f.is_symlink() for f in p.rglob('*'))),'Review symlinks and their recovery targets')
  target=mirror(p)
  target.parent.mkdir(parents=True,exist_ok=True)
  run('cp','-a','--',str(p),str(target))
 compare()
 # Read a separate copy so SQLite cannot modify WAL support files in the recovery tree.
 scratch=vault/'drill'
 shutil.copytree(mirror(state)/'data',scratch)
 report=inventory(scratch)
 shutil.rmtree(scratch)
 (vault/'verified.json').write_text(json.dumps({'before':report,'key':sha(kit/'update-public.pem'),'release':version(code)}))
 print('Verified stopped copy:',vault,' Keep the service stopped until the encrypted offsite copy is checked.')
def apply():
 saved=json.loads((vault/'verified.json').read_text())
 require(saved['release']==version(code) and saved['key']==sha(kit/'update-public.pem'),'Approved input changed')
 compare()
 require(input('Type APPLY-561 only after offsite backup and owner approval: ')=='APPLY-561','Cancelled')
 stage.mkdir(mode=0o755);stage.chmod(0o755)
 for f in (kit/'server').iterdir():
  target=stage/f.name
  shutil.copyfile(f,target);target.chmod(0o644)
 require(version(stage)=='5.6.1','Copy verification failed')
 for d in (pub.parent,drop.parent):
  if not d.exists():d.mkdir();d.chmod(0o755)
  require(d.stat().st_uid==0 and not d.stat().st_mode&0o022,'Unsafe root configuration directory')
 if not pub.exists():
  with pub.open('xb') as out:out.write((kit/'update-public.pem').read_bytes())
  pub.chmod(0o644)
 require(pub.stat().st_uid==0 and not pub.stat().st_mode&0o022,'Public key must be root-controlled')
 run('runuser','-u','blackswan','--','test','-r',str(pub))
 with drop.open('x') as out:out.write('[Service]\nEnvironment=BLACKSWAN_UPDATE_PUBLIC_KEY='+str(pub)+'\n')
 drop.chmod(0o644)
 run('systemctl','daemon-reload')
 require(prop('ActiveState')=='inactive','Unexpected service restart')
 code.rename(old)
 try:stage.rename(code)
 except Exception:
  old.rename(code);raise
 (vault/'switched').touch()
 print('Code switched. Previous code retained at',old,'. Next start the service manually.')
def verify():
 conn=http.client.HTTPConnection('127.0.0.1',8788,timeout=5)
 conn.request('GET','/blackswan-team-status',headers={'Host':host})
 r=conn.getresponse()
 require(r.status==200 and r.read()==b'BlackSwan-Team/5.6','Unexpected compatibility marker')
 conn.close()
 start=(vault/'switched').stat().st_mtime
 shots=[f for f in (state/'backups').glob('snapshot-*/manifest.json') if f.stat().st_mtime>=start]
 require(shots,'No new snapshot yet. Check service logs and retry after 15 seconds.')
 latest=max(shots,key=lambda p:p.stat().st_mtime)
 after=inventory(latest.parent)
 before=json.loads((vault/'verified.json').read_text())['before']
 changed=sum(after.get(k)!=v for k,v in before.items())
 require(not changed,f'{changed} table comparison(s) changed. Keep access restricted and reconcile writes including webhooks. Do not restore automatically.')
 print('PASS - server 5.6.1, new snapshot and all',len(before),'compared business tables match. Continue with owner enrollment.')
def main():
 os.umask(0o077)
 require(len(sys.argv)==2 and sys.argv[1] in ('check','backup','apply','verify'),'Choose check, backup, apply or verify')
 phase=sys.argv[1]
 host_checks(phase)
 if phase=='check':print('PASS - preflight only. Compare the public key fingerprint with the owner copy.')
 else:globals()[phase]()
if __name__=='__main__':
 try:main()
 except Exception as e:
  print('STOP:',str(e) if isinstance(e,RuntimeError) else type(e).__name__+'. Inspect the failed step privately.');sys.exit(1)
