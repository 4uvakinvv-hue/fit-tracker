import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';

test('production JVM step ledger handles midnight, duplicate and stale events, reboot and account boundaries',t=>{
  const java=spawnSync('java',['-version'],{encoding:'utf8'});
  if(java.error?.code==='ENOENT'){t.skip('JDK not installed');return;}
  const dir=mkdtempSync(join(tmpdir(),'forma-step-ledger-'));
  try{
    let compile=spawnSync('javac',['-d',dir,'native/android/StepCounterAccumulator.java','tests/StepCounterAccumulatorTest.java'],{encoding:'utf8'});
    if(compile.error?.code==='ENOENT'){
      // JDK compiler module may exist even without a separate javac executable.
      compile=spawnSync('java',['-m','jdk.compiler/com.sun.tools.javac.Main','-d',dir,'native/android/StepCounterAccumulator.java','tests/StepCounterAccumulatorTest.java'],{encoding:'utf8'});
      if(compile.status!==0&&/Module jdk.compiler not found/.test(compile.stderr||'')){
        t.skip('JDK compiler module not installed');return;
      }
    }
    assert.equal(compile.status,0,compile.stderr||compile.error?.message);
    const result=spawnSync('java',['-cp',dir,'ru.forma.app.StepCounterAccumulatorTest'],{encoding:'utf8'});
    assert.equal(result.status,0,result.stderr||result.error?.message);
    assert.match(result.stdout,/Native accumulator regressions passed/);
  }finally{rmSync(dir,{recursive:true,force:true});}
});
