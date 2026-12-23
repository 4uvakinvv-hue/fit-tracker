import os, importlib.util, pathlib,json,time,threading, functools, copy
from http.server import ThreadingHTTPServer,SimpleHTTPRequestHandler
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright,expect
spec=importlib.util.spec_from_file_location('fixture',str(pathlib.Path(__file__).resolve().with_name('web-stability.qa.py')))
qa=importlib.util.module_from_spec(spec);spec.loader.exec_module(qa)
qa.HOST='http://localhost:8766'
qa.snapshot['templates']['chest']['baseRows']=[{'exercise':'Жим штанги лёжа','sets':'2','reps':'7','weight':'30','comment':''}]
server_hits=[]
class Server(SimpleHTTPRequestHandler):
 def do_GET(self):server_hits.append(self.path);super().do_GET()
 def log_message(self,*args):pass
class PwaMock(qa.Mock):
 def __init__(self):
  super().__init__(admin=False);self.workout_calls=[];self.remote={};self.plans={};self.revisions=[];self.bad_ack=True
 def handle(self,route,req):
  u=urlparse(req.url)
  if u.hostname=='localhost' and u.port==8766:
   route.continue_();return
  # The worker does not intercept external API requests; all are intercepted here.
  if u.hostname==qa.SUPA and req.method=='POST' and u.path in ('/rest/v1/rpc/forma_save_workout','/rest/v1/rpc/forma_sync_core'):
   if not self.online:return super().handle(route,req)
   self.requests.append((req.method,u.path))
   args=req.post_data_json
   response={'Access-Control-Allow-Origin':qa.HOST,'Access-Control-Allow-Headers':'*','Access-Control-Allow-Methods':'GET,POST,PATCH,DELETE,OPTIONS','Content-Type':'application/json'}
   if u.path.endswith('forma_sync_core'):
    revision='synthetic-rev-'+str(len(self.remote));self.revisions.append(args.get('p_sessions_revision'))
    data={'profile':{**qa.profile,'name':self.core_name},'sessions':None if args.get('p_sessions_revision')==revision else list(self.remote.values()),'sessions_revision':revision,'plans':list(self.plans.values()),'daily_steps':qa.step_rows,'expedition_days':[],'boss':None}
   else:
    row={**args['p_row'],'created_at':'2026-12-23T09:00:00Z','number':1};self.workout_calls.append(args)
    if self.bad_ack:data={'row':row} # invalid partial acknowledgement. No remote commit.
    else:
     self.remote.setdefault(row['id'],row)
     self.plans[row['date']]={'user_id':qa.ID,'date':row['date'],'type':row['type'],'status':'completed','custom_title':row['title'],'updated_at':args['p_queued_at']}
     data={'row':self.remote[row['id']],'plan':self.plans[row['date']]}
   route.fulfill(status=200,headers=response,body=json.dumps(data));return
  return super().handle(route,req)
def queues(page):
 return page.evaluate("""() => Object.entries(localStorage).filter(([key])=>key.startsWith('forma:offline:v1:')&&key.includes(':outbox:')).map(([key,value])=>JSON.parse(value))""")
def run():
  server=ThreadingHTTPServer(('127.0.0.1',8766),functools.partial(Server,directory=str(qa.ROOT)))
  thread=threading.Thread(target=server.serve_forever,daemon=True);thread.start()
  try:
   with sync_playwright() as pw:
    browser=pw.chromium.launch(executable_path=os.environ.get('FORMA_QA_CHROMIUM','/tmp/chromium'),headless=True,args=['--no-sandbox','--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost','--disable-dev-shm-usage'])
    mock=PwaMock();ctx=browser.new_context(viewport={'width':1366,'height':1000},timezone_id='Europe/Moscow',locale='ru-RU',service_workers='allow')
    ctx.route('**/*',mock.handle);ctx.route_web_socket('**/*',lambda ws:None)
    ctx.add_init_script('''(() => { if (!localStorage.getItem("qa_seeded")) { localStorage.setItem("'''+qa.KEY+'''",JSON.stringify('''+json.dumps(qa.session)+''')); localStorage.setItem("'''+qa.SNAP+'''",JSON.stringify('''+json.dumps(qa.snapshot)+''')); localStorage.setItem("qa_seeded","1"); } })()''')
    page=ctx.new_page();errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
    page.goto(qa.HOST+'/',wait_until='domcontentloaded',timeout=15000)
    expect(page.locator('body')).to_contain_text('Fixture Online',timeout=12000)
    page.wait_for_function('navigator.serviceWorker.controller !== null',timeout=30000)
    cache=page.evaluate("async () => {const names=await caches.keys();return Promise.all(names.map(async n=>[n,(await (await caches.open(n)).keys()).length]));}")
    assert any(n.startswith('forma-web-v31-') and c>=25 for n,c in cache),cache
    print('SW CACHE',cache,'server hits',len(server_hits),flush=True)
    page.wait_for_timeout(500)
    mock.online=False;ctx.set_offline(True)
    print('Chromium navigator after network emulation',page.evaluate('navigator.onLine'),flush=True)
    # Headless_shell leaves navigator.onLine true on some builds. The actual
    # network remains emulated offline; additionally supply deterministic OS signal.
    ctx.add_init_script("window.qaPhysicalOnline=false;Object.defineProperty(navigator,'onLine',{get:()=>window.qaPhysicalOnline,configurable:true})")
    page.evaluate("window.qaPhysicalOnline=false;Object.defineProperty(navigator,'onLine',{get:()=>window.qaPhysicalOnline,configurable:true});window.dispatchEvent(new Event('offline'))")
    expect(page.locator('body')).to_contain_text('Нет интернета',timeout=5000)
    hits=len(server_hits);api=len(mock.requests)
    response=page.reload(wait_until='domcontentloaded',timeout=15000)
    assert response.from_service_worker,response
    expect(page.locator('body')).to_contain_text('Fixture Online',timeout=10000)
    expect(page.locator('body')).to_contain_text('Нет интернета',timeout=5000)
    assert not page.evaluate('navigator.onLine')
    assert len(server_hits)==hits,(hits,len(server_hits))
    assert len(mock.requests)==api,(api,len(mock.requests))
    print('OFFLINE PWA RELOAD PASS: SW response, cached profile, zero local server and API calls',flush=True)
    # Navigate via actual home fast action; edit template exercise fields then save.
    page.get_by_role('button',name='Тренажёрка',exact=True).click(timeout=5000)
    expect(page.locator('.gym-screen')).to_be_visible(timeout=5000)
    page.get_by_label('Жим штанги лёжа: подходы',exact=True).fill('3')
    page.get_by_label('Жим штанги лёжа: повторения',exact=True).fill('8')
    page.get_by_label('Жим штанги лёжа: вес',exact=True).fill('32,5')
    page.get_by_role('button',name='Сохранить тренировку',exact=True).click()
    expect(page.locator('body')).to_contain_text('Ожидает синхронизации',timeout=6000)
    pending=queues(page);sessions=[i for i in pending if i['kind']=='session']
    assert len(sessions)==1,pending
    workout=sessions[0]['row'];assert workout['base_rows'][0]['weight']=='32.5',workout
    assert workout['base_rows'][0]['sets']=='3' and workout['base_rows'][0]['reps']=='8'
    assert len(mock.workout_calls)==0
    print('OFFLINE WORKOUT QUEUED',len(pending),'session id',workout['id'],'numeric data correct',flush=True)
    # New tab while Chromium offline: verify saved queue survived and shell served from SW.
    page.close();page=ctx.new_page();page.on('pageerror',lambda e:errors.append(str(e)))
    response=page.goto(qa.HOST+'/',wait_until='domcontentloaded',timeout=15000)
    assert response.from_service_worker
    expect(page.locator('body')).to_contain_text('Ожидает синхронизации',timeout=10000)
    assert any(i['kind']=='session' and i['row']['id']==workout['id'] for i in queues(page))
    print('OFFLINE NEW TAB PERSISTENCE PASS',flush=True)
    mock.online=True;ctx.set_offline(False)
    page.evaluate("window.qaPhysicalOnline=true;window.dispatchEvent(new Event('online'))")
    page.wait_for_function("() => navigator.onLine",timeout=5000)
    # Wait first deliberately incomplete acknowledgement and confirmation that item remains queued.
    limit=time.monotonic()+12
    while len(mock.workout_calls)<1 and time.monotonic()<limit:page.wait_for_timeout(100)
    assert len(mock.workout_calls)>=1,mock.counts()
    page.wait_for_timeout(300)
    assert any(i['kind']=='session' and i['row']['id']==workout['id'] for i in queues(page)),queues(page)
    expect(page.locator('body')).to_contain_text('Ожидает синхронизации')
    mock.bad_ack=False
    page.get_by_role('button',name=re.compile('Ожидает синхронизации|обновить')).first.click(timeout=5000)
    page.wait_for_function("""() => Object.keys(localStorage).filter(key=>key.includes(':outbox:')).length===0""",timeout=12000)
    assert len(mock.workout_calls)==2,mock.workout_calls
    assert mock.workout_calls[0]['p_row']['id']==mock.workout_calls[1]['p_row']['id']==workout['id']
    assert len(mock.remote)==1
    cached=page.evaluate(f'JSON.parse(localStorage.getItem({qa.SNAP!r}))')
    assert sum(s['id']==workout['id'] for s in cached['sessions'])==1,cached
    assert cached['schedule'][workout['date']]['status']=='completed'
    print('WORKOUT RECONNECT PASS: partial ack kept queue; full ack cleared queue, same stable ID, one local and mock-remote row, completed calendar',flush=True)
    print('REVISION REQUESTS',mock.revisions,'API COUNTS',mock.counts(),'PAGE ERRORS',errors,'BLOCKED EXTERNAL',mock.unknown,flush=True)
    assert not errors,errors
    ctx.close();browser.close()
  finally:server.shutdown();server.server_close()
if __name__=='__main__':
 import re
 run()
