from pathlib import Path
from playwright.sync_api import sync_playwright
import os,tempfile,subprocess,zipfile
with tempfile.TemporaryDirectory() as tmp,sync_playwright() as pw:
 p=subprocess.Popen(['node',str(Path('server/app.mjs').resolve())],cwd=tmp,env={'PATH':os.environ['PATH'],'BLACKSWAN_PORT':'0'},stdout=subprocess.PIPE)
 try:
  origin=p.stdout.readline().decode().split()[1]
  b=pw.chromium.launch(executable_path=os.environ.get('CHROME_BIN'))
  page=b.new_page()
  errors=[]
  page.on('pageerror',lambda e:errors.append(str(e)))
  page.set_default_timeout(3500)
  page.goto(origin)
  page.request.post(origin+'/setup',form={'username':'testowner','password':'Unique-Test-only-56123!!'},headers={'Origin':origin})
  page.goto(origin+'/settings')
  csrf=page.locator('meta[name=bs-csrf]').get_attribute('content')
  page.request.post(origin+'/add-client',form={'name':'Pilot','csrf':csrf},headers={'Origin':origin})
  page.goto(origin+'/?tab=settings')
  print(page.locator('body').inner_text()[:350],errors)
  path=Path(tmp)/'City.xlsx'
  with zipfile.ZipFile(path,'w',zipfile.ZIP_DEFLATED) as f:
   f.writestr('xl/worksheets/sheet1.xml','<worksheet><sheetData><row><c r="A1"><v>7701234567</v></c></row></sheetData></worksheet>')
  page.locator('#csv').set_input_files(path)
  page.wait_for_function("document.querySelector('#phones').value==='07701234567'")
  page.locator('[name=consent]').check()
  page.locator('form[action="/import"] button').click()
  page.get_by_text('City.xlsx',exact=True).first.wait_for()
  page.goto(origin+'/?tab=campaigns')
  assert page.locator('input[name=source]').count()==1
  assert page.locator('.secondary').count()==1
  page.goto(origin+'/team')
  assert page.locator('form[action="/create-user"] input[name=cap]:checked').evaluate_all('xs=>xs.map(x=>x.value)')==['tab_clients','tab_settings','tab_profile']
  assert not errors,errors
  print('PASS browser Excel import, lists, client navigation, employee defaults')
 finally:
  p.terminate();p.wait()
