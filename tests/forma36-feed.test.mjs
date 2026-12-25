import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {shouldDismissSwipe,readDismissedNotice,saveDismissedNotice} from '../src/notice-dismiss.js';
const app=readFileSync(new URL('../src/App.jsx',import.meta.url),'utf8');
const policy=readFileSync(new URL('../public/privacypolicy.html',import.meta.url),'utf8');
const follower=readFileSync(new URL('../supabase/forma-follow-history-default-all.sql',import.meta.url),'utf8');
test('rightward horizontal gesture only, dismissal isolated by account and new version',()=>{
 assert.equal(shouldDismissSwipe({x:0,y:0},{x:70,y:12}),true);
 assert.equal(shouldDismissSwipe({x:0,y:0},{x:-90,y:0}),false);
 assert.equal(shouldDismissSwipe({x:0,y:0},{x:80,y:100}),false);
 assert.equal(shouldDismissSwipe({x:0,y:0},{x:30,y:0}),false);
 const m=new Map(),storage={getItem:k=>m.get(k),setItem:(k,v)=>m.set(k,v)};
 assert.equal(saveDismissedNotice(storage,'a','update-3601'),true);
 assert.equal(readDismissedNotice(storage,'a','update-3601'),true);
 assert.equal(readDismissedNotice(storage,'b','update-3601'),false);
 assert.equal(readDismissedNotice(storage,'a','update-3701'),false);
 assert.match(app,/showNotice&&<DismissibleNotice/);
 assert.doesNotMatch(app,/<DirectUpdatePanel screen="feed"/);
});
test('default following, old feed history and bulk unfollow are separate from sports scores',()=>{
 assert.match(follower,/h\.changed_at<=p_at/);
 assert.match(follower,/private\.forma_viewer_follows\(actor_id,created_at\)/);
 assert.match(follower,/insert into private\.forma_follow_history\(follower_id,followed_id,enabled\) values\(auth\.uid\(\),null,false\)/);
 assert.match(app,/setTimeout\(\(\)=>\{if\(press\.current\)setMenu\(true\);\},500\)/);
 assert.match(app,/<FollowingSettings userId=\{userId\}\/>/);
 assert.match(app,/forma_feed_unread_followed/);
});
test('policy local in login/profile/about; store build disables direct updater',()=>{
 assert.match(policy,/Политика конфиденциальности FORMA/);
 assert.match(policy,/4uvakinv@mail\.ru/);
 assert.match(policy,/Сроки и прекращение хранения/);
 assert.ok((app.match(/<PrivacyPolicyLink\/>/g)||[]).length>=3);
 assert.match(app,/!STORE_BUILD&&Capacitor\.getPlatform\(\)==='android'/);
 assert.match(app,/STORE_BUILD\?<section/);
});
