import test from 'node:test';
import assert from 'node:assert/strict';
import {installPlatformCompat} from '../src/platform-compat.js';
test('legacy Android receives compatible secure UUID without Math.random',()=>{
 const crypto={getRandomValues(bytes){bytes.fill(255);return bytes;}};
 function Obj(){}
 Obj.defineProperty=Object.defineProperty;Obj.prototype=Object.prototype;
 const scope={Object:Obj,Promise,crypto};
 installPlatformCompat(scope);
 assert.equal(crypto.randomUUID(),'ffffffff-ffff-4fff-bfff-ffffffffffff');
 assert.equal(Obj.hasOwn({a:1},'a'),true);assert.equal(Obj.hasOwn({a:1},'toString'),false);
});
test('existing native implementation is not replaced',()=>{
 const uuid=()=> 'native';const crypto={randomUUID:uuid,getRandomValues(){throw new Error('not called');}};
 installPlatformCompat({Object,Promise,crypto});assert.equal(crypto.randomUUID,uuid);
});
