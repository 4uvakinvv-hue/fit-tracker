import base64,json,ssl,sys,time
from http.server import BaseHTTPRequestHandler,ThreadingHTTPServer
from threading import Lock
from urllib.parse import urlparse
counters={'refresh':0,'workout':0,'steps':0,'patch':0}
lock=Lock()
owner='fixture-native-user'
def jwt(label):
    enc=base64.urlsafe_b64encode(json.dumps({'sub':owner,'role':'authenticated','label':label},separators=(',',':')).encode()).decode().rstrip('=')
    return 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.'+enc+'.fake-signature'
class Handler(BaseHTTPRequestHandler):
    def log_message(self, fmt, *args): pass
    def reply(self,status,data=None):
        body=b'' if status==204 else json.dumps(data).encode()
        self.send_response(status);self.send_header('Content-Type','application/json');self.send_header('Content-Length',str(len(body)));self.end_headers()
        if body: self.wfile.write(body)
    def handle_api(self):
        path=urlparse(self.path).path
        if self.headers.get('apikey')!='sb_publishable_fixture': return self.reply(403,{'message':'fixture key required'})
        size=int(self.headers.get('Content-Length','0'))
        try: body=json.loads(self.rfile.read(size)) if size else None
        except ValueError: return self.reply(400,{'message':'invalid JSON'})
        if path=='/auth/v1/token' and self.command=='POST':
            if not isinstance(body,dict) or body.get('refresh_token')!='fixture-refresh-old': return self.reply(400,{'message':'invalid fixture refresh'})
            with lock: counters['refresh']+=1
            return self.reply(200,{'access_token':jwt('new'),'refresh_token':'fixture-refresh-new','expires_in':3600,'expires_at':int(time.time())+3600,'token_type':'bearer','user':{'id':owner,'aud':'authenticated','user_metadata':{}}})
        if self.headers.get('authorization')!='Bearer '+jwt('new'): return self.reply(401,{'message':'fixture session required'})
        if path=='/rest/v1/rpc/forma_sync_core' and self.command=='POST': return self.reply(200,{'profile':{'id':owner},'sessions':[],'daily_steps':[]})
        if path=='/rest/v1/rpc/feed_recent' and self.command=='POST': return self.reply(200,[{'id':'fresh'}])
        if path=='/rest/v1/sessions' and self.command=='POST':
            if not isinstance(body,dict) or body.get('id')!='w': return self.reply(400,{'message':'workout body'})
            with lock: counters['workout']+=1
            return self.reply(201,[])
        if path=='/rest/v1/daily_steps' and self.command=='POST':
            if not isinstance(body,dict) or body.get('steps')!=5000: return self.reply(400,{'message':'steps body'})
            with lock: counters['steps']+=1
            return self.reply(201,[])
        if path=='/rest/v1/profiles' and self.command=='PATCH':
            if not isinstance(body,dict) or body.get('name')!='fixture': return self.reply(400,{'message':'profile body'})
            with lock: counters['patch']+=1
            return self.reply(204)
        if path=='/rest/v1/rpc/fixture_counts' and self.command=='POST':
            with lock: return self.reply(200,dict(counters))
        return self.reply(404,{'message':'fixture route not found'})
    do_POST=handle_api
    do_PATCH=handle_api
    do_GET=handle_api
srv=ThreadingHTTPServer(('127.0.0.1',8443),Handler)
ctx=ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER);ctx.load_cert_chain(sys.argv[1],sys.argv[2]);srv.socket=ctx.wrap_socket(srv.socket,server_side=True)
print('fixture HTTPS ready',flush=True);srv.serve_forever()
