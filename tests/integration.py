from test_helpers import *
from pathlib import Path
import urllib.request,urllib.parse,http.client,json,os,tempfile,subprocess,time,sqlite3,sys,hmac,hashlib,base64
src=Path(sys.argv[1] if len(sys.argv)>1 else 'server').resolve()
old=Path('orig').resolve()
stub=Path('tests/simulate.mjs').resolve().as_uri()
temp=tempfile.TemporaryDirectory()
root=Path(temp.name)
def start(app,hosted=False):
 global proc,origin,host,cookie,csrf
 env={'PATH':os.environ['PATH'],'BLACKSWAN_PORT':'8795','BLACKSWAN_DESKTOP':'1'}
 cookie='';csrf=''
 origin='http://127.0.0.1:8795'
 if hosted:
  origin='https://example.test'
  env.update(BLACKSWAN_PUBLIC_URL=origin,BLACKSWAN_DATA_KEY=base64.b64encode((root/'credential.key').read_bytes()).decode(),BLACKSWAN_META_APP_SECRET='local-test',BLACKSWAN_WEBHOOK_VERIFY_TOKEN='unit-test',BLACKSWAN_DESKTOP='0')
 host=origin.split('//')[1]
 proc=subprocess.Popen(['node','--import',stub,str(app/'app.mjs')],cwd=root,env=env,stdout=subprocess.PIPE)
 assert proc.stdout.readline().startswith(b'Open ')
def stop():
 proc.terminate();proc.wait()
def request(method,path,body=None,headers={}):
 global cookie,csrf
 c=http.client.HTTPConnection('127.0.0.1',8795,timeout=5)
 c.request(method,path,body,{'Host':host,'Origin':origin,'Cookie':cookie,**headers})
 r=c.getresponse()
 if r.getheader('Set-Cookie'):cookie=cookies(cookie,r.getheader('Set-Cookie'))
 content=r.read().decode()
 if 'name="bs-csrf" content="' in content:csrf=content.split('name="bs-csrf" content="')[1].split('"')[0]
 c.close()
 return r.status,content,r.getheader('Location')
def get(path):
 status,text,_=request('GET',path)
 assert status==200,(path,status,text[-100:])
 return text
def post(path,**fields):
 data=urllib.parse.urlencode(dict(csrf=csrf,profile_id='default',**fields),doseq=True)
 status,text,location=request('POST',path,data,{'Content-Type':'application/x-www-form-urlencoded'})
 assert status==303,(path,status,text[-100:])
 return location
def webhook(value,field='messages'):
 data=json.dumps({'object':'whatsapp_business_account','entry':[{'id':'567890','changes':[{'field':field,'value':{'metadata':{'phone_number_id':'123456'},**value}}]}]}).encode()
 signature='sha256='+hmac.new(b'local-test',data,hashlib.sha256).hexdigest()
 assert request('POST','/webhook',data,{'X-Hub-Signature-256':signature})[0]==200
creds={'username':'testowner','password':'offline-test-1234'}
def open_default():
 global recovery_code
 def authenticate(route,**fields):
  return request('POST',route,urllib.parse.urlencode(fields),{'Content-Type':'application/x-www-form-urlencoded'})
 page=authenticate('/login',**creds)[1]
 first='<code' in page and 'setup key' in page
 status,result,_=authenticate('/factor',challenge=challenge(page),otp=code(secret_of(page)) if first else recovery_code)
 assert status in (200,303)
 if first: recovery_code=result.split('<pre>')[1][:20]
 get('/security')
 post('/security',**policy)
 get('/clients')
 assert post('/switch-client',client='default')=='/'
def db():
 return sqlite3.connect(root/'data/campaigns.db')
try:
 if old.exists():
  start(old)
  assert post('/setup',**creds)=='/team'
  get('/team')
  post('/save-draft',template='first',body='Existing',lang='en',button_type='QUICK_REPLY',button_label='Old label',tab='templates')
  post('/configure',sender='123456',limit=250,version='v24.0',token='offline-synthetic-value',waba='567890',tab='connection')
  stop()
  print('Built temporary 5.2 profile with a draft and sender.')
 else:
  start(src)
  with sqlite3.connect(root/'data/profiles.db') as fixture:fixture.execute("INSERT INTO profiles(id,name) VALUES ('default','Test fixture')")
  post('/setup',**creds);get('/clients');post('/switch-client',client='default')
  post('/save-draft',template='first',body='Existing',lang='en',button_type='QUICK_REPLY',button_label='Old label',tab='templates')
  post('/configure',sender='123456',limit=250,version='v24.0',token='offline-synthetic-value',waba='567890',tab='settings')
  stop()
 start(src,True);open_default()
 assert 'Old label' in get('/?tab=templates&edit=1')
 post('/save-draft',draft_id='1',template='first',body='Your order is ready.',lang='en',button_type=['URL','QUICK_REPLY','QUICK_REPLY'],button_label=['Directions','Yes','Later'],button_url=['https://example.com/','',''],tab='templates')
 assert 'Under review' in get('/?tab=templates')
 webhook({'event':'APPROVED','message_template_id':'12345'},'message_template_status_update')
 assert 'Accepted' in get('/?tab=templates')
 post('/refresh-draft',draft_id='1',tab='templates')
 assert 'Accepted' in get('/?tab=templates')
 post('/import',phones='07701234567',consent='on',source='Offline test')
 assert '9647701234567' in get('/contacts.csv?profile=default')
 post('/create',composition=1,label='Sample live queue',audience='1')
 with db() as con:cid=con.execute('select id from campaigns where demo=0').fetchone()[0]
 post('/batch',id=cid,size=1,confirm='SEND')
 time.sleep(.1)
 records=list(map(json.loads,(root/'events.jsonl').read_text().splitlines()))
 assert len(records[0]['body']['components'][-1]['buttons'])==3
 assert [b['index'] for b in records[-1]['body']['template']['components']]==['1','2']
 print('PASS legacy draft, encrypted sender, mock submission, button indices, import and queue')
 assert get('/webhook?hub.mode=subscribe&hub.verify_token=unit-test&hub.challenge=42')=='42'
 def receipt(stage):webhook({'statuses':[{'id':'message-123','status':stage}]})
 receipt('read');receipt('delivered');receipt('sent')
 event={'messages':[{'from':'9647701234567','id':'customer-reply','timestamp':str(int(time.time())),'context':{'id':'message-123'},'type':'text','text':{'body':'Table for two please'}}]}
 webhook(event);webhook(event)
 assert '<td class="num">1</td>'*4 in get('/?tab=campaigns')
 assert 'Table for two please' in get('/?tab=conversations&campaign='+str(cid))
 with db() as con:thread=con.execute('select min(seq) from messages where demo=0').fetchone()[0]
 assert get('/clients').count('<b>1</b>')==3
 post('/switch-client',client='default')
 post('/reply',thread=thread,reply='Of course',tab='conversations')
 assert 'Of course' in get('/?tab=conversations&campaign='+str(cid))
 receipt('read')
 assert get('/clients').count('<b>1</b>')==1
 post('/switch-client',client='default')
 assert 'accepted,1,1,1,1' in get('/report?profile=default&id='+str(cid)).replace('"','')
 webhook({'messages':[{'from':'9647701234567','id':'customer-file','type':'document','document':{'id':'444444','filename':'sample.pdf'}}]})
 with db() as con:seq=con.execute('select seq from messages where mid=?',('customer-file',)).fetchone()[0]
 assert 'Download attachment' in get('/?tab=conversations&campaign='+str(cid))
 assert get('/chat-media?profile=default&seq='+str(seq))=='offline-document'
 print('PASS recipient CSV and mock media download')
 post('/delete-campaign',id=cid,confirm='delete')
 assert 'Sample live queue' not in get('/')
 assert 'Table for two please' in get('/?tab=conversations')
 post('/delete-campaign',id=1,confirm='delete')
 stop();start(src,True);open_default()
 assert 'Weekend coffee offer' not in get('/')
 assert 'Of course' in get('/?tab=conversations')
 post('/save-draft',template='latest',body='New campaign',lang='en',tab='templates')
 page=get('/?tab=templates')
 assert page.index('data-name="latest"')<page.index('data-name="first"')
 status,body_text,_=request('POST','/review-status',urllib.parse.urlencode(dict(csrf=csrf,profile_id='default')),{'Content-Type':'application/x-www-form-urlencoded'})
 assert status==200 and json.loads(body_text)[-1]['label']=='Accepted'
 print('PASS signed webhook, out-of-order receipts, duplicate reply, counts, reply, delete, persistence')
 post('/save-draft',template='named_greeting',body='Dear {{1}}',samples='Example',footer='Studio',lang='en',intent='save')
 with db() as con:
  tid,state=con.execute("select id,status from compositions where name='named_greeting'").fetchone()
  assert state=='DRAFT'
 post('/submit-draft',draft_id=tid)
 obj=json.loads((root/'events.jsonl').read_text().splitlines()[-1])['body']
 assert obj['components'][0]['example']['body_text']==[['Example']]
 assert obj['components'][1]==dict(type='FOOTER',text='Studio')
 post('/refresh-draft',draft_id=tid)
 post('/create',composition=tid,label='Timed',audience=1,params='Sam')
 with db() as con:
  cid=con.execute("select id from campaigns where label='Timed'").fetchone()[0]
 post('/batch',id=cid,size=1,confirm='SEND',time_zone='Asia/Baghdad',offset='+03:00',local_time='2037-01-15T10:00')
 with db() as con:
  assert con.execute("select state from scheduled where cid=?",(cid,)).fetchone()==('waiting',)
  con.execute("update scheduled set due=? where cid=?",(int(time.time()*1000),cid))
 # No desktop or browser connected while the server runs the scheduled job.
 for _ in range(80):
  time.sleep(.1)
  with db() as con:
   if con.execute("select state from scheduled where cid=?",(cid,)).fetchone()==('finished',):break
 else:raise AssertionError('scheduled dispatch did not complete')
 obj=json.loads((root/'events.jsonl').read_text().splitlines()[-1])['body']
 assert obj['template']['components'][0]['parameters'][0]['text']=='Sam'
 print('PASS separate draft, sample, footer, actual server timer, client offline and mock campaign variable')
finally:
 if proc.poll() is None:stop()
