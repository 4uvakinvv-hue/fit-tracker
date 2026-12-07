import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {execFileSync} from 'node:child_process';
const css=['styles.css','gym-screen.css']
 .map(file=>readFileSync(new URL('../src/'+file,import.meta.url),'utf8')).join('\n');
const webCss=css+'\n'+['challenges.css','web-viewport.css']
 .map(file=>readFileSync(new URL('../src/'+file,import.meta.url),'utf8')).join('\n');
test('real Chromium: six navigation cells and header actions fit mobile viewports',t=>{
 let browser;
 for(const name of ['google-chrome','chromium','chromium-browser']){
  try{execFileSync(name,['--version'],{stdio:'ignore'});browser=name;break;}catch{}
 }
 if(!browser){if(process.env.CI)assert.fail('Chromium is required in CI');t.skip('Chromium unavailable');return;}
 const dir=mkdtempSync(join(tmpdir(),'forma-layout-'));
 try{
  const labels=['Главная','Лента','Челленджи','Статистика','Участники','О приложении'];
  const nav=labels.map((label,i)=>'<button'+(i===0?' class="active"':'')+'><span class="nav-icon">◇</span><span class="nav-label">'+label+'</span></button>').join('');
  const fixture='<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><style>'+css+'</style><div class="app-shell-dark season-winter"><main class="main-screen home-no-scroll"><header class="topbar home-topbar"><div class="home-notification-actions home-notifications-wide"><div class="gym-wordmark home-wordmark"><i aria-hidden="true"></i>FORMA</div><button class="feed-bell">▤</button><button class="admin-bell"><svg viewBox="0 0 24 24"></svg><b>12</b></button></div><div class="home-brand-block"><button class="home-profile-link"><span class="home-profile-avatar">П</span><span class="home-profile-copy"><small>Мой профиль</small><strong>Участник</strong></span></button><div class="season-title-row"><span>Сезон</span><strong>ЗИМА</strong></div></div><div class="score-wrap"><button class="score-card season-score-card">Баллы: 0</button></div></header></main><nav class="bottom-nav six forma-main-nav">'+nav+'</nav></div>';
  const driver='<!doctype html><meta charset="utf-8"><body data-result="pending"><script>const fixture='+JSON.stringify(fixture).replace(/</g,'\\u003c')+';const errors=[];const widths=[320,360,412,620];let done=0;for(const width of widths){const f=document.createElement("iframe");f.style.cssText="display:block;width:"+width+"px;height:760px;border:0";f.onload=()=>{try{const d=f.contentDocument,w=f.contentWindow,box=e=>e.getBoundingClientRect();const buttons=[...d.querySelectorAll(".bottom-nav button")];if(buttons.length!==6)throw Error("missing tabs");const nav=box(d.querySelector(".bottom-nav"));for(let i=0;i<buttons.length;i++){const b=box(buttons[i]),label=box(buttons[i].querySelector(".nav-label")),icon=box(buttons[i].querySelector(".nav-icon"));if(label.left<b.left-1||label.right>b.right+1||icon.left<b.left-1||icon.right>b.right+1||label.bottom>nav.bottom+1)throw Error("tab overflow "+i);if(i&&b.left<box(buttons[i-1]).right-1)throw Error("overlapping tabs");if(parseFloat(w.getComputedStyle(buttons[i]).fontSize)<9)throw Error("small tab label");}const bell=box(d.querySelector(".admin-bell")),brand=box(d.querySelector(".home-wordmark")),feed=box(d.querySelector(".feed-bell"));if(bell.width<32||bell.right>width+1||brand.right>feed.left+1||feed.right>bell.left+1)throw Error("header overlap");}catch(e){errors.push(width+": "+e.message);}if(++done===widths.length)document.body.dataset.result=errors.join("; ")||"pass";};f.srcdoc=fixture;document.body.appendChild(f);}</script></body>';
  const file=join(dir,'layout.html');writeFileSync(file,driver);
  const out=execFileSync(browser,['--headless','--disable-gpu','--no-sandbox','--disable-dev-shm-usage','--allow-file-access-from-files','--virtual-time-budget=3000','--dump-dom','file://'+file],{encoding:'utf8',timeout:30000,maxBuffer:8*1024*1024,stdio:['ignore','pipe','ignore']});
  assert.match(out,/data-result="pass"/,out.match(/data-result="[^"]*"/)?.[0]||'layout result missing');
 }finally{rmSync(dir,{recursive:true,force:true});}
});

test('real Chromium: challenge history scrolls with the page and guide numbers stay inside their cards',t=>{
 let browser;
 for(const name of ['google-chrome','chromium','chromium-browser']){
  try{execFileSync(name,['--version'],{stdio:'ignore'});browser=name;break;}catch{}
 }
 if(!browser){if(process.env.CI)assert.fail('Chromium is required in CI');t.skip('Chromium unavailable');return;}
 const dir=mkdtempSync(join(tmpdir(),'forma-challenge-layout-'));
 try{
  const days=Array.from({length:28},(_,index)=>'<li>День '+(index+1)+'</li>').join('');
  const fixture=`<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><style>${webCss}</style>
   <div class="app-shell-dark season-winter web-shell screen-challenges">
    <main class="sub-screen challenges-screen">
     <h1>Челленджи</h1>
     <section class="glass-card challenge-card"><details open><summary>История по дням</summary><ul class="challenge-days">${days}</ul></details></section>
    </main>
    <nav class="bottom-nav six forma-main-nav"><button>Челленджи</button></nav>
   </div>
   <script>
    const page=document.querySelector('main');
    const nav=document.querySelector('nav');
    const last=document.querySelector('.challenge-days li:last-child');
    if(getComputedStyle(last.parentElement).overflowY!=='visible') throw Error('nested history scrollbar');
    page.scrollTop=page.scrollHeight;
    if(page.scrollTop===0||last.getBoundingClientRect().bottom>nav.getBoundingClientRect().top+1) throw Error('last day unreachable');
    page.innerHTML='<ol class="forma-guide-list"><li class="glass-card"><b class="forma-guide-number">1</b><div><strong>Тренировки</strong><p>Описание шага в инструкции.</p></div></li></ol>';
    const card=page.querySelector('li'), number=page.querySelector('b');
    const a=card.getBoundingClientRect(), b=number.getBoundingClientRect();
    if(getComputedStyle(card).listStyleType!=='none'||b.x<a.x||b.right>a.right||b.y<a.y||b.bottom>a.bottom) throw Error('number outside card');
    document.body.dataset.result='pass';
   </script>`;
  const file=join(dir,'layout.html');
  writeFileSync(file,fixture);
  const out=execFileSync(browser,['--headless','--disable-gpu','--no-sandbox','--disable-dev-shm-usage','--window-size=320,420','--dump-dom','file://'+file],{encoding:'utf8',timeout:30000,maxBuffer:8*1024*1024,stdio:['ignore','pipe','ignore']});
  assert.match(out,/data-result="pass"/);
 }finally{rmSync(dir,{recursive:true,force:true});}
});
