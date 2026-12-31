from contextlib import closing
"""Arabic name imports through Chromium, real XLSX and CSV. Synthetic loopback only."""
from pathlib import Path
from playwright.sync_api import sync_playwright,expect
import csv, os, sqlite3, tempfile, subprocess, secrets, io
from openpyxl import Workbook
with tempfile.TemporaryDirectory() as temp,sync_playwright() as pw:
 root=Path(temp)
 proc=subprocess.Popen(['node','--import',Path('tests/lab/deny.mjs').resolve().as_uri(),str(Path('server/app.mjs').resolve())],cwd=root,env={'SystemRoot':os.getenv('SystemRoot',''),'PATH':os.environ['PATH'],'BLACKSWAN_PORT':'0'},stdout=subprocess.PIPE)
 try:
  origin=proc.stdout.readline().decode().split()[1]
  browser=pw.chromium.launch(executable_path=os.environ['CHROME_BIN'])
  page=browser.new_page()
  page.set_default_timeout(6000)
  page.route('**/*',lambda r:r.continue_() if r.request.url.startswith(origin+'/') else r.abort())
  page.goto(origin)
  def post(route,**fields):
   res=page.request.post(origin+'/'+route,form=fields,headers={'Origin':origin},max_redirects=0)
   assert res.status==303,(route,res.status)
  post('setup',username='synthetic',password=secrets.token_hex(22)+'!Aa1')
  page.goto(origin+'/settings')
  csrf=page.locator('meta[name=bs-csrf]').get_attribute('content')
  post('add-client',name='Samer',csrf=csrf)
  with closing(sqlite3.connect(root/'data/profiles.db')) as reg:
   client=reg.execute("SELECT id FROM profiles WHERE name='Samer'").fetchone()[0]
  post('switch-client',client=client,csrf=csrf)
  book=Workbook()
  book.active.append(['رقم الهاتف','الاسم'])
  book.active.append([7701234567,'زينب حسن'])
  book.save(root/'Arabic.xlsx')
  with (root/'Arabic.csv').open('w',encoding='utf-8-sig',newline='') as f:
   csv.writer(f).writerows([['الاسم','رقم الهاتف'],['رضا, "علي"','٠٧٧٠١٢٣٤٥٦٨']])
  for filename,column in [('Arabic.xlsx','A'),('Arabic.csv','B')]:
   page.goto(origin+'/?tab=settings')
   page.check('#include-name')
   page.select_option('#phone-column',column)
   page.set_input_files('#csv',root/filename)
   expect(page.locator("#list-file")).to_have_value(filename)
   page.check('[name=consent]')
   page.click('#preflight')
   expect(page.locator("#preflight-result")).to_contain_text("1 valid")
   with page.expect_navigation():
    page.locator('form[action="/import"] button').last.click()
  result=page.request.get(origin+'/contacts.csv?profile='+client)
  data=list(csv.reader(io.StringIO(result.body().decode('utf-8-sig'))))
  assert data==[['phone','name','source','opted_out'],['9647701234567','زينب حسن','Arabic.xlsx','no'],['9647701234568','رضا, "علي"','Arabic.csv','no']],data
  print('PASS real XLSX, UTF-8 BOM CSV, Arabic headings, Arabic digits, quoted comma and quotes, preflight, stored names and export')
  browser.close()
 finally:
  proc.terminate();proc.wait()
