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
    received = useFeedEvents('fixture-user');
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
