import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
test('signed update remains same package and pinned signing identity; no automatic publication of debug builds',()=>{
 const workflow=read('.github/workflows/android.yml'),app=read('src/App.jsx');
 assert.equal(JSON.parse(read('capacitor.config.json')).appId,'ru.forma.app');
 assert.match(app,/android-signed-current\/forma-android\.apk/);
 assert.match(workflow,/SIGNER_SHA256: "4367C4C345E8BD7F9A88CC902D6B48032E8608A1F43805733E9578DEEFA8D5BC"/);
 assert.match(workflow,/RUSTORE_VERSION_CODE > previous_code/);
 assert.match(workflow,/github\.ref == 'refs\/heads\/main' && github\.event_name == 'workflow_dispatch' && inputs\.publish_signed == true/);
 assert.doesNotMatch(workflow,/gh release (?:create|delete|upload) android-current/);
 assert.doesNotMatch(workflow,/gh release create android-v.*app-debug/);
 const version=JSON.parse(read('package.json')).version;
 assert.match(version,/^\d+\.\d+$/);
 assert.ok(app.includes("APP_VERSION = '"+version+"'"));
 assert.ok(workflow.includes('versionName "'+version+'"'));
});
test('release metadata announced only after verified asset and plugin wired into both Android builds',()=>{
 const workflow=read('.github/workflows/android.yml'),check=read('.github/workflows/android-native-check.yml');
 for(const w of [workflow,check])assert.match(w,/cp native\/android\/AppUpdateInfoPlugin\.java/);
 assert.ok(workflow.indexOf('cmp forma-android.apk')<workflow.indexOf('gh release upload android-signed-current forma-update.json'));
 assert.match(workflow,/timespec='milliseconds'\)\.replace\('\+00:00','Z'\)/);
});
