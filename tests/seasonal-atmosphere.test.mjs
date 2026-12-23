import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {runInNewContext} from 'node:vm';
import postcss from 'postcss';

const read=path=>readFile(new URL('../'+path,import.meta.url),'utf8');
const [app,decor,css]=await Promise.all([
  read('src/App.jsx'),read('src/SeasonalAtmosphere.jsx'),read('src/seasonal-atmosphere.css'),
]);
const style=postcss.parse(css);

test('the first signed-in render selects one decor by local calendar, including winter boundary',()=>{
  const definition=app.match(/function seasonKey\([^\n]+\n(?:[^\n]+\n)+?\}/)?.[0];
  assert.ok(definition);
  const localSeason=runInNewContext(definition+'; seasonKey');
  for(const [month,day,expected] of [
    [1,28,'winter'],[2,1,'spring'],[4,31,'spring'],[5,1,'summer'],
    [7,31,'summer'],[8,1,'autumn'],[10,30,'autumn'],[11,1,'winter'],
  ])assert.equal(localSeason(new Date(2027,month,day,0,0)),expected);
  assert.match(app,/<SeasonalAtmosphere season=\{season\}\/>/);
  assert.match(decor,/return null; \/\/ Existing winter snowfall/);
  for(const [season,name] of [['spring','SpringSunlight'],['summer','SummerMeadow'],['autumn','AutumnWind']])
    assert.match(decor,new RegExp(`season==='${season}'\\)return <${name}/>`));
});

test('effects are locally scoped and do not intercept taps or appear in accessibility tree',()=>{
  const baseLayers=[];
  style.walkRules(rule=>{
    if(rule.parent.type==='atrule'&&/keyframes/.test(rule.parent.name))return;
    rule.selectors.forEach(selector=>assert.match(selector,/\.season-(spring|summer|autumn)\b/,selector));
    if(/^(?:\.season-spring \.early-(?:atmosphere|sunlight)|\.season-summer \.summer-meadow|\.app-shell-dark\.season-autumn > \.autumn-floor)(?:,|$)/.test(rule.selector)
      &&rule.nodes.some(d=>d.prop==='position'&&d.value==='fixed')){
      assert.ok(rule.nodes.some(d=>d.prop==='pointer-events'&&d.value==='none'),rule.selector);
      baseLayers.push(rule.selector);
    }
  });
  assert.equal(baseLayers.length,4);
  for(const name of ['early-atmosphere','early-sunlight','summer-meadow','autumn-floor','autumn-gust'])
    assert.match(decor,new RegExp(`className="${name}" aria-hidden="true"`));
});

test('reduced motion stops solar movement, gusts and canvas frames while keeping a static meadow',()=>{
  assert.match(css,/@media \(prefers-reduced-motion:reduce\) \{\s*\.season-spring \.early-light[^}]+animation: none/);
  assert.match(css,/@media \(prefers-reduced-motion:reduce\) \{\s*\.app-shell-dark\.season-autumn[^}]+display: none/);
  assert.match(decor,/if\(motion\.matches\|\|document\.hidden\)draw\(0\)/);
  assert.match(decor,/cancelAnimationFrame\(frame\)/);
  assert.match(css,/\.season-summer \.season-leaf-icon:before\s*\{[^}]+content: "☀"/);
});

test('seasonal styling stays active after desktop workspace setup without replacing shell or navigation',async()=>{
  const entry=await read('src/main.jsx');
  assert.match(entry,/import '\.\/desktop-workspace\.css';\s*import '\.\/seasonal-atmosphere\.css';/);
  assert.match(app,/const season=seasonKey\(\);\s*return <div className=\{`app-shell-dark season-\$\{season\} screen-\$\{screen\}[^\n]+forma-desktop[^\n]+\n\s*<SeasonalAtmosphere season=\{season\}\/>\s*\n\s*\{desktop&&<DesktopNav/);
  assert.equal((app.match(/<SeasonalAtmosphere season=\{season\}\/>/g)||[]).length,1);
});
