"""Make the private owner kit from an unmodified 5.6.1 developer tree. Excludes local outputs and keys."""
import json,hashlib,zipfile,gzip,sys
from pathlib import Path as P
def sha(b):return hashlib.sha256(b).hexdigest()
out=P(sys.argv[1])
runtime=P(sys.argv[2])
manifest=json.loads(P('rollout/host/versions.json').read_text())['5.6.1']
items={}
for p in ['rollout/Build-Employee-Installer.cmd','rollout/finish.mjs','rollout/BlackSwan_5_6_1_Walkthrough.txt','rollout/host/upgrade.py','rollout/host/versions.json','templates/Setup.template','templates/payload.json','tools/prepare.mjs','tools/sign.mjs','server/trust.mjs']:
 items[p.removeprefix('rollout/')]=P(p).read_bytes()
for f,h in manifest.items():
 b=(P('server')/f).read_bytes()
 if sha(b)!=h:raise ValueError('Different server inputs')
 items['host/server/'+f]=b
items['engine/node.exe']=gzip.decompress((runtime/'node.gz').read_bytes())
if sha(items['engine/node.exe'])!='48d1892809ac34d21aed7b21b3fbf6d6a4273b34a6637215e02f2d8fcefcb38e':raise ValueError('Unexpected runtime')
items['engine/Node-LICENSE.rtf']=(runtime/'Node-LICENSE.rtf').read_bytes()
items['SHA256SUMS.txt']=b''.join(row for row in P('SHA256SUMS.txt').read_bytes().splitlines(keepends=True) if b'  templates/' in row)
items['inputs.json']=json.dumps({f:sha(b) for f,b in items.items() if f.startswith(('host/','templates/','tools/','server/','engine/','SHA256SUMS'))},indent=2).encode()
with zipfile.ZipFile(out,'x',compression=zipfile.ZIP_DEFLATED,compresslevel=5) as z:
 for f,b in items.items():
  if b'-----BEGIN PRIVATE KEY-----' in b:raise ValueError('Confidential material')
  z.writestr('BlackSwan-Owner-561/'+f,b)
with zipfile.ZipFile(out) as z:
 if z.testzip():raise ValueError('Archive integrity failure')
 print(len(items),'verified files',sha(out.read_bytes()))
