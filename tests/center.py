"""Loopback-only browser exercise. Run from kit root using Caddy and Playwright."""
import os,sys,subprocess,tempfile,secrets,hashlib,sqlite3,json,base64
from pathlib import Path
from test_helpers import code
from playwright.sync_api import sync_playwright
here=Path.cwd()
folder=Path(sys.argv[1] if len(sys.argv)>1 else 'build/test').resolve()
with tempfile.TemporaryDirectory() as tmp,sync_playwright() as pw:
 d=Path(tmp)
 password=secrets.token_hex(24)
 salt=secrets.token_bytes(16)
 (d/'owner.json').write_text(json.dumps(dict(name='Test Owner',username='owner',password_hash=salt.hex()+':'+hashlib.scrypt(password.encode(),salt=salt,n=16384,r=8,p=1).hex())))
 (d/'update-public.pem').write_bytes((folder/'update-public.pem').read_bytes())
 base='https://127.0.0.1:18956'
 env=dict(PATH=os.environ['PATH'],HOME=tmp,XDG_CONFIG_HOME=tmp,XDG_DATA_HOME=tmp)
 offset=0
 def fresh():
  global offset
  offset+=30
  (d/'offset-ms').write_text(str(offset*1000))
  return code(secret,offset)
 (d/'offset-ms').write_text('0')
 server=subprocess.Popen(['node','--import',here/'tests/clock.mjs',here/'server/app.mjs'],cwd=d,stdout=subprocess.PIPE,env=env|dict(BLACKSWAN_PUBLIC_URL=base,BLACKSWAN_PORT='18955',BLACKSWAN_OWNER_FILE='owner.json',BLACKSWAN_DATA_KEY=base64.b64encode(os.urandom(32)).decode()))
 (d/'Caddyfile').write_text('{\n admin off\n auto_https disable_redirects\n skip_install_trust\n}\n127.0.0.1:18956 {\n tls internal\n reverse_proxy 127.0.0.1:18955\n}\n')
 proxy=subprocess.Popen(['caddy','run','--config',d/'Caddyfile'],cwd=d,env=env,stderr=None)
 try:
  assert server.stdout.readline().startswith(b'Open')
  with sqlite3.connect(d/'data/profiles.db') as db:db.execute('UPDATE users SET temporary=0')
  browser=pw.chromium.launch(executable_path=os.environ.get('CHROME_BIN'))
  page=browser.new_page(ignore_https_errors=True,viewport=dict(width=1280,height=875))
  errors=[];page.on('pageerror',lambda e:errors.append(str(e)));page.on('dialog',lambda x:x.accept())
  page.set_default_timeout(10000)
  import time
  time.sleep(1)
  page.goto(base)
  page.fill('[name=username]','owner');page.fill('[name=password]',password);page.click('button')
  secret=page.locator('code').inner_text()
  page.fill('[name=otp]',fresh());page.get_by_role('button',name='Verify',exact=True).click()
  page.get_by_text('Continue',exact=True).click()
  page.click('a[href="/security"]')
  page.get_by_text('Emergency controls',exact=True).wait_for()
  if os.getenv('TEST_SCREENSHOTS'):page.screenshot(path=os.environ['TEST_SCREENSHOTS']+'/security.png')
  page.click('a[href="/updates"]')
  def button(name):page.get_by_role('button',name=name,exact=True).first.click()
  def shot(name):
   if os.getenv('TEST_SCREENSHOTS'):page.screenshot(path=os.environ['TEST_SCREENSHOTS']+'/'+name+'.png')
  page.locator('#upload').wait_for();shot('empty')
  for i in [0,1]:
   v='5.6.'+str(i+1)
   file=folder/f'out/BlackSwanTeam-{v}.exe'
   if i==0:
    page.set_input_files('#exe',file)
   else:
    page.evaluate("() => { const input=document.createElement('input');input.id='drop-fixture';input.type='file';input.hidden=true;document.body.appendChild(input) }")
    page.set_input_files('#drop-fixture',file)
    page.evaluate('''() => {
     const dt=new DataTransfer(),drop=document.querySelector('.drop');
     dt.items.add(document.querySelector('#drop-fixture').files[0]);
     for(const type of ['dragover','drop'])drop.dispatchEvent(new DragEvent(type,{dataTransfer:dt,cancelable:true}));
     document.querySelector('#drop-fixture').remove();
    }''')
   page.fill('[name=notes]','Centralized desktop updates' if i==0 else 'Improved restart recovery')
   page.fill('[name=changes]','Updates, reporting and verification.')
   if i:page.select_option('#upload select','required')
   assert page.input_value('#upload [name=version]')==v
   button('Upload and validate')
   page.get_by_text('Verified '+v+'. Ready to publish.',exact=True).wait_for()
   page.locator('form[data-action=publish] [name=otp]').first.fill(fresh())
   button('Publish Update')
   page.locator('.score strong').first.get_by_text(v).wait_for()
  shot('center')
  page.set_viewport_size(dict(width=375,height=720))
  assert page.evaluate('document.documentElement.scrollWidth<=innerWidth')
  page.locator('form[data-action=withdraw] [name=otp]').first.fill(fresh())
  button('Withdraw Update')
  page.locator('.score strong').first.get_by_text('None').wait_for()
  assert not errors,errors
  print('PASS private HTTPS, browser file selection and simulated drop, validation, optional and mandatory publish, withdraw, narrow layout')
  browser.close()
 finally:
  for p in [proxy,server]:p.terminate();p.wait()
