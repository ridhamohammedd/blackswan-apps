# Portability wrapper for the existing Linux-oriented tests. No assertion changes.
import sqlite3,subprocess,os,sys,runpy
from pathlib import Path
root=Path(__file__).resolve().parents[2]
sys.path.insert(0,str(root/'tests'))
class Connection(sqlite3.Connection):
    def __exit__(self,*args):
        try:return super().__exit__(*args)
        finally:self.close()
connect=sqlite3.connect
sqlite3.connect=lambda *a,**kw:connect(*a, factory=Connection, **kw)
class Spawn(subprocess.Popen):
    def __init__(self,*args,**kwargs):
        if os.name=='nt' and 'env' in kwargs:
            kwargs['env']['SystemRoot']=os.environ['SystemRoot']
        super().__init__(*args,**kwargs)
subprocess.Popen=Spawn
assert sys.argv[1] in ['integration','test_security','migration563']
sys.argv=sys.argv[1:]
runpy.run_path(str(root/'tests'/(sys.argv[0]+'.py')),run_name='__main__')
