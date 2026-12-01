import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,existsSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {visibleRatedMembers,countUnread,newAdminNotifications,notificationId} from '../src/admin-notifications.js';
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');

test('only zero scores are hidden, including self, without changing leaderboard',()=>{
  const data=[{id:'a',points:12},{id:'b',points:0},{id:'c',points:'0'},{id:'d',points:-1},{id:'e',points:null}];
  assert.deepEqual(visibleRatedMembers(data).map(x=>x.id),['a','d']);
  assert.equal(data.length,5);
});
test('unread notifications include all types, do not notify existing backlog or duplicate events',()=>{
  const rows=[{id:'a',type:'forma100_request'},{id:'b',type:'trainer_request'},{id:'c',type:'new_user',read_at:'2026-12-01'}];
  assert.equal(countUnread(rows),2);
  assert.deepEqual(newAdminNotifications(rows,new Set(),false),[]);
  assert.deepEqual(newAdminNotifications(rows,new Set(['b']),true).map(x=>x.id),['a']);
  assert.equal(notificationId('a'),notificationId('a'));
});
test('approved icon derivative, manifest and HTML use one generated icon family',()=>{
  const source=readFileSync(new URL('../branding/forma-icon-source.webp',import.meta.url));
  assert.equal(createHash('sha256').update(source).digest('hex'),'9683445f3222a3b245f0cf516d576e420e4b43e7cb456f37294a983c9bb104fb');
  const manifest=JSON.parse(read('public/manifest.webmanifest'));
  assert.ok(manifest.icons.some(i=>i.sizes==='512x512'&&i.purpose==='maskable'));
  for(const i of manifest.icons){assert.ok(existsSync(new URL('../public/'+i.src,import.meta.url)),i.src);}
  assert.match(read('index.html'),/apple-touch-icon.*forma-180\.png/);
  assert.doesNotMatch(read('src/App.jsx'),/icon\.svg/);
  assert.equal(existsSync(new URL('../public/icon.svg',import.meta.url)),false);
  assert.match(read('.github/workflows/android.yml'),/prepare-icons\.py --android/);
  assert.match(read('.github/workflows/android-native-check.yml'),/prepare-icons\.py --android/);
});
test('personal bell and FORMA 100% event use the restricted notification table',()=>{
  const app=read('src/App.jsx'),sql=read('supabase/forma-admin-notifications-v24.sql');
  assert.match(app,/adminUnreadCount/);assert.match(app,/count:'exact',head:true/);
  assert.match(app,/forma-admin-notifications-/);assert.match(sql,/after insert on public\.forma100_baselines/i);
  assert.match(sql,/on conflict do nothing/i);assert.match(sql,/revoke all on function private\./i);
  assert.doesNotMatch(sql,/new\.weight_kg/i);
});
