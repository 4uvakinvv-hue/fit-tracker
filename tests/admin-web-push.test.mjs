import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {validSubscription,pushPayload,pushOutcome} from '../supabase/functions/forma-web-push/shared.js';
const valid={endpoint:'https://fcm.googleapis.com/fcm/send/abc:def-1',keys:{p256dh:'A'.repeat(87),auth:'B'.repeat(22)}};
test('only Chrome FCM endpoints and expected browser keys accepted',()=>{
 assert.ok(validSubscription(valid));
 for(const endpoint of ['http://fcm.googleapis.com/fcm/send/abc','https://fcm.googleapis.com.evil.test/fcm/send/abc','https://127.0.0.1/fcm/send/abc','https://fcm.googleapis.com/fcm/send/abc?redirect=1','https://fcm.googleapis.com@evil.test/fcm/send/abc','https://fcm.googleapis.com/other/abc'])assert.equal(validSubscription({...valid,endpoint}),false);
 assert.equal(validSubscription({...valid,keys:{p256dh:'bad',auth:'bad'}}),false);
});
test('notifications have no member names or email and provider errors are classified',()=>{
 assert.deepEqual(pushPayload('id1'),{kind:'forma-admin',id:'id1',test:false});
 assert.deepEqual(pushPayload('test'),{kind:'forma-admin',id:'test',test:true});
 for(const [code,outcome] of [[201,'accepted'],[404,'invalid'],[410,'invalid'],[429,'retry'],[503,'retry'],[401,'retry'],[400,'rejected']])assert.equal(pushOutcome(code),outcome);
});
test('private storage, signed cron, per-device unique delivery and session checks',()=>{
 const sql=readFileSync(new URL('../supabase/forma-web-push.sql',import.meta.url),'utf8');
 assert.match(sql,/primary key\(notification_id,subscription_id\)/);
 assert.match(sql,/enable row level security/g);
 assert.match(sql,/for update of d skip locked/i);
 assert.match(sql,/auth\.sessions/);
 assert.match(sql,/extensions\.hmac/);
 assert.match(sql,/p_ts<=c\.last_worker_ts/);
 assert.match(sql,/from public,anon,authenticated/);
});
test('service worker shows generic notifications and frontend binds subscription to owner',()=>{
 const sw=readFileSync(new URL('../public/sw.js',import.meta.url),'utf8');
 const client=readFileSync(new URL('../src/admin-web-push.js',import.meta.url),'utf8');
 assert.match(sw,/addEventListener\('push'/);
 assert.match(sw,/showNotification\('FORMA'/);
 assert.match(sw,/notificationclick/);
 assert.match(client,/!Capacitor\.isNativePlatform/);
 assert.match(client,/userVisibleOnly:true/);
 assert.match(client,/OWNER_KEY/);
});
