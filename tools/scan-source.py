"""Offline staged-file heuristic. Review findings manually. Does not print values."""
import re,subprocess,pathlib
def git(*args):return subprocess.check_output(['git',*args])
rules=[rb'-----BEGIN (?:[A-Z0-9]+ )*PRIVATE KEY-----',rb'(?:gh[pousr]_|github_pat_|xox[baprs]-|EAA)[a-zA-Z0-9_-]{26,}',rb'AKIA[A-Z0-9]{16}',rb'https?://[^/\s:@]+:[^/\s@]+@',rb'(?i)(?:password|access.token|api.key|app.secret|session.token|data.key|totp.secret)\s*[:=]\s*["\x27][a-zA-Z0-9+/=_.!-]{12,}["\x27]',rb'otpauth://[^\s]+secret=[A-Z2-7]{16,}']
issues=0
for filename in git('ls-files','-z').decode().split('\0'):
 if not filename:continue
 data=pathlib.Path(filename).read_bytes()
 if re.search(r'(?i)\.(?:sqlite3?|db|gpg|zip|pem|key|exe|env|log|pfx|bak)$',filename) or len(data)>2_000_000:
  print('review file',filename);issues+=1
 for i,pattern in enumerate(rules):
  for m in re.finditer(pattern,data):
   print('review pattern',i,filename,data[:m.start()].count(b'\n')+1);issues+=1
print('Review candidates:',issues)
raise SystemExit(int(bool(issues)))
