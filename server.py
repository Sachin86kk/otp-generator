"""Single-process local verification workbench. Python 3.10+."""
import os, re, secrets, time, hmac, json, ssl, smtplib, threading
from email.message import EmailMessage
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

mode = os.getenv('OTP_MODE','sandbox')
if mode not in ('sandbox','smtp'):
    raise SystemExit('Choose sandbox or smtp')
if mode == 'smtp':
    for name in ('SMTP_HOST','SMTP_USER','SMTP_PASSWORD','SMTP_FROM'):
        if not os.getenv(name):
            raise SystemExit('Missing '+name)
key = os.getenv('OTP_API_KEY','')
if key and len(key)<32:
    raise SystemExit('Use a random API key of at least 32 characters')
secret = secrets.token_bytes(32)
records, history = {}, []
lock = threading.Lock()

def deliver(address, code):
    msg = EmailMessage()
    msg['From'], msg['To'] = os.environ['SMTP_FROM'], address
    msg['Subject'] = 'Your Pinpost verification code'
    msg.set_content(f'Your code is {code}. It expires in 5 minutes. Do not share it. If you did not request this, ignore this email.')
    with smtplib.SMTP_SSL(os.environ['SMTP_HOST'], int(os.getenv('SMTP_PORT','465')),
                          context=ssl.create_default_context(), timeout=10) as client:
        client.login(os.environ['SMTP_USER'], os.environ['SMTP_PASSWORD'])
        client.send_message(msg)

def digest(token, code):
    return hmac.digest(secret,(token+code).encode(),'sha256')

def action(path, data):
    with lock:
        now = time.monotonic()
        for token, row in list(records.items()):
            if row['until'] <= now:
                del records[token]
        if path == '/v1/send':
            addr = data.get('email','').strip().lower()
            if len(addr)>254 or not re.fullmatch(r'[a-z0-9_+%-]+(?:\.[a-z0-9_+%-]+)*@[a-z0-9-]+(?:\.[a-z0-9-]+)*\.[a-z]{2,63}',addr):
                return 400,dict(error='Enter a valid email address.')
            history[:] = [(t,a) for t,a in history if now-t<3600]
            recent = [t for t,a in history if a==addr]
            wait = 0
            if recent:
                wait = recent[-1]+30-now
            if len(recent)>=10:
                wait = max(wait,recent[0]+3600-now)
            if len(history)>=100:
                wait = max(wait,history[0][0]+3600-now)
            if wait>0:
                return 429,dict(error=f'Try again in {int(wait)+1}s.')
            token = secrets.token_urlsafe(24)
            code = f'{secrets.randbelow(1000000):06d}'
            history.append((now,addr))
            result = dict(id=token,expiresIn=300,resendIn=30,mode=mode)
            if mode=='smtp':
                try:
                    deliver(addr,code)
                except Exception:
                    return 502,dict(error='Email delivery failed. Check SMTP settings.')
            else:
                result['preview']=code
            for old,row in list(records.items()):
                if row['email']==addr:
                    del records[old]
            records[token]=dict(email=addr,mac=digest(token,code),until=time.monotonic()+300,left=5)
            return 200,result
        if path == '/v1/verify':
            token, code = data.get('id'), data.get('code','')
            row = records.get(token)
            if not row:
                return 410,dict(error='Code expired or already used. Request a new one.')
            if re.fullmatch('[0-9]{6}',code) and hmac.compare_digest(row['mac'],digest(token,code)):
                del records[token]
                return 200,dict(verified=True,email=row['email'],mode=mode)
            row['left']-=1
            if not row['left']:
                del records[token]
                return 410,dict(error='Attempt limit reached. Request a new code.')
            return 400,dict(error=f"Incorrect code. Attempts left • {row['left']}")
        return 404,dict(error='Unknown route')

class App(BaseHTTPRequestHandler):
    def reply(self,status,data):
        page = isinstance(data,bytes)
        body = data if page else json.dumps(data).encode()
        self.send_response(status)
        self.send_header('Content-Type',('text/html' if page else 'application/json')+'; charset=utf-8')
        self.send_header('Cache-Control','no-store')
        self.send_header('Content-Security-Policy',"default-src 'self'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'")
        self.send_header('Content-Length',str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def allowed(self):
        host=self.headers.get('Host')
        return host in [f'{h}:{self.server.server_port}' for h in ('localhost','127.0.0.1')]

    def do_GET(self):
        if not self.allowed() or self.path!='/':
            return self.reply(404,{})
        self.reply(200,Path(__file__).with_name('index.html').read_bytes().replace(b'__MODE__',mode.encode()))

    def do_POST(self):
        origin=self.headers.get('Origin')
        browser=origin=='http://'+self.headers.get('Host','') and self.headers.get('X-Pinpost')=='local'
        api=not origin and key and secrets.compare_digest(self.headers.get('Authorization','').encode(),('Bearer '+key).encode())
        if not self.allowed() or not (browser or api):
            return self.reply(403,dict(error='Access denied'))
        try:
            size=int(self.headers.get('Content-Length','0'))
            if not 0<size<=2048 or self.headers.get_content_type()!='application/json':
                raise ValueError()
            data=json.loads(self.rfile.read(size))
            if not isinstance(data,dict) or not all(isinstance(v,str) for v in data.values()):
                raise ValueError()
        except (ValueError, RecursionError):
            return self.reply(400,dict(error='Invalid request'))
        self.reply(*action(self.path,data))

    def log_message(self,*args):
        pass

if __name__=='__main__':
    server=ThreadingHTTPServer(('127.0.0.1',int(os.getenv('PORT','8080'))),App)
    print(f'Pinpost • {mode} • http://127.0.0.1:{server.server_port}',flush=True)
    server.serve_forever()
