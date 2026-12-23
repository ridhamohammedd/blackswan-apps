import os,subprocess,signal,tempfile,secrets,shutil,re
from pathlib import Path
from playwright.sync_api import sync_playwright
with tempfile.TemporaryDirectory() as d, sync_playwright() as pw:
 for name in ['server','tools']: shutil.copytree(name,Path(d)/name)
 p=subprocess.Popen(['node','tools/dev.mjs'],cwd=d,stdout=subprocess.PIPE,start_new_session=True)
 try:
  origin=re.search(r'http://127\.0\.0\.1:\d+',p.stdout.readline().decode())[0]
  browser=pw.chromium.launch(executable_path=os.environ.get('CHROME_BIN'))
  page=browser.new_page()
  page.set_default_timeout(4000)
  page.route('**/*',lambda r:r.continue_() if r.request.url.startswith(origin+'/') else r.abort())
  errors=[]
  page.on('pageerror',lambda e:errors.append(str(e)))
  def go(path):page.goto(origin+path)
  def post(path,data):
   token=page.locator('meta[name=bs-csrf]')
   if token.count():data['csrf']=token.get_attribute('content')
   return page.request.post(origin+path,headers={'Origin':origin},form=data,max_redirects=0).status
  def login(path,user,pwd):
   go('/')
   form=page.locator(f'form[action="{path}"]')
   form.locator('[name=username]').fill(user)
   form.locator('[name=password]').fill(pwd)
   form.locator('button').click()
   page.wait_for_selector('meta[name=bs-csrf]',state='attached')
  pwd=secrets.token_urlsafe(21)
  login('/setup','testowner',pwd)
  go('/clients')
  assert page.locator('.card.add').count()==1 and page.locator('form.card').count()==0
  for k in ['Studio A','Studio B']:
   assert post('/add-client',dict(name=k))==303
   go('/clients')
  ids=page.locator('form.card input[name=client]').evaluate_all('all=>all.map(e=>e.value)')
  assert len(set(ids))==2
  for role,cap in [('employee','monitor'),('admin','tab_settings')]:
   assert post('/create-user',dict(username=role,name='Test '+role,password=pwd,role=role,client_id=ids[0],cap=cap))==303
  assert post('/logout',{})==303
  for role in ['employee','admin']:
   login('/login',role,pwd)
   assert post('/password',dict(current=pwd,next=secrets.token_urlsafe(24)))==303
   go('/')
   assert 'Studio A' in page.inner_text('body') and 'Studio B' not in page.inner_text('body')
   assert page.locator('a.card.add').count()==0
   assert post('/switch-client',dict(client=ids[1]))==403
   assert post('/add-client',dict(name='Test C'))==403
   if role=='employee':assert page.request.get(origin+'/contacts.csv?profile='+ids[0]).status==403
   else:
    go('/?tab=settings')
    assert not page.locator('form[action="/add-client"]').count()
   assert post('/logout',{})==303
  login('/login','testowner',pwd)
  assert page.locator('form.card').count()==2
  assert not errors,errors
  print('PASS disposable dev UI, owner setup, two clients, first-login password changes, assignment routing, account restrictions, sign-out and owner return')
  browser.close()
 finally:
  os.killpg(p.pid,signal.SIGTERM);p.wait()
