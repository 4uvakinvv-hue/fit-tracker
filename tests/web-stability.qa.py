import os, json, time, base64, mimetypes, re, sys, pathlib
from collections import Counter
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright, expect
ROOT=pathlib.Path(os.environ.get('FORMA_QA_DIST',str(pathlib.Path(__file__).resolve().parents[1]/'dist')))
HOST='http://localhost:8765'
SUPA='osxxmmutwehabkvylkki.supabase.co'
ID='11111111-2222-4333-8444-555555555555'
OTHER='22222222-3333-4444-8555-666666666666'
KEY='sb-osxxmmutwehabkvylkki-auth-token'
SNAP='forma:offline:v1:'+ID+':snapshot'
profile={'id':ID,'name':'Fixture Original','body_weight_kg':80,'joined_at':'2026-12-01'}
user={'id':ID,'aud':'authenticated','role':'authenticated','email':'fixture@example.invalid','email_confirmed_at':'2026-12-01T10:00:00Z','created_at':'2026-12-01T10:00:00Z','app_metadata':{'provider':'email','providers':['email']},'user_metadata':{'name':'Fixture Original'},'identities':[]}
def b64(obj):return base64.urlsafe_b64encode(json.dumps(obj,separators=(',',':')).encode()).decode().rstrip('=')
now=int(time.time())
token=b64({'alg':'HS256','typ':'JWT'})+'.'+b64({'sub':ID,'aud':'authenticated','role':'authenticated','exp':now+3600*10,'iat':now-100})+'.fixture_signature'
session={'access_token':token,'refresh_token':'fixture_refresh_key_do_not_log','expires_in':3600*10,'expires_at':now+3600*10,'token_type':'bearer','user':user}
snapshot={'profile':profile,'sessions':[],'templates':{'chest':{'baseRows':[],'extraRows':[],'updatedAt':'2026-12-20T10:00:00Z'}},'schedule':{},'dailySteps':[{'date':'2026-12-22','steps':8401,'source':'health_connect'}],'expeditionDays':[],'members':[{'id':ID,'name':'Fixture Original','points':29,'rank':1}],'previousTop5':[],'userId':ID,'savedAt':'2026-12-22T23:00:00Z'}
step_rows=[{'date':'2026-12-22','steps':8401,'source':'health_connect','updated_at':'2026-12-23T06:00:00Z'}]
feed=[{'id':'33333333-4444-4555-8666-777777777777','actor_id':OTHER,'actor_name':'Synthetic participant','event_type':'activity_saved','activity_type':'gym','session_id':'44444444-5555-4666-8777-888888888888','title':'Тренировка','payload':{'activity_date':'2026-12-22'},'created_at':'2026-12-23T06:04:00Z'}]
reports=[{'id':OTHER,'name':'Fixture participant','last_sign_in_at':'2026-12-23T06:05:00Z','last_workout_received_at':'2026-12-23T06:04:00Z','last_steps_received_at':'2026-12-23T06:01:00Z','reports':[{'platform':'android','os':'android','version':'3.1','received_at':'2026-12-23T06:05:00Z','last_ok_at':'2026-12-23T06:04:00Z','last_sync_at':'2026-12-23T06:04:00Z','queue_count':None,'requests':78,'failed':2,'cancelled':1,'total_ms':8000,'max_ms':4000,'auth_errors':1,'save_errors':1,'network_errors':0,'retries':2,'span_seconds':600,'statuses':{'200':75,'409':1,'400':1}}],'steps':[{'date':'2026-12-22','source':'health_connect','updated_at':'2026-12-23T06:01:00Z'}]}]
class Mock:
 def __init__(self,admin=True):
    self.admin=admin; self.online=True; self.core_name='Fixture Online'; self.points=35; self.requests=[]; self.diagnostic_reports=[]; self.unknown=[];self.members_fail=False;self.admin_fail=False
 def handle(self,route,req):
    u=urlparse(req.url)
    if u.netloc=='localhost:8765':
      p=(ROOT / (u.path.lstrip('/') or 'index.html')).resolve()
      if p.is_file() and ROOT.resolve() in p.parents:
        route.fulfill(status=200,body=p.read_bytes(),headers={'Content-Type':mimetypes.guess_type(str(p))[0] or 'application/octet-stream','Cache-Control':'no-store'})
      else:route.fulfill(status=404,body='')
      return
    if u.hostname!=SUPA:
      self.unknown.append((req.method,u.netloc,u.path));route.abort();return
    path=u.path; method=req.method
    self.requests.append((method,path))
    if not self.online:route.abort('internetdisconnected');return
    cors={'Access-Control-Allow-Origin':HOST,'Access-Control-Allow-Headers':'*','Access-Control-Allow-Methods':'GET,POST,PATCH,DELETE,OPTIONS','Access-Control-Expose-Headers':'Content-Range,X-Supabase-Api-Version','Content-Type':'application/json','Content-Range':'0-0/0'}
    if method=='OPTIONS':route.fulfill(status=204,headers=cors);return
    status=200
    if path=='/rest/v1/rpc/forma_sync_core':
       data={'profile':{**profile,'name':self.core_name},'sessions':None if req.post_data_json.get('p_sessions_revision')=='synthetic-revision' else [],'sessions_revision':'synthetic-revision','plans':[],'daily_steps':step_rows,'expedition_days':[],'boss':{'user_id':ID} if self.admin else None}
    elif path=='/rest/v1/rpc/forma_sync_members':
       if self.members_fail:status=503;data={'code':'503','message':'Fixture members temporarily unavailable'}
       else: data={'leaderboard':[{'id':ID,'name':self.core_name,'points':self.points,'rank':1,'series_count':0}],'avatars':[],'member_latest':[]}
    elif path=='/rest/v1/profiles':data={**profile,'name':self.core_name}
    elif path=='/rest/v1/rpc/current_leaderboard':data=[{'id':ID,'name':self.core_name,'points':self.points,'rank':1,'series_count':0}]
    elif path=='/rest/v1/rpc/previous_season_top5':data=[]
    elif path=='/rest/v1/rpc/forma_member_latest_activity':data=[]
    elif path in ['/rest/v1/sessions','/rest/v1/plans','/rest/v1/expedition_days']:data=[]
    elif path=='/rest/v1/daily_steps':data=step_rows
    elif path=='/rest/v1/boss_users':data=[{'user_id':ID}] if self.admin else []
    elif path=='/rest/v1/rpc/forma_report_diagnostics_v1':
       self.diagnostic_reports.append(req.post_data_json);data=True
    elif path=='/rest/v1/rpc/feed_recent':data=feed
    elif path=='/rest/v1/rpc/feed_mark_seen':data=None
    elif path=='/rest/v1/rpc/feed_unread_count':data=1
    elif path=='/rest/v1/rpc/forma_admin_diagnostics_v1':
       if self.admin and not self.admin_fail:data=reports
       else:status=403;data={'code':'42501','message':'Forbidden'}
    elif path=='/functions/v1/trainer-access':data={'active':False}
    elif path=='/functions/v1/fatsecret':data={'connected':False}
    elif path=='/functions/v1/admin-users':data={'users':[]}
    elif path=='/functions/v1/forma-web-push':data={'subscribed':False}
    elif path=='/auth/v1/user':data=user
    elif path=='/auth/v1/token':data=session
    elif path=='/rest/v1/forma100_baselines':data=[]
    elif path in ['/rest/v1/admin_notifications','/rest/v1/gym_templates','/rest/v1/forma_profile_avatars','/rest/v1/notification_settings','/rest/v1/forma_challenge_attempts','/rest/v1/coach_workout_plans','/rest/v1/forma100_daily_reports','/rest/v1/coach_intakes','/rest/v1/desktop_plans','/rest/v1/forma_activity_plans','/rest/v1/forma_personal_details']:data=[]
    else:
      print('UNHANDLED fixture endpoint',method,path,flush=True)
      data=[] if method!='HEAD' else None
    route.fulfill(status=status,headers=cors,body=json.dumps(data))
 def counts(self):
   return dict(Counter(path for method,path in self.requests if method!='OPTIONS'))
 def count(self,p):return self.counts().get(p,0)
def text(page):return page.locator('body').inner_text(timeout=5000)
def new_page(browser,mock, cached=True, initial_offline=False):
    ctx=browser.new_context(viewport={'width':1366,'height':1000},timezone_id='Europe/Moscow',service_workers='block',locale='ru-RU')
    ctx.route('**/*',mock.handle)
    ctx.route_web_socket('**/*',lambda ws:None)
    ctx.add_init_script('''(() => constX)()'''.replace('constX','{ const session='+json.dumps(session)+'; const snapshot='+json.dumps(snapshot)+'; if (!localStorage.getItem("qa_seeded")) { localStorage.setItem("'+KEY+'",JSON.stringify(session)); '+('localStorage.setItem("'+SNAP+'",JSON.stringify(snapshot));' if cached else '')+' localStorage.setItem("qa_seeded","1"); } window.qaOnline='+('false' if initial_offline else 'true')+'; Object.defineProperty(navigator,"onLine",{get:()=>window.qaOnline,configurable:true}); }'))
    page=ctx.new_page()
    errors=[]
    page.on('pageerror',lambda e: errors.append(str(e)))
    page.on('console',lambda msg: print('CONSOLE', msg.type, msg.text[:200],flush=True) if msg.type in ['error','warning'] else None)
    return ctx,page,errors
def clicknav(page,name):
    page.locator('.fd-nav').filter(has_text=name).click(timeout=5000)
def run():
  with sync_playwright() as pw:
    browser=pw.chromium.launch(executable_path=os.environ.get('FORMA_QA_CHROMIUM','/tmp/chromium'),headless=True,args=['--no-sandbox','--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost','--disable-dev-shm-usage'])
    mock=Mock()
    ctx,page,errors=new_page(browser,mock)
    page.goto(HOST+'/',wait_until='domcontentloaded')
    page.wait_for_timeout(2200)
    print('BODY START',text(page)[:3000],flush=True)
    print('COUNTS FIRST',json.dumps(mock.counts()),flush=True)
    expect(page.locator('body')).to_contain_text('Fixture Online',timeout=8000)
    assert mock.count('/rest/v1/rpc/forma_sync_core')==1, mock.counts()
    assert mock.count('/rest/v1/rpc/forma_sync_members')==1,mock.counts()
    assert mock.diagnostic_reports, 'no diagnostic report'
    assert mock.count('/rest/v1/rpc/forma_admin_diagnostics_v1')==0, 'admin diagnostics autoloaded'
    print('DIAGNOSTIC REPORT RECEIVED',flush=True)
    diag=mock.diagnostic_reports[0]
    assert diag['p_user_id']==ID and diag['p_report']['queue_count']==0,diag
    encoded=json.dumps(diag)
    for forbidden in ('fixture_signature','fixture_refresh_key','fixture@example.invalid','Fixture Original','Fixture Online','Authorization','https://','sb_publishable'):
      assert forbidden not in encoded,forbidden
    for _ in range(3):page.evaluate('''() => {window.dispatchEvent(new Event('focus')); window.dispatchEvent(new Event('forma-resume')); document.dispatchEvent(new Event('visibilitychange'));}''')
    page.wait_for_timeout(1000)
    assert mock.count('/rest/v1/rpc/forma_sync_core')==1
    assert mock.count('/rest/v1/rpc/forma_sync_members')==1
    print('BURST COUNTS',json.dumps(mock.counts()),flush=True)
    clicknav(page,'Лента')
    expect(page.locator('.feed-event').filter(has_text='Synthetic participant')).to_contain_text('22 дек.',timeout=8000)
    print('FEED TEXT',page.locator('.feed-event').inner_text(),flush=True)
    clicknav(page,'Главная')
    mock.online=False
    page.evaluate("window.qaOnline=false;window.dispatchEvent(new Event('offline'));")
    expect(page.locator('body')).to_contain_text('Нет интернета',timeout=5000)
    expect(page.locator('body')).to_contain_text('Fixture Online')
    assert page.evaluate(f'JSON.parse(localStorage.getItem({SNAP!r})).profile.name')=='Fixture Online'
    before=mock.count('/rest/v1/rpc/forma_sync_core')
    page.evaluate("window.dispatchEvent(new Event('focus'));window.dispatchEvent(new Event('forma-resume'));")
    page.wait_for_timeout(600)
    assert mock.count('/rest/v1/rpc/forma_sync_core')==before
    mock.core_name='Fixture Reconnected'; mock.points=40;mock.online=True
    page.evaluate("window.qaOnline=true;window.dispatchEvent(new Event('online'));window.dispatchEvent(new Event('focus'));window.dispatchEvent(new Event('forma-resume'));")
    expect(page.locator('body')).to_contain_text('Fixture Reconnected',timeout=8000)
    page.wait_for_timeout(500)
    assert mock.count('/rest/v1/rpc/forma_sync_core')==before+1,mock.counts()
    assert mock.count('/rest/v1/rpc/forma_sync_members')==2,mock.counts()
    assert mock.count('/rest/v1/rpc/forma_report_diagnostics_v1')==1,mock.counts()
    print('RECONNECT COUNTS',json.dumps(mock.counts()),flush=True)
    # A failing optional members read must not log out or drop successful core.
    page.evaluate("window.qaOnline=false;window.dispatchEvent(new Event('offline'));")
    mock.members_fail=True;mock.core_name='Fixture Partial'
    page.evaluate("window.qaOnline=true;window.dispatchEvent(new Event('online'));")
    expect(page.locator('body')).to_contain_text('Fixture Partial',timeout=8000)
    expect(page.locator('body')).to_contain_text('Часть данных не обновилась',timeout=5000)
    expect(page.locator('body')).to_contain_text('40')
    print('PARTIAL PASS',flush=True)
    page.evaluate("window.qaOnline=false;window.dispatchEvent(new Event('offline'));")
    mock.members_fail=False;mock.core_name='Fixture Recovered'
    page.evaluate("window.qaOnline=true;window.dispatchEvent(new Event('online'));")
    expect(page.locator('body')).to_contain_text('Fixture Recovered',timeout=8000)
    expect(page.locator('body')).not_to_contain_text('Часть данных не обновилась',timeout=8000)
    clicknav(page,'Личный кабинет')
    expect(page.get_by_text('Диагностика работы',exact=True)).to_be_visible(timeout=5000)
    page.get_by_text('Диагностика работы',exact=True).click()
    expect(page.get_by_text('Fixture participant',exact=True)).to_be_visible(timeout=5000)
    page.locator('.admin-diagnostics').get_by_role('button',name='Подробнее').click()
    expect(page.get_by_text('нет диагностических данных',exact=True)).to_be_visible(timeout=5000)
    expect(page.get_by_text('200: 75, 400: 1, 409: 1',exact=True)).to_be_visible(timeout=5000)
    print('ADMIN TEXT',page.locator('.admin-diagnostics').inner_text(),flush=True)
    mock.admin_fail=True
    page.locator('.admin-diagnostics').get_by_role('button',name='Обновить').click()
    expect(page.locator('.admin-diagnostics')).to_contain_text('доступ не подтверждён сервером',timeout=5000)
    expect(page.get_by_text('Fixture participant',exact=True)).not_to_be_visible()
    print('ERRORS',errors,'BLOCKED EXTERNAL',mock.unknown,flush=True)
    assert not errors,errors
    ctx.close()
    # Independently test non-admin and cached offline restart (static shell supplied by fixture).
    ordinary=Mock(admin=False)
    ctx,page,errors=new_page(browser,ordinary,initial_offline=True)
    ordinary.online=False
    page.goto(HOST+'/',wait_until='domcontentloaded')
    expect(page.locator('body')).to_contain_text('Fixture Original',timeout=5000)
    expect(page.locator('body')).to_contain_text('Нет интернета',timeout=5000)
    print('OFFLINE START COUNTS',json.dumps(ordinary.counts()),flush=True)
    assert sum(ordinary.counts().values())==0,ordinary.counts()
    ordinary.online=True
    page.evaluate("window.qaOnline=true;window.dispatchEvent(new Event('online'));")
    expect(page.locator('body')).to_contain_text('Fixture Online',timeout=8000)
    clicknav(page,'Личный кабинет')
    expect(page.get_by_text('Диагностика работы',exact=True)).not_to_be_visible()
    assert ordinary.count('/rest/v1/rpc/forma_admin_diagnostics_v1')==0
    print('NON-ADMIN PASS',ordinary.counts(),errors,flush=True)
    assert not errors,errors
    ctx.close();browser.close()
if __name__=='__main__':run()
