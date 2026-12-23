import test from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {act, createElement} from 'react';
import {createRoot} from 'react-dom/client';

const dom = new JSDOM('<div id="root"></div>', {url: 'http://localhost/'});
globalThis.window = dom.window;
globalThis.document = dom.window.document;
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
globalThis.BroadcastChannel = undefined;

const {supabase} = await import('../src/supabase.js');
const {useFeedEvents} = await import('../src/use-feed-events.js');
const requireSession=async()=>({user:{id:'fixture-user'}});

test('feed distinguishes loading, failure and empty; retries independently of read receipts', async () => {
  const requests = [];
  let receipts = 0;
  let received, liveUpdate;
  const channel = {
    on(_kind, _filter, callback) { liveUpdate = callback; return this; },
    subscribe() { return this; },
  };
  const stubs = {
    rpc(name) {
      if (name === 'feed_mark_seen') {
        receipts++;
        return new Promise(() => {});
      }
      assert.equal(name, 'feed_recent');
      return {
        abortSignal(signal) {
          return new Promise(resolve => requests.push({signal, resolve}));
        },
      };
    },
    channel: () => channel,
    removeChannel: () => Promise.resolve(),
  };
  const originals = Object.fromEntries(Object.keys(stubs).map(key => [key, supabase[key]]));
  Object.assign(supabase, stubs);
  const root = createRoot(document.getElementById('root'));
  function FeedState() {
    received = useFeedEvents('fixture-user',{requireSession});
    return null;
  }

  try {
    await act(async () => root.render(createElement(FeedState)));
    assert.equal(received.status, 'loading');
    await act(async () => requests[0].resolve({error: {message: 'Fixture: offline'}}));
    assert.equal(received.status, 'error');
    assert.equal(receipts, 0);

    const events = [{id: 'activity'}];
    await act(async () => received.retry());
    await act(async () => requests[1].resolve({data: events}));
    assert.equal(received.status, 'ready');
    assert.deepEqual(received.events, events);
    assert.equal(receipts, 1);

    await act(async () => window.dispatchEvent(new window.Event('online')));
    await act(async () => requests[2].resolve({error: {message: 'Fixture: reconnect failed'}}));
    assert.equal(received.status, 'error');
    assert.deepEqual(received.events, events);

    await act(async () => window.dispatchEvent(new window.Event('online')));
    await act(async () => liveUpdate());
    assert.equal(requests.length, 4);
    await act(async () => requests[3].resolve({data: []}));
    assert.equal(requests.length, 5);
    await act(async () => requests[4].resolve({data: []}));
    assert.equal(received.status, 'ready');
    assert.deepEqual(received.events, []);

    await act(async () => received.retry());
  } finally {
    await act(async () => root.unmount());
    Object.assign(supabase, originals);
  }
  assert.equal(requests[5].signal.aborted, true);
});

test("feed survives remount and reconnect errors, without leaking another account's cache",async()=>{
  const {writeFeedCache}=await import('../src/offline-store.js');
  const owner='fixture-cache-owner',other='fixture-other-owner';
  const events=Array.from({length:35},(_,i)=>({id:'cache-'+i}));
  writeFeedCache(window.localStorage,owner,events);
  const channel={on(){return this;},subscribe(){return this;}};
  const calls=[];
  const stubs={rpc(name){
    if(name==='feed_mark_seen')return Promise.resolve({error:null});
    return {abortSignal(){return new Promise(resolve=>calls.push(resolve));}};
  },channel:()=>channel,removeChannel:()=>Promise.resolve()};
  const originals=Object.fromEntries(Object.keys(stubs).map(key=>[key,supabase[key]]));
  Object.assign(supabase,stubs);
  let current=owner,value,root=createRoot(document.getElementById('root'));
  const authorize=async()=>({user:{id:current}});
  function FeedState(){value=useFeedEvents(current,{requireSession:authorize});return null;}
  try{
    await act(async()=>root.render(createElement(FeedState)));
    assert.equal(value.events.length,30);
    await act(async()=>calls[0]({error:{message:'Offline fixture'}}));
    assert.deepEqual(value.events,events.slice(0,30));
    await act(async()=>root.unmount());
    root=createRoot(document.getElementById('root'));
    await act(async()=>root.render(createElement(FeedState)));
    assert.deepEqual(value.events,events.slice(0,30));
    current=other;
    await act(async()=>root.render(createElement(FeedState)));
    assert.deepEqual(value.events,[]);
    await act(async()=>calls[1]({data:[{id:'old-account-late'}]}));
    assert.deepEqual(value.events,[]);
    await act(async()=>calls[2]({data:[{id:'new-account-fresh'}]}));
    assert.deepEqual(value.events,[{id:'new-account-fresh'}]);
  }finally{await act(async()=>root.unmount());Object.assign(supabase,originals);}
});

// Release temporary SDK/browser timers after the synthetic fixture.
test.after(async()=>{await supabase.auth.initialize();await supabase.auth.stopAutoRefresh();supabase.auth.broadcastChannel?.close();supabase.realtime.disconnect();dom.window.close();});
