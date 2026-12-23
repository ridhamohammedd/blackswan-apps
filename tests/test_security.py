"""Hosted acceptance tests. Uses only temp profiles, loopback and simulated Meta."""
from test_helpers import *
from pathlib import Path
import sys,os,sqlite3,tempfile,http.client,subprocess,urllib.parse,json
here=Path(__file__).resolve().parent
port=18856
owner={'username':'testowner','password':'sample-long-test-only'}
staff={'username':'assistant','password':'sample-staff-long-test'}
def start(hosted,src=here.parent/'server'):
 global p,host,origin
 host='office.invalid' if hosted else '127.0.0.1:'+str(port)
 origin=('https://' if hosted else 'http://')+host
 env={k:v for k,v in os.environ.items() if not k.startswith('BLACKSWAN_')}
 env.update(BLACKSWAN_PORT=str(port))
 if hosted:env.update(BLACKSWAN_PUBLIC_URL=origin,BLACKSWAN_DATA_KEY=base64.b64encode((root/'credential.key').read_bytes()).decode())
 p=subprocess.Popen(['node','--import',(here/'simulate.mjs').as_uri(),str(src/'app.mjs')],cwd=root,env=env,stdout=subprocess.PIPE)
 assert p.stdout.readline().startswith(b'Open')
def stop():
 p.terminate();p.wait()
class PC:
 cookie=csrf=''
 def call(self,path,data=None,status=(303,200)):
  c=http.client.HTTPConnection('127.0.0.1',port,timeout=6)
  c.request('POST' if data!=None else 'GET',path,urllib.parse.urlencode(dict(csrf=self.csrf,profile_id='default',**data),doseq=True) if data!=None else None,{'Origin':origin,'Host':host,'Content-Type':'application/x-www-form-urlencoded','Cookie':self.cookie})
  r=c.getresponse();self.cookie=cookies(self.cookie,r.getheader('Set-Cookie'))
  body=r.read().decode();c.close()
  if 'name="bs-csrf"' in body:self.csrf=body.split('name="bs-csrf" content="')[1].split('"')[0]
  assert r.status in status,(path,r.status,body[-150:])
  return body
 def enroll(self,who):
  page=self.call('/login',dict(**who,remember=1))
  self.secret=secret_of(page)
  result=self.call('/factor',dict(challenge=challenge(page),otp=code(self.secret)))
  self.recovery=result.split('<pre>')[1].split('</pre>')[0].splitlines()
  assert len(self.recovery)==8
 def control(self,op,id=0):self.call('/security',dict(op=op,id=id))
def query(sql,name='profiles'):
 with sqlite3.connect(root/f'data/{name}.db') as db:return db.execute(sql).fetchall()
with tempfile.TemporaryDirectory() as folder:
 root=Path(folder)
 try:
  start(False);PC().call('/setup',owner);stop()
  with sqlite3.connect(root/'data/profiles.db') as db:db.execute("INSERT INTO profiles(id,name) VALUES ('default','Fixture')")
  start(True,Path(sys.argv[1]).resolve() if len(sys.argv)>1 else here.parent/'server');a,b=PC(),PC();a.enroll(owner)
  assert 'Emergency controls' in a.call('/security')
  a.call('/create-user',dict(**staff,role='employee',name='Example',cap=['monitor','send','tab_campaigns','tab_conversations','tab_profile','tab_clients'],client_id='default'))
  assert 'Approval requested' in b.call('/login',staff)
  assert 'pending' in a.call('/security')
  a.control('approve',2)
  b.call('/login',dict(**staff,remember=1),[303]);b.call('/profile')
  b.call('/password',dict(current=staff['password'],next='changed-test-password'))
  factors=query('select * from factors')
  assert len(factors)==1 and factors[0][0]==1 and a.secret not in str(factors)
  stop();start(True)
  a.call('/resume');b.call('/resume')
  assert factors==query('select * from factors')
  assert 'Update Center' in a.call('/security') and 'Remember this PC' not in b.call('/')
  print('PASS encrypted owner factor, approvals and valid remembered owner and staff sessions after restart or migration')
  assert 'Security Center' not in b.call('/')
  b.call('/security',status=[403])
  b.call('/contacts.csv?profile=default',status=[403])
  b.call('/security',dict(op='halt',id=1),[403])
  a.call('/switch-client',dict(client='default'))
  a.call('/add-demo',{})
  with sqlite3.connect(root/'data/campaigns.db') as db:db.execute("UPDATE messages SET contact='' WHERE demo=1")
  assert '••••' in b.call('/?tab=conversations')
  assert '••••' not in a.call('/?tab=conversations')
  a.call('/add-client',dict(name='Second'))
  other=query("SELECT id FROM profiles WHERE name='Second'")[0][0]
  b.call('/switch-client',dict(client=other),[403])
  b.call('/?tab=settings',status=[403])
  a.call('/switch-client',dict(client='default'))
  print('PASS hosted enrollment, approval, temporary password, private tabs, contact masks and client isolation')
  a.call('/security',policy|dict(approval=1,dayUSD=5))
  a.call('/configure',dict(version='v24.0',sender='123456',token='synthetic-offline',waba='567890',limit=250))
  a.call('/import',dict(source='test',phones='07701234561\n07701234562',consent='on'))
  b.call('/create',dict(template='offer',lang='en',label='Example',audience=0))
  cid=query('SELECT id FROM campaigns WHERE demo=0','campaigns')[0][0]
  def batch():
   b.call('/batch',dict(id=cid,size=2,confirm='SEND'));time.sleep(.35)
  batch()
  ref=query("SELECT ref FROM permits WHERE state='pending'")[0][0]
  a.control('approveWave',ref);a.control('halt',1);batch()
  assert not query('select * from charges')
  a.control('halt',0);batch()
  assert query('select cents from charges')==[(5,)]
  assert query("select count(*) from jobs where status='accepted' and campaign="+str(cid),'campaigns')==[(1,)]
  print('PASS approvals, emergency stop and pre-dispatch daily spend limit')
  a.call('/security',policy|dict(approval=1))
  a.call('/security',dict(op='budget',client='default',amount=5))
  batch()
  assert query('select cents from charges')==[(5,)]
  a.call('/security',dict(op='budget',client='default',amount=0))
  a.call('/security',policy|dict(approval=1,daily=1))
  batch()
  assert query('select cents from charges')==[(5,)]
  a.control('suspend',2)
  assert 'Remember this PC' in b.call('/')
  a.control('enable',2)
  b.call('/login',staff|dict(password='changed-test-password'),[303])
  assert 'Remember this PC' not in b.call('/')
  # An update may resume a valid temporary session, a normal relaunch must clear it.
  b.call('/resume?afterUpdate=1',status=[303])
  assert 'Remember this PC' not in b.call('/')
  assert 'Remember this PC' in b.call('/resume',status=[200])
  assert 'Remember this PC' in b.call('/resume?afterUpdate=1',status=[200])
  b.call('/login',staff|dict(password='changed-test-password'),[303])
  assert 'Remember this PC' not in b.call('/')
  print('PASS non-remembered session handling during update and normal relaunch')
  print('PASS client spending cap, per-account quota, employee suspension and reactivation')
  a.control('revoke',2)
  assert 'Remember this PC' in b.call('/')
  a.control('maintenance',1)
  assert 'Maintenance' in PC().call('/login',staff|dict(password='changed-test-password'),[503])
  a.control('maintenance',0);a.control('all')
  assert 'Remember this PC' in a.call('/')
  for i in range(2):
   page=a.call('/login',owner)
   a.call('/factor',dict(challenge=challenge(page),otp=a.recovery[0]),[303] if i==0 else [401])
   if i==0:a.call('/security');a.call('/logout',{})
  print('PASS remote revocation, maintenance, global logout and single-use recovery')
 finally:
  if p.poll() is None:stop()
