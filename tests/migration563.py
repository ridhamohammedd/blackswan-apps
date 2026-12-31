"""Usage: python tests/migration.py PATH_TO_VERIFIED_TEAM_5_5_SERVER_FOLDER"""
import os,base64,subprocess,sqlite3,http.client,sys,secrets,tempfile,urllib.parse,re
from pathlib import Path
from test_helpers import code,cookies,challenge,secret_of
kit=Path.cwd()
prior=Path(sys.argv[1]).resolve()
def launch(src,host=False):
 global proc,origin
 env=dict(PATH=os.environ['PATH'],BLACKSWAN_PORT='18958')
 origin='http://127.0.0.1:18958'
 if host:
  origin='https://isolated.invalid'
  env.update(BLACKSWAN_PUBLIC_URL=origin,BLACKSWAN_DATA_KEY=base64.b64encode((d/'credential.key').read_bytes()).decode())
 proc=subprocess.Popen(['node',src/'app.mjs'],cwd=d,env=env,stdout=subprocess.PIPE)
 assert proc.stdout.readline().startswith(b'Open')
def stop():
 proc.terminate();proc.wait()
def call(path,**form):
 global cookie,csrf
 con=http.client.HTTPConnection('127.0.0.1',18958,timeout=5)
 con.request('POST' if form else 'GET',path,urllib.parse.urlencode(dict(csrf=csrf,**form)) if form else None,{'Cookie':cookie,'Host':origin.split('//')[1],'Origin':origin,'Content-Type':'application/x-www-form-urlencoded'})
 r=con.getresponse()
 if r.getheader('Set-Cookie'):cookie=cookies(cookie,r.getheader('Set-Cookie'))
 data=r.read().decode()
 assert r.status in [303,200],(r.status,path)
 if 'name="bs-csrf"' in data:csrf=re.search('name="bs-csrf" content="([^"]+)"',data)[1]
 con.close()
 return data
def capture():
 data={}
 for file,names in [(profiles,'profiles credentials users'),(client,'contacts suppressed campaigns jobs messages')]:
  with sqlite3.connect(file) as db:
   for name in names.split():
    data[name]=db.execute('SELECT * FROM '+name).fetchall()
    assert data[name],name
 return data
with tempfile.TemporaryDirectory() as temp:
 d=Path(temp);cookie=csrf=''
 profiles=d/'data/profiles.db'
 try:
  launch(prior)
  account=dict(username='testowner',password=secrets.token_hex(20),remember='on')
  call('/setup',**account);call('/clients')
  call('/add-client',name='Synthetic Studio');call('/')
  with sqlite3.connect(profiles) as db:cid=db.execute("select id from profiles where name='Synthetic Studio'").fetchone()[0]
  call('/configure',profile_id=cid,version='v24.0',sender='123456',waba='567890',token=secrets.token_hex(24),limit=250)
  call('/create-user',name='Staff',username='staff',password=secrets.token_hex(18),role='employee',cap='monitor',client_id=cid)
  stop();cookie=csrf=''
  launch(prior,True);call('/login',**account);call('/');stop()
  with sqlite3.connect(profiles) as db:
   has_updates=db.execute("select 1 from sqlite_master where name='desktop_events'").fetchone()
   if has_updates:
    db.execute("update users set role='admin',cap=? where username='staff'", ('["updates","monitor"]',))
    db.execute("insert into desktop_events(operation,version,stamp,actor) values ('withdraw','5.6.0',1,1)")
    db.execute("insert into desktop_fleet values ('fixture','test PC','5.6.0','ready','',1,1)")
  client=d/('data/client-'+cid+'.db')
  with sqlite3.connect(client) as db:db.executescript("""
   INSERT INTO contacts VALUES ('fixture','Synthetic');
   INSERT INTO suppressed VALUES ('fixture');
   INSERT INTO campaigns(id,label,template,lang,sender) VALUES(899,'Synthetic','offer','en','123456');
   INSERT INTO jobs(campaign,phone,status) VALUES(899,'fixture','suppressed');
   INSERT INTO messages(mid,phone,sender,campaign,body) VALUES('sample','fixture','123456',899,'Offline fixture');
  """)
  before=capture();key=(d/'credential.key').read_bytes()
  launch(kit/'server',True);call('/resume')
  assert 'Remember this PC' in call('/')
  page=call('/login',**account)
  assert 'Save recovery codes' in call('/factor',challenge=challenge(page),otp=code(secret_of(page)))
  stop()
  launch(kit/'server',True);call('/resume')
  landing=call('/')
  if len(before['profiles'])>1:
   assert 'Synthetic Studio' in call('/clients')
   call('/switch-client',client=cid)
   landing=call('/')
  assert 'Synthetic Studio' in landing and 'Update Center' in call('/updates')
  stop()
  if has_updates:
   with sqlite3.connect(profiles) as db:
    assert db.execute('select operation,version from desktop_events').fetchall()==[('withdraw','5.6.0')]
    assert db.execute('select label,version from desktop_fleet').fetchall()==[('test PC','5.6.0')]
   print('PASS prior Update Center grant, release history and device record')
  after=capture()
  for name in before:assert after[name]==before[name],name
  assert key==(d/'credential.key').read_bytes()
  print('PASS Team',('5.6.3' if has_updates else '5.5'),'to 5.6.5 synthetic hosted data, access, sender secret, opt-outs, campaign, messages and remembered session after mandatory enrollment')
 finally:
  if proc.poll() is None:stop()
