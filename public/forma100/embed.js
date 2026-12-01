"use strict";

// The sandbox has a separate, opaque origin. Use in-memory storage and let the
// parent do authenticated requests. Tokens and passwords never enter this frame.
const boardValues = new Map();
window.forma100Storage = {
 getItem: key => boardValues.get(key) ?? null,
 setItem: (key,value) => boardValues.set(key,value),
 removeItem: key => boardValues.delete(key),
};

const channel = new URLSearchParams(location.search).get("channel");
const parentOrigin = new URLSearchParams(location.search).get("origin");
function send(action, input){
 if(channel && parentOrigin && parent !== window)parent.postMessage({forma100:channel,action,input},parentOrigin);
}
window.AndroidBoard = {
 refreshLive: () => send("read"),
 writeProgram: raw => send("write",JSON.parse(raw)),
 readMeals: date => send("meals",date),
 sync: () => {},
};
window.addEventListener("message",event=>{
 if(event.source!==parent||event.origin!==parentOrigin||event.data?.forma100!==channel)return;
 const receivers={read:window.receiveLive,write:window.receiveWrite,meals:window.receiveMeals};
 if(Object.hasOwn(receivers,event.data.action))receivers[event.data.action]?.(event.data.result);
});
