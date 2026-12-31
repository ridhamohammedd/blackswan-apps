"""Current hosted login contract over loopback with a new private test directory."""
import base64, http.client, os, re, secrets, socket, sqlite3, subprocess, sys, tempfile, urllib.parse
from pathlib import Path
from contextlib import closing,contextmanager
kit=Path(__file__).resolve().parents[2]
sys.path.insert(0,str(kit/'tests'))
from test_helpers import challenge,code,secret_of,cookies
with socket.socket() as s:
    s.bind(('127.0.0.1',0))
    port=s.getsockname()[1]

@contextmanager
def app(hosted):
    global host, origin
    host='swan.invalid' if hosted else '127.0.0.1:'+str(port)
    origin=('https://' if hosted else 'http://')+host
    env=dict(PATH=os.environ['PATH'],BLACKSWAN_PORT=str(port),SystemRoot=os.getenv('SystemRoot',''))
    if hosted:
        env.update(BLACKSWAN_PUBLIC_URL=origin,BLACKSWAN_DATA_KEY=base64.b64encode((root/'credential.key').read_bytes()).decode())
    proc=subprocess.Popen(['node','--import',(kit/'tests/lab/deny.mjs').as_uri(),kit/'server/app.mjs'],cwd=root,env=env,stdout=subprocess.PIPE)
    try:
        assert proc.stdout.readline().startswith(b'Open ')
        yield
    finally:
        proc.terminate()
        assert proc.wait()!=81

class PC:
    cookie=csrf=''
    def call(self,path,form=None,status=200,extra=None):
        with closing(http.client.HTTPConnection('127.0.0.1',port,timeout=6)) as c:
            data=urllib.parse.urlencode(dict(csrf=self.csrf,**form),doseq=True) if form is not None else None
            c.request('GET' if form is None else 'POST',path,data,{'Origin':origin,'Host':host,'Cookie':self.cookie,'Content-Type':'application/x-www-form-urlencoded',**(extra or {})})
            r=c.getresponse()
            self.cookie=cookies(self.cookie,r.getheader('Set-Cookie'))
            body=r.read().decode()
            assert r.status==status,(path,r.status,status)
            match=re.search('name="bs-csrf" content="([^"]+)"',body)
            if match:self.csrf=match[1]
            return body

def scalar(sql,*params):
    with closing(sqlite3.connect(root/'data/profiles.db')) as db:
        return db.execute(sql,params).fetchone()[0]

def password():return secrets.token_hex(18)+'Aa!'
with tempfile.TemporaryDirectory() as folder:
    root=Path(folder)
    owner=dict(username='labowner',password=password())
    with app(False):
        pc=PC()
        pc.call('/setup',owner,303)
        pc.call('/clients')
        pc.call('/add-client',{'name':'Studio'},303)
        profile=scalar('SELECT id FROM profiles')
    with app(True):
        a=PC()
        page=a.call('/login',owner)
        assert 'Save recovery codes' in a.call('/factor',dict(challenge=challenge(page),otp=code(secret_of(page))))
        assert 'Snapshot health' in a.call('/security')
        assert 'name="otp"' in a.call('/updates')
        a.call('/switch-client',dict(client=profile),303)
        a.call('/import',dict(profile_id=profile,consent='on',filename='Lab',phones='07701234561'),303)
        assert '9647701234561' in a.call('/contacts.csv?profile='+profile)
        for role in ('employee','admin','publisher'):
            user=dict(username='lab'+role,password=password())
            caps=['tab_profile','tab_settings','tab_conversations','tab_campaigns']
            if role=='publisher':caps.append('updates')
            a.call('/create-user',dict(**user,role='employee' if role=='employee' else 'admin',name=role,cap=caps,client_id=profile),303)
            b=PC()
            assert 'Approval requested' in b.call('/login',user)
            device=scalar("SELECT id FROM devices WHERE state='pending'")
            assert 'device-state' in a.call('/security')
            a.call('/security',dict(op='approve',id=device),303)
            b.call('/login',user,303)
            b.call('/profile')
            new=password()
            b.call('/password',dict(current=user['password'],next=new),303)
            user['password']=new
            b.call('/security',status=403)
            if role=='publisher':
                assert 'name="password"' in b.call('/updates')
                with closing(sqlite3.connect(root/'data/profiles.db')) as db:
                    db.execute("INSERT INTO desktop_builds VALUES('0.0.1','synthetic','{}',0,1)")
                    db.execute("INSERT INTO desktop_events VALUES(1,'publish','0.0.1',0,1,?)",('{"version":"0.0.1"}',))
                    db.commit()
                h={'X-Operation-ID':secrets.token_hex(16),'X-CSRF-Token':b.csrf}
                payload=dict(version='0.0.1',revision='1',password=new)
                b.call('/updates/withdraw',payload,400,{'X-Operation-ID':h['X-Operation-ID']})
                b.call('/updates/outcome',status=404,extra=h)
                b.call('/updates/withdraw',payload,200,h)
                assert '"accepted"' in b.call('/updates/outcome',extra=h)
                b.call('/updates/withdraw',payload,200,h)
                b.call('/updates/withdraw',payload|dict(version='0.0.2'),400,h)
                a.call('/updates/outcome',status=404,extra=h)
                assert scalar("SELECT count(*) FROM desktop_events WHERE operation='withdraw'")==1
                bad=h|{'X-Operation-ID':secrets.token_hex(16)}
                b.call('/updates/withdraw',payload|dict(password='invalid'),400,bad)
                assert '"rejected"' in b.call('/updates/outcome',extra=bad)
                print('PASS publisher decision replay, changed content, CSRF, password rejection and actor-bound outcome')
            else:b.call('/updates',status=403)
            b.call('/resume?afterUpdate=1',status=303)
            assert 'Studio' in b.call('/')
            assert 'Remember this PC' in b.call('/resume')
            b.call('/login',dict(**user,remember=1),303)
            b.call('/resume',status=303)
            b.call('/')
            settings=b.call('/?tab=settings&find=4561')
            assert 'Contact directory' not in settings and '9647701234561' not in settings
            for route in ['/contacts.csv?profile='+profile,'/report?profile='+profile+'&id=1']:
                b.call(route,status=403)
            b.call('/import-preview',dict(profile_id=profile,phones='07701234561'),403)
            print('PASS',role,'remembered device denied directory, raw downloads and preflight')
            a.call('/security',dict(op='revoke',id=device),303)
            b.call('/presence',{'active':'1'},401)
            assert 'Remember this PC' in b.call('/resume?afterUpdate=1')
            b.call('/login',user,403)
            print('PASS',role,'approval, password, scoped views, resume with and without Remember, revoked device')
