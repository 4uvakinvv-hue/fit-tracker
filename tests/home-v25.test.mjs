import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
test('home bell has independent header area, nav labels, monthly activity and total participant count',()=>{
 const app=read('src/App.jsx'),css=read('src/styles.css');
 assert.match(app,/home-notifications-wide/);assert.match(app,/aria-label="Личные уведомления"/);
 assert.match(app,/home-month-workouts/);assert.match(app,/Тренировки за месяц/);
 assert.match(app,/className="nav-label"/);assert.match(css,/\.bottom-nav\.six \.nav-label/);
 assert.match(app,/Участники<\/h1><\/div><strong>\{membersKnown\?members\.length:/);
 assert.match(app,/visibleMembers\.map/);
});
test('splash uses approved icon and real progress, not the old baked-in branding',()=>{
 const app=read('src/App.jsx'),sw=read('public/sw.js');
 assert.match(app,/icons\/splash-art\.jpg/);assert.match(app,/splash-current-brand/);
 assert.doesNotMatch(app,/src=\{[^}]*\}splash-v1\.8\.jpg/);
 assert.match(sw,/icons\/splash-art\.jpg/);
});
