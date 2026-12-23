import os, importlib.util, pathlib,json,time
from playwright.sync_api import sync_playwright,expect
spec=importlib.util.spec_from_file_location('fixture',str(pathlib.Path(__file__).resolve().with_name('web-stability.qa.py')))
qa=importlib.util.module_from_spec(spec);spec.loader.exec_module(qa)
with sync_playwright() as pw:
 browser=pw.chromium.launch(executable_path=os.environ.get('FORMA_QA_CHROMIUM','/tmp/chromium'),headless=True,args=['--no-sandbox','--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost','--disable-dev-shm-usage'])
 for name,root in [('before',os.environ['FORMA_QA_BASELINE_DIST']),('after',str(qa.ROOT))]:
  qa.ROOT=pathlib.Path(root)
  for admin in [False,True]:
    mock=qa.Mock(admin=admin)
    ctx,page,errors=qa.new_page(browser,mock)
    start=time.monotonic()
    page.goto(qa.HOST+'/',wait_until='domcontentloaded',timeout=12000)
    expect(page.locator('body')).to_contain_text('Fixture Online',timeout=10000)
    profile_ms=round((time.monotonic()-start)*1000)
    page.wait_for_timeout(2000)
    first=mock.counts()
    page.evaluate("window.dispatchEvent(new Event('focus'));window.dispatchEvent(new Event('forma-resume'));document.dispatchEvent(new Event('visibilitychange'));")
    page.wait_for_timeout(1400)
    burst=mock.counts()
    print('COMPARE',name,('admin' if admin else 'ordinary'),json.dumps({'initial_http':sum(first.values()),'focus_burst_extra_http':sum(burst.values())-sum(first.values()),'first':first,'burst_delta':{k:v-first.get(k,0) for k,v in burst.items() if v>first.get(k,0)},'profile_visible_ms_mock_only':profile_ms,'page_errors':errors,'external_blocked':mock.unknown}),flush=True)
    ctx.close()
 browser.close()
