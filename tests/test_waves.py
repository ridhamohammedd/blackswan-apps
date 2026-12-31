"""Offline wave tests. Optionally pass a 5.4 src folder to exercise migration."""
import sys,os,subprocess,tempfile,sqlite3,json,time
from pathlib import Path
from playwright.sync_api import sync_playwright,expect
here=Path(__file__).resolve().parent
src=here.parent/'server'
old=Path(sys.argv[1]).resolve() if len(sys.argv)>1 else src
origin='http://127.0.0.1:8799'
creds={'username':'tester','password':'test-credentials-123','remember':'on'}
def start(path):
 global proc
 env={k:v for k,v in os.environ.items() if not k.startswith('BLACKSWAN_')}|{'BLACKSWAN_PORT':'8799','BLACKSWAN_DESKTOP':'1'}
 proc=subprocess.Popen(['node','--import',(here/'simulate.mjs').as_uri(),str(path/'app.mjs')],cwd=root,env=env,stdout=subprocess.PIPE)
 assert proc.stdout.readline().startswith(b'Open ')
def stop():
 proc.terminate();proc.wait()
def sql(query,*args):
 with sqlite3.connect(root/'data/campaigns.db') as db:return db.execute(query,args).fetchall()
def post(route,**data):
 token=page.locator('meta[name=bs-csrf]').get_attribute('content') if route!='/setup' else ''
 response=page.request.post(origin+route,headers={'Origin':origin},form={'csrf':token,'profile_id':'default','tab':'campaigns',**data},max_redirects=0)
 assert response.status==303,(response.status,route)
def numbers():
 return [event['body']['to'] for event in map(json.loads,(root/'events.jsonl').read_text().splitlines()) if event['url'].endswith('/messages')]
def wait_count(n):
 for _ in range(100):
  if len(sql("select phone from jobs where status='accepted' and campaign=?",cid))==n:return
  time.sleep(.1)
 raise RuntimeError(sql('select * from jobs'))
def snap(name):
 if os.environ.get('TEST_SCREENSHOTS'):page.screenshot(path=str(Path(os.environ['TEST_SCREENSHOTS'])/(name+'.png')),full_page=True)
with tempfile.TemporaryDirectory() as folder,sync_playwright() as pw:
 root=Path(folder)
 browser=pw.chromium.launch(executable_path=os.environ.get('CHROME_BIN'))
 page=browser.new_page(viewport={'width':1250,'height':870})
 errors=[]
 page.on('pageerror',lambda e:errors.append(str(e)))
 try:
  page.set_default_timeout(6000)
  page.on('dialog',lambda d:d.accept() if ('Confirm queue?' in d.message or d.message.startswith('Send up to ')) else d.dismiss())
  def choose(name):
   picker=page.locator('.wave-new form[method=get]')
   for box in picker.locator('[name=source]').all():
    box.set_checked(box.get_attribute('value')==name)
   expect(form.locator('button')).to_be_disabled()
   with page.expect_navigation():
    picker.locator('button').click()
   expect(form.locator('[name=source]')).to_have_value(name)
  start(old)
  with sqlite3.connect(root/'data/profiles.db') as db:db.execute("INSERT INTO profiles(id,name) VALUES ('default','Test fixture')")
  page.goto(origin)
  post('/setup',**creds);page.goto(origin)
  post('/configure',version='v24.0',sender='123456',token='synthetic-offline',waba='567890',limit=250)
  post('/import',source='Store',phones='07701234561\n07701234562\n07701234563\n07701234564',consent='on')
  post('/create',template='weekend_offer',lang='en',label='Weekend offer',audience='0')
  cid=sql("SELECT id FROM campaigns WHERE demo=0")[0][0]
  post('/batch',id=cid,size=1,confirm='SEND');wait_count(1)
  stop()
  # An interrupted request and a rejected request must both remain excluded.
  sql("UPDATE jobs SET status='sending',attempted=10 WHERE phone='9647701234562'")
  sql("UPDATE jobs SET status='rejected',attempted=20 WHERE phone='9647701234563'")
  start(src)
  page.goto(origin+'/resume')
  post('/import',source='Online',phones='+964 770 123 4561\n٠٧٧٠١٢٣٤٥٦٥\n07701234566\n07701234567\n07701234568\n07701234569',consent='on')
  post('/suppress',phones='07701234567')
  page.reload()
  assert len(sql("select * from contacts"))==9
  row=page.locator('tr[data-name="Weekend offer"]')
  row.get_by_text('Campaign settings').click()
  url=origin+'/?tab=campaigns&settings='+str(cid)
  page.wait_for_url(url)
  form=page.locator('.wave-form')
  expect(page.locator('#wave-size')).to_have_text('4')
  expect(page.locator('#wave-used')).to_have_text('3')
  expect(page.locator('#wave-pending')).to_have_text('1')
  expect(page.locator('#wave-blocked')).to_have_text('1')
  previous=form.locator('[name=previous]').input_value()
  choose('Store')
  expect(form.locator('button')).to_be_disabled()
  choose('Online')
  expect(page.locator('#wave-size')).to_have_text('4')
  # Online includes one attempted Store contact via cross-list membership.
  expect(page.locator('#wave-used')).to_have_text('1')
  form.locator('[name=order]').select_option('newest')
  form.locator('[name=audience]').fill('2')
  expect(page.locator('#wave-size')).to_have_text('2')
  snap('wave_preview')
  form.locator('button').click()
  expect(page.locator('.notice:visible').filter(has_text='queued').first).to_contain_text('Wave 2 queued')
  assert len(numbers())==1
  assert sql("select phone from jobs where wave=2 order by phone")==[('9647701234568',),('9647701234569',)]
  assert sql("SELECT phone FROM jobs WHERE status='pending' AND wave=1")==[('9647701234564',)]
  post('/queue-wave',id=cid,previous=previous,audience='2',source='Online')
  assert len(sql('select * from waves where campaign=?',cid))==2
  wave2=page.locator('tbody tr').filter(has_text='Wave 2')
  wave2.locator('.wave-send > summary').click()
  wave2.locator('[name=confirm]').fill('SEND')
  wave2.locator('button').click()
  wait_count(3)
  page.goto(url)
  assert numbers()==['9647701234561','9647701234569','9647701234568'],numbers()
  assert sql("SELECT phone FROM jobs WHERE status='pending' AND wave=1")==[('9647701234564',)]
  snap('waves')
  choose('Store')
  form.locator('[name=move_pending]').check()
  expect(page.locator('#wave-size')).to_have_text('1')
  form.locator('button').click()
  expect(page.locator('.notice:visible').filter(has_text='queued').first).to_contain_text('Wave 3 queued')
  assert sql("SELECT phone FROM jobs WHERE wave=3")==[('9647701234564',)]
  assert not sql("SELECT phone FROM jobs WHERE wave=1 AND status='pending'")
  assert len(sql("select * from jobs where campaign=?",cid))==6
  post('/suppress',phones='07701234564')
  post('/queue-wave',id=cid,previous=form.locator('[name=previous]').input_value(),audience='0',expected='900')
  assert not sql("select phone from jobs where wave=4")
  post('/queue-wave',id=cid,previous=form.locator('[name=previous]').input_value(),audience='0')
  assert sql("select phone from jobs where wave=4 order by phone")==[('9647701234565',),('9647701234566',)]
  page.goto(url)
  expect(form.locator('button')).to_be_disabled()
  assert len(set(numbers()))==len(numbers())==3
  assert 'wave' in page.request.get(origin+'/report?profile=default&id='+str(cid)).text().splitlines()[0]
  page.set_viewport_size({'width':390,'height':780})
  assert page.evaluate('document.documentElement.scrollWidth<=innerWidth')
  stop();start(src);page.goto(url)
  expect(page.locator('tbody tr')).to_have_count(4)
  expect(form.locator('button')).to_be_disabled()
  assert not errors,errors
  print('PASS migration, sources, overlapping imports, pending transfers, stale requests, independent sends, interrupted/rejected sends, opt-outs, CSV, restart and mobile')
 finally:
  if proc.poll() is None:stop()
  browser.close()
