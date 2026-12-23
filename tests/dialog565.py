from playwright.sync_api import sync_playwright
from pathlib import Path
import os,sys
from urllib.parse import urlsplit,parse_qs
root=Path(sys.argv[1])
with sync_playwright() as driver:
 browser=driver.chromium.launch(executable_path=os.environ['CHROME_BIN'])
 page=browser.new_page()
 page.set_default_timeout(3000)
 actions=[]
 def route(r):
  path=urlsplit(r.request.url).path[1:]
  if r.request.method=='POST':
   actions.append((path,parse_qs(r.request.post_data)))
   return r.fulfill(status=400,json={'error':'fixture'})
  if path in ('updates.js','launch.js','owner','admin','desktop-entry','resume','login'):
   return r.fulfill(body=(root/path).read_bytes(),content_type='text/javascript' if path.endswith('.js') else 'text/html')
  r.fulfill(status=204)
 page.route('**/*',route)
 base='https://team.invalid/'
 for who,field in [('owner','otp'),('admin','password')]:
  page.goto(base+who)
  assert page.locator('#release-confirm input').count()==1
  assert not page.locator('#release-confirm').is_visible()
  for op in ['publish','withdraw']:
   form=page.locator('form[data-action='+op+']').first
   if op=='publish':form.locator('[value=all]').check()
   form.locator('button').click()
   dialog=page.locator('#release-confirm')
   dialog.wait_for()
   value=dialog.locator('input[name='+field+']')
   assert value.input_value()==''
   value.fill('123456')
   n=len(actions)
   dialog.locator('#dismiss').click()
   assert len(actions)==n
   form.locator('button').click()
   assert value.input_value()==''
   value.fill('123456')
   with page.expect_response(base+'updates/'+op):dialog.locator('#approve').click()
   assert actions[-1][1][field]==['123456'] and len(actions)==n+1
 page.goto(base+'login')
 for name in ('username','password','machine'):
  assert page.locator('input[name='+name+']').evaluate("el=>getComputedStyle(el).webkitTextFillColor")=='rgb(0, 0, 0)'
 for hint,dest in [("~updated","?afterUpdate=1"),("","")]:
  page.goto(base+'desktop-entry#12345'+hint,wait_until='commit')
  page.wait_for_url(base+'resume'+dest)
  assert page.evaluate('sessionStorage.desktopPort')=='12345'
 print('PASS confirmation dialogs, cancel, clearing, submit, black login text, restart routing')
 browser.close()
