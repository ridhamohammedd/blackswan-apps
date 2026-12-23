from pathlib import Path as P
import hashlib,json,shutil,gzip,sys
sha=lambda b:hashlib.sha256(b).hexdigest()
build=P(sys.argv[1]); root=P(sys.argv[2]); root.mkdir()
def save(name,data):
 dest=root/name;dest.parent.mkdir(parents=True,exist_ok=True);dest.write_bytes(data)
for name in ['finish.mjs','Build-563.cmd','README.txt']:save(name,(P('rollout/windows563')/name).read_bytes())
for name in ['server/trust.mjs','tools/sign.mjs','tools/prepare.mjs']:save(name,P(name).read_bytes())
save('engine/node.exe',gzip.decompress(P('rollout/suite/base/node.gz').read_bytes()))
save('engine/Node-LICENSE.rtf',P('rollout/suite/base/Node-LICENSE.rtf').read_bytes())
app=(build/'BlackSwanTeam.exe').read_bytes()
setup=(build/'TeamSetup.exe').read_bytes()
assert setup.count(app)==1 and sha((root/'engine/node.exe').read_bytes())=='48d1892809ac34d21aed7b21b3fbf6d6a4273b34a6637215e02f2d8fcefcb38e'
save('templates/Setup.template',setup)
save('templates/payload.json',json.dumps(dict(offset=setup.index(app),length=len(app),hash=sha(app))).encode())
save('SHA256SUMS.txt',''.join(sha(p.read_bytes())+'  '+p.relative_to(root).as_posix()+'\n' for p in (root/'templates').iterdir()).encode())
save('inputs.json',json.dumps({p.relative_to(root).as_posix():sha(p.read_bytes()) for p in root.rglob('*') if p.is_file()},indent=2).encode())
