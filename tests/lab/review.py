"""Independent offline acceptance suite. Run with Python 3.12 from the source root."""
import concurrent.futures
import os
from pathlib import Path
import subprocess
import sys
import time

ROOT = Path(__file__).resolve().parents[2]
if Path.cwd().resolve() != ROOT:
    raise SystemExit('Run from the source root.')
if (ROOT/'data').exists():
    raise SystemExit('Use a clean test checkout without data.')
OUT = ROOT/'build'/'review'
OUT.mkdir(parents=True, exist_ok=True)
# Child fixtures set their own isolated secrets. Do not forward operational settings.
env = {k:v for k,v in os.environ.items() if k.upper() in {
    'HOME','USERPROFILE','LOCALAPPDATA','APPDATA','SYSTEMROOT','PATH','TEMP','TMP',
    'TMPDIR','CHROME_BIN','NODE_PATH','PLAYWRIGHT_BROWSERS_PATH','COMSPEC','PATHEXT',
    'LANG','LC_ALL','SYSTEMDRIVE','WINDIR','PROGRAMFILES','PROGRAMFILES(X86)'}}
env.update(PYTHONDONTWRITEBYTECODE='1', PYTHONUTF8='1')
commands = [
    'node tests/lab/launch.mjs',
    'node tests/smoke.mjs',
    'node tests/lab/model.test.mjs',
    'node tests/lab/import.mjs',
    'node tests/lab/backend.mjs',
    'node tests/lab/restart.mjs',
    'python tests/lab/recovery.py',
    'node tests/lab/overlap.mjs',
    'python tests/lab/security.py',
    'python tests/lab/compat.py integration',
    'python tests/lab/compat.py migration563 rollout/suite/prior/server',
    'python tests/lab/compat.py test_security'
]

def run(command):
    args = command.split()
    if args[0] == 'python':
        args[0] = sys.executable
    start = time.monotonic()
    try:
        result = subprocess.run(args, env=env, stdout=subprocess.PIPE,
                                stderr=subprocess.STDOUT, timeout=240)
        text = result.stdout.decode('utf8','replace').replace('\r','')
        rc = result.returncode
    except subprocess.TimeoutExpired:
        text, rc = 'timeout', 124
    for path in [ROOT, Path.home()]:
        text = text.replace(str(path),'[local]').replace(path.as_posix(),'[local]')
    status = f'{command} | exit {rc} | {time.monotonic()-start:.1f}s'
    (OUT/('-'.join(command.split()).replace('/','_')+'.txt')).write_text(
        status+'\n'+text, encoding='utf8', newline='\n')
    print(status,flush=True)
    return rc

modules = sorted(p for directory in ('server','tests','tests/lab')
                 for p in Path(directory).glob('*.mjs'))
for module in modules:
    subprocess.run(['node','--check',str(module)],check=True,env=env)
(OUT/'syntax.txt').write_text(f'PASS {len(modules)} modules\n'+'\n'.join(
    m.as_posix() for m in modules)+'\n',encoding='utf8',newline='\n')
print('Syntax passed',len(modules),flush=True)
with concurrent.futures.ThreadPoolExecutor(2) as pool:
    browser = pool.submit(run,'node tests/lab/browser.mjs')
    codes = [run(command) for command in commands]
    codes.append(browser.result())
print(f'{codes.count(0)}/{len(codes)} passed')
sys.exit(int(any(codes)))
