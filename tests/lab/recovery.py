"""Exercise the backup verifier and actual restore in a disposable directory, without Restic."""
import hashlib
import json
import os
import sqlite3
import subprocess
import sys
import tempfile
from contextlib import closing
from pathlib import Path

kit = Path(__file__).resolve().parents[2]
script = (kit/'deploy/security/backup.sh').read_text('utf8')
verify = script.split("<<'PY'\n",1)[1].split("\nPY\n",1)[0]
parse = script.split("python3 -c '",1)[1].split("')",1)[0]
env = {k:v for k,v in os.environ.items() if k in ('PATH','SystemRoot','SYSTEMROOT','TEMP','TMP','HOME','USERPROFILE')}
def command(*cmd, stdin=None):
    return subprocess.run(cmd, cwd=work, env=env, input=stdin, capture_output=True, timeout=15)

with tempfile.TemporaryDirectory() as tmp:
    work = Path(tmp)
    target = work/'repository-copy'
    shot = target/'backups/snapshot-test'
    releases = target/'releases/team-v1'
    shot.mkdir(parents=True)
    releases.mkdir(parents=True)
    active = work/'data'
    active.mkdir()
    (active/'marker').write_bytes(b'original')
    client = 'client-12345678-0000-4000-8000-000000000001.db'
    names = ['profiles.db', client]
    manifest = shot/'manifest.json'
    payload = b'non-executable fixture'
    digest = hashlib.sha256(payload).hexdigest()
    artifact = releases/(digest+'.exe')
    artifact.write_bytes(payload)
    with closing(sqlite3.connect(shot/names[0])) as db:
        db.executescript('CREATE TABLE sessions(token TEXT);CREATE TABLE desktop_builds(sha TEXT);')
        db.execute('INSERT INTO desktop_builds VALUES(?)',(digest,))
        db.commit()
    with closing(sqlite3.connect(shot/client)) as db:
        db.executescript("CREATE TABLE suppressed(phone TEXT);INSERT INTO suppressed VALUES('fixture');CREATE TABLE jobs(status TEXT);INSERT INTO jobs VALUES('uncertain');")
    manifest.write_text(json.dumps(dict(files=names)))
    def check():
        return command(sys.executable,'-c',verify,str(target)).returncode
    def restore():
        return command('node',str(kit/'server/restore.mjs'),str(shot),'--server-stopped').returncode
    record = json.dumps(dict(message_type='summary',snapshot_id=digest)).encode()+b'\n'
    for data in (b'',record+record,record.replace(digest.encode(),b'bad')):
        assert command(sys.executable,'-c',parse,stdin=data).returncode!=0
    assert command(sys.executable,'-c',parse,stdin=record).stdout.strip()==digest.encode()
    assert check()==0
    artifact.write_bytes(b'corrupt')
    assert check()!=0
    artifact.write_bytes(payload)
    print('PASS snapshot ID parsing and catalogued artifact integrity')
    original = (shot/client).read_bytes()
    for label,content in [('empty',b''),('truncated',original[:120]),('malformed',b'bad'*40)]:
        (shot/client).write_bytes(content)
        assert check()!=0, label+' database passed backup validation'
        assert restore()!=0, label+' database accepted for restore'
        assert (active/'marker').read_bytes()==b'original'
    (shot/client).write_bytes(original)
    for files in (names*2,names[:1],names+['campaigns.db']):
        manifest.write_text(json.dumps(dict(files=files)))
        assert check()!=0 and restore()!=0
        assert (active/'marker').read_bytes()==b'original'
    manifest.write_text(json.dumps(dict(files=names)))
    assert check()==0 and restore()==0
    with closing(sqlite3.connect(active/client)) as db:
        assert db.execute('SELECT * FROM jobs').fetchall()==[('uncertain',)]
        assert db.execute('SELECT * FROM suppressed').fetchall()==[('fixture',)]
    with closing(sqlite3.connect(active/names[0])) as db:
        assert db.execute('SELECT count(*) FROM sessions').fetchone()==(0,)
    assert next(work.glob('data-before-restore-*/marker')).read_bytes()==b'original'
    print('PASS damaged databases and inconsistent manifests rejected, two valid databases restored with prior directory retained')
