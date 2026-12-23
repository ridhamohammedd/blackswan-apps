"""Run from developer kit root with synthetic data only. First argument is the staging-only generated Hostinger folder, then original server folder."""
import os,sys,shutil,importlib.util,unittest.mock as mock,base64,time
from pathlib import Path
rootKit=Path(sys.argv[1]).resolve()
sys.argv=sys.argv[1:]
sys.path.insert(0,str(Path('tests').resolve()))
# Reuse the disposable legacy fixture and migration checks.
def rehearse(folder,previous):
 spec=importlib.util.spec_from_file_location('upgrade',rootKit/'upgrade.py')
 u=importlib.util.module_from_spec(spec);spec.loader.exec_module(u)
 u.kit=rootKit
 with mock.patch.object(u.os,'geteuid',return_value=0),mock.patch.object(u.os,'getuid',return_value=0):
  for name in ['code','old','stage','state','env','unit','caddy','pub','drop','vault']:
   setattr(u,name,folder/'host'/getattr(u,name).relative_to('/'))
  u.node=Path(shutil.which('node'))
  u.host='isolated.invalid'
  for p in [u.state.parent,u.code.parent,u.vault.parent,u.caddy,u.unit.parent]:p.mkdir(parents=True,exist_ok=True)
  u.unit.write_text('test unit')
  u.env.write_text('BLACKSWAN_DATA_KEY='+base64.b64encode((folder/'credential.key').read_bytes()).decode())
  (u.caddy/'Caddyfile').write_text('test site')
  shutil.copytree(previous,u.code)
  u.state.mkdir();shutil.copytree(folder/'data',u.state/'data')
  u.pub.parent.mkdir();u.drop.parent.mkdir();u.drop.touch();shutil.copyfile(rootKit/'update-public.pem',u.pub)
  props={'User':'blackswan','Group':'blackswan','ActiveState':'active','WorkingDirectory':str(u.state),'FragmentPath':str(u.unit),'EnvironmentFiles':str(u.env),'ExecStart':str(u.node)+' '+str(u.code/'app.mjs')}
  u.prop=props.get
  orig=u.run
  def fake(*args):
   if args[0] in ['systemctl','runuser']:return ''
   return orig(*args)
  u.run=fake
  u.host_checks('check')
  u.pub.write_text('wrong')
  try:u.host_checks('check');raise AssertionError()
  except RuntimeError as e:assert 'key differs' in str(e)
  shutil.copyfile(rootKit/'update-public.pem',u.pub)
  (u.code/'extra').touch()
  try:u.host_checks('check');raise AssertionError()
  except RuntimeError as e:assert 'Code differs' in str(e)
  (u.code/'extra').unlink()
  print('PASS key mismatch and source drift denied')
  props['ActiveState']='inactive'
  u.host_checks('backup');u.backup()
  u.host_checks('apply')
  with mock.patch('builtins.input',return_value='APPLY-565'),mock.patch.object(u.P,'stat',autospec=True,side_effect=stat0):
   u.apply()
  assert u.version(u.old)=='5.6.3'
  assert u.sha(u.env)==u.sha(u.mirror(u.env))
  props['ActiveState']='active'
  env=dict(PATH=os.environ['PATH'],BLACKSWAN_PORT='18959',BLACKSWAN_PUBLIC_URL='https://isolated.invalid',BLACKSWAN_UPDATE_PUBLIC_KEY=str(u.pub),BLACKSWAN_DATA_KEY=u.env.read_text().split('=',1)[1])
  server=u.subprocess.Popen([str(u.node),u.code/'app.mjs'],cwd=u.state,env=env,stdout=u.subprocess.PIPE)
  try:
   assert server.stdout.readline().startswith(b'Open')
   u.host_checks('verify')
   time.sleep(11)
   connect=u.http.client.HTTPConnection
   with mock.patch.object(u.http.client,'HTTPConnection',side_effect=lambda h,p,timeout:connect('127.0.0.1',18959,timeout=timeout)):
    u.verify()
   print('PASS offline copy, stage, code switch, started new server and compared business data')
  finally:server.terminate();server.wait()
stat=Path.stat
def stat0(*args,**kwargs):
 v=stat(*args,**kwargs)
 if 'host/etc/' in str(args[0]):
  return mock.Mock(st_uid=0,st_mode=v.st_mode)
 return v
src=Path('tests/migration563.py').read_text().replace("  before=capture();","  rehearse(d,prior)\n  before=capture();")
exec(compile(src,'migration.py','exec'))
