from contextlib import closing
"""Use a local repository, synthetic owner, and loopback. No root permissions."""
import json,uuid,secrets,hashlib,tempfile,os,pathlib,subprocess,shutil,base64,json,sqlite3,time,http.client
kit=pathlib.Path(__file__).resolve().parent.parent
def cmd(*args,**kwargs):
 return subprocess.run(args,cwd=root,check=True,env=env,**kwargs)
with tempfile.TemporaryDirectory() as d:
 root=pathlib.Path(d)
 env={k:v for k,v in os.environ.items() if not k.startswith(('BLACKSWAN_','RESTIC_','AWS_'))}
 env.update(RESTIC_REPOSITORY=str(root/'repo'),RESTIC_PASSWORD=secrets.token_hex(32),RESTIC_CACHE_DIR=str(root/'cache'),BS_BACKUP_STATE=str(root/'health'),BS_BACKUP_SOURCE=str(root/'backups'))
 salt=os.urandom(16)
 (root/'first-owner.json').write_text(json.dumps(dict(name='Fixture',username='demo-owner',password_hash=salt.hex()+':'+hashlib.scrypt(os.urandom(24),salt=salt,n=16384,r=8,p=1).hex())))
 config=dict(BLACKSWAN_PUBLIC_URL='https://test.invalid',BLACKSWAN_DATA_KEY=base64.b64encode(os.urandom(32)).decode())
 config.update(BLACKSWAN_OWNER_FILE=str(root/'first-owner.json'),BLACKSWAN_PORT='18756')
 p=subprocess.Popen(['node',kit/'server/app.mjs'],env=env|config,cwd=root,stdout=subprocess.PIPE)
 try:
  assert p.stdout.readline().startswith(b'Open')
  c=http.client.HTTPConnection('127.0.0.1',18756)
  c.request('GET','/blackswan-team-status',headers={'Host':'test.invalid'})
  assert c.getresponse().read()==b'BlackSwan-Team/5.6'
  time.sleep(11)
 finally:p.terminate();p.wait()
 shot,=(root/'backups').glob('snapshot-*')
 blob=os.urandom(256)
 sha=hashlib.sha256(blob).hexdigest()
 binary=root/'releases/team-v1'/(sha+'.exe')
 binary.write_bytes(blob)
 with closing(sqlite3.connect(shot/'profiles.db')) as db:
  db.execute("insert into desktop_builds(version,sha) values ('fixture',?)",(sha,))
  db.commit()
 # Include a second closed synthetic database to check suppression and attempted state.
 client='client-'+str(uuid.uuid4())+'.db'
 with closing(sqlite3.connect(shot/client)) as db:
  db.executescript("CREATE TABLE suppressed(phone TEXT PRIMARY KEY);INSERT INTO suppressed VALUES('fixture');CREATE TABLE jobs(status TEXT);INSERT INTO jobs VALUES('uncertain');")
 manifest=shot/'manifest.json'
 info=json.loads(manifest.read_text())
 info['files'].append(client)
 manifest.write_text(json.dumps(info))
 cmd('restic','init')
 assert subprocess.run(['restic','snapshots'],cwd=root,env=env|{'RESTIC_PASSWORD':secrets.token_hex(32)},capture_output=True).returncode!=0
 cmd('bash',kit/'deploy/security/backup.sh')
 assert (root/'health/checked').is_file()
 drill=root/'drill'
 cmd('restic','restore','latest','--target',drill)
 assert next(drill.rglob(sha+'.exe')).read_bytes()==blob
 cmd('node',kit/'server/restore.mjs',next(drill.rglob('manifest.json')).parent,'--server-stopped')
 with closing(sqlite3.connect(root/'data/profiles.db')) as db:
  assert db.execute('SELECT username FROM users').fetchall()==[('demo-owner',)]
  assert db.execute('SELECT count(*) FROM sessions').fetchone()[0]==0
 with closing(sqlite3.connect(root/'data'/client)) as db:
  assert db.execute('select phone from suppressed').fetchall()==[('fixture',)]
  assert db.execute('select status from jobs').fetchall()==[('uncertain',)]
 # A corrupt release must prevent the next successful rehearsal marker.
 (root/'health/checked').unlink()
 binary.write_bytes(b'bad fixture')
 assert subprocess.run(['bash',kit/'deploy/security/backup.sh'],cwd=root,env=env,capture_output=True).returncode!=0
 assert (root/'health/failed').exists() and not (root/'health/checked').exists()
 print('PASS wrong password refused, suppression and uncertain state restored, corrupt release flagged')
 print('PASS loopback status, encrypted backup, repository check, restore and cleared sessions')
