# Test-only helpers for isolated temporary accounts.
import base64,time,hmac,struct,re
def code(secret,offset=0):
    step=int(time.time()+offset)//30
    mac=hmac.digest(base64.b32decode(secret),struct.pack('>Q',step),'sha1')
    n=mac[-1]&15
    return f'{(int.from_bytes(mac[n:n+4],"big")&0x7fffffff)%1000000:06d}'
def challenge(page):
    return re.search(r'name="challenge" value="([^"]+)"',page)[1]
def secret_of(page):
    return re.search('<code[^>]*>([A-Z2-7]{32})</code>',page)[1]
policy=dict(op='limits',devices=3,daily=5000,campaign=10000,approval=2000,dayUSD=10000,monthUSD=100000,rate=5,mask=1)
def cookies(old,new):
    if not new:return old
    pair=new.split(';')[0]
    return '; '.join([item for item in old.split('; ') if item and item.split('=')[0]!=pair.split('=')[0]]+[pair])
