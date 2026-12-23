"""Offline test of mandatory and optional launch flows. Stops at the OS install boundary."""
from pathlib import Path
from playwright.sync_api import sync_playwright
import re,os,sys,tempfile,subprocess,secrets
here=Path.cwd()
kit=Path(sys.argv[1] if len(sys.argv)>1 else 'build/test').resolve()
js="""
import {readFileSync as read,existsSync,appendFileSync} from 'node:fs';
import {createPublicKey} from 'node:crypto';
import {verifyBinary,key64} from 'TRUST_PATH';
const key=read('update-public.pem'),file=read('fixture.exe');
process.env.BS_TRUST=key64(createPublicKey(key));
const info=verifyBinary(file,key);
globalThis.fetch=async(url,options={})=>{
 const path=new URL(url).pathname;
 if(path==='/blackswan-team-status')return new Response('BlackSwan-Team/5.6');
 if(path==='/desktop-report')return new Response(null,{status:204});
 if(path==='/desktop-release/v2')return new Response(JSON.stringify({...info,mandatory:existsSync('mandatory'),notes:'Synthetic release'}));
 if(path==='/desktop-release/v2/'+info.sha256+'.exe'){
  appendFileSync('attempt','1');
  let pos=0;
  return new Response(new ReadableStream({async pull(c){
   await new Promise(r=>setTimeout(r,40));c.enqueue(file.subarray(pos,pos+1048576));pos+=1048576;
   if(pos>=file.length)c.close();
  }}))
 }
 throw Error('Only offline fixtures are permitted');
}
"""
with tempfile.TemporaryDirectory() as tmp,sync_playwright() as pw:
 root=Path(tmp)
 (root/'mock.mjs').write_text(js.replace('TRUST_PATH',(here/'server/trust.mjs').as_uri()))
 (root/'fixture.exe').write_bytes((kit/'out'/('BlackSwanTeam-'+(sys.argv[2] if len(sys.argv)>2 else '5.6.2')+'.exe')).read_bytes())
 (root/'update-public.pem').write_bytes((kit/'update-public.pem').read_bytes())
 (root/'team-server-address.txt').write_text('https://team.invalid')
 import shutil
 shutil.copytree(here/'rollout/suite/prior/server',root/'before')
 prev=root/'before/app.mjs'
 prev.write_text(prev.read_text().replace("const VERSION='5.6.3'","const VERSION='5.6.4'"))
 p=subprocess.Popen(['node','--import',(root/'mock.mjs').as_uri(),prev],cwd=root,env=dict(PATH=os.environ['PATH'],BLACKSWAN_DESKTOP='1',BLACKSWAN_PORT='0'),stdout=subprocess.PIPE)
 try:
  origin=p.stdout.readline().decode().split()[1]
  browser=pw.chromium.launch(executable_path=os.environ.get('CHROME_BIN'))
  page=browser.new_page(viewport={'width':1110,'height':760})
  page.route('https://team.invalid/**',lambda r:r.fulfill(body="Hosted login fixture"))
  page.set_default_timeout(8000)
  page.goto(origin+'/start')
  page.locator('#skip').click()
  page.wait_for_url('https://team.invalid/**')
  assert not (root/'attempt').exists()
  (root/'mandatory').touch()
  page.goto(origin+'/start')
  page.locator("#offer small").filter(has_text=re.compile(r"[3-8][0-9]%")).wait_for()
  assert not page.locator('#skip').is_visible()
  if os.getenv('TEST_SCREENSHOTS'):page.screenshot(path=os.environ['TEST_SCREENSHOTS']+'/progress.png')
  page.get_by_text('Try again',exact=True).wait_for()
  assert not page.locator('#skip').is_visible()
  assert (root/'attempt').read_text()=='1'
  assert not list(root.glob('*.download'))
  print('PASS optional deferral and hosted redirect, automatic mandatory download, progress, unsupported OS recovery')
  browser.close()
 finally:p.terminate();p.wait()
