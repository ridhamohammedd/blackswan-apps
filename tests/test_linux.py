"""Use a local repository, synthetic owner, and loopback. No root permissions."""
import secrets,hashlib,tempfile,os,pathlib,subprocess,shutil,base64,json,sqlite3,time,http.client
kit=pathlib.Path(__file__).resolve().parent.parent
def cmd(*args,**kwargs):
 return subprocess.run(args,cwd=root,check=True,env=env,**kwargs)
with tempfile.TemporaryDirectory() as d:
 root=pathlib.Path(d)
 env={k:v for k,v in os.environ.items() if not k.startswith(('BLACKSWAN_','RESTIC_','AWS_'))}
 env.update(RESTIC_REPOSITORY=str(root/'repo'),RESTIC_PASSWORD='temporary-test-only',BS_BACKUP_STATE=str(root/'health'),BS_BACKUP_SOURCE=str(root/'backups'))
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
 with sqlite3.connect(shot/'profiles.db') as db:
  db.execute("insert into desktop_builds(version,sha) values ('fixture',?)",(sha,))
 cmd('restic','init')
 cmd('bash',kit/'deploy/security/backup.sh')
 assert (root/'health/checked').is_file()
 drill=root/'drill'
 cmd('restic','restore','latest','--target',drill)
 assert next(drill.rglob(sha+'.exe')).read_bytes()==blob
 cmd('node',kit/'server/restore.mjs',next(drill.rglob('manifest.json')).parent,'--server-stopped')
 with sqlite3.connect(root/'data/profiles.db') as db:
  assert db.execute('SELECT username FROM users').fetchall()==[('demo-owner',)]
  assert db.execute('SELECT count(*) FROM sessions').fetchone()[0]==0
 print('PASS loopback status, encrypted backup, repository check, restore and cleared sessions')
