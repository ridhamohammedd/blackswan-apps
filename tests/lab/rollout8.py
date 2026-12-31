"""Run only inside disposable Linux lab. Never touch the historic manifest or operator scripts."""
from pathlib import Path
import hashlib, json, shutil, subprocess, sys, tempfile
src=Path.cwd()
baseline=Path(sys.argv[1]).resolve()
def hashes(folder):
 return {p.name:hashlib.sha256(p.read_bytes()).hexdigest() for p in folder.iterdir()}
with tempfile.TemporaryDirectory() as tmp:
 root=Path(tmp)
 for d in ['server','tests','desktop','installer','docs','tools','rollout','release']:
  shutil.copytree(src/d,root/d)
 suite=root/'rollout/suite'
 manifest=suite/'versions.json'
 versions=json.loads(manifest.read_text())
 assert hashes(baseline)==versions['5.6.5']
 assert hashes(src/'server')==json.loads((src/'tests/lab/pr8-hashes.json').read_text())
 versions['review-pr8']=hashes(src/'server')
 manifest.write_text(json.dumps(versions))
 # Use distinct names in this temporary copy. Keep all checksum and table checks.
 up=suite/'upgrade.py'
 up.write_text(up.read_text().replace('5.6.5','review-pr8').replace('5.6.3','5.6.5'))
 rehearsal=suite/'rehearse.py'
 text=rehearsal.read_text().replace("u.version(u.old)=='5.6.3'","u.version(u.old)=='5.6.5'")
 # SQL-only migration fixture omits memberships, lists and waves. Open its workspace
 # with the verified prior version to run that version's normal startup before comparing.
 text=text.replace('  shutil.copytree(previous,u.code)',"""  u.subprocess.run([u.shutil.which('node'),'--input-type=module','-e',f'''
   import {{DatabaseSync}} from 'node:sqlite';
   import {{openDashboards}} from "{(previous/'dashboard.mjs').resolve().as_uri()}";
   const db=new DatabaseSync('data/profiles.db');
   const api=openDashboards(db,{{loadSender(){{}}}});
   for(const row of db.prepare('SELECT id FROM profiles').all())api.workspace(row.id);
  '''],cwd=folder,check=True)
  shutil.copytree(previous,u.code)""")
 rehearsal.write_text(text)
 runner=suite/'test.sh'
 runner.write_text(runner.read_text().replace('"$root/dry" rollout/suite/prior/server','"$root/dry" "$REVIEW_BASE"'))
 import os
 env={k:v for k,v in os.environ.items() if not k.startswith(('BLACKSWAN_','RESTIC_','BS_'))}
 subprocess.run(['bash','rollout/suite/test.sh'],cwd=root,env=env|{'REVIEW_BASE':str(baseline)},check=True)
