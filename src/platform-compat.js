// APIs used by FORMA must remain available on the supported Android WebView
// baseline (Android 10 shipped Chrome 74). Never substitute weak randomness.
export function installPlatformCompat(scope=globalThis){
 if(typeof scope.Object?.hasOwn!=='function'){
   scope.Object.defineProperty(scope.Object,'hasOwn',{configurable:true,writable:true,value:(obj,key)=>scope.Object.prototype.hasOwnProperty.call(obj,key)});
 }
 if(typeof scope.Promise?.allSettled!=='function'){
   scope.Object.defineProperty(scope.Promise,'allSettled',{configurable:true,writable:true,value:function(iterable){
     return this.all(Array.from(iterable,value=>this.resolve(value).then(value=>({status:'fulfilled',value}),reason=>({status:'rejected',reason}))));
   }});
 }
 const array=scope.Array?.prototype;
 if(array&&typeof array.at!=='function'){
   scope.Object.defineProperty(array,'at',{configurable:true,writable:true,value:function(index){const len=this.length;const n=Number(index)||0;const i=Math.trunc(n);const k=i<0?len+i:i;return k<0||k>=len?undefined:this[k];}});
 }
 const crypto=scope.crypto;
 if(crypto&&typeof crypto.randomUUID!=='function'&&typeof crypto.getRandomValues==='function'){
   scope.Object.defineProperty(crypto,'randomUUID',{configurable:true,value:()=>{
     const bytes=crypto.getRandomValues(new Uint8Array(16));bytes[6]=(bytes[6]&15)|64;bytes[8]=(bytes[8]&63)|128;
     const hex=Array.from(bytes,b=>b.toString(16).padStart(2,'0')).join('');
     return hex.slice(0,8)+'-'+hex.slice(8,12)+'-'+hex.slice(12,16)+'-'+hex.slice(16,20)+'-'+hex.slice(20);
   }});
 }
}
installPlatformCompat();
