import {useEffect, useRef, useState} from 'react';
import {supabase, requireRemoteSession} from './supabase.js';
import {readFeedCache,writeFeedCache} from './offline-store.js';

const cacheFor=(user,scope)=>readFeedCache(globalThis.window?.localStorage,user,scope);
export function useFeedEvents(userId,{requireSession=requireRemoteSession,followed=false}={}) {
  const scope=followed?'followed':'all';
  const [view,setView]=useState(()=>({userId,scope,events:cacheFor(userId,scope)?.events||[],status:cacheFor(userId,scope)?'cached':'loading'}));
  const reload = useRef(null);

  useEffect(() => {
    let active = true;
    let request = null;
    let reloadAfterRequest = false;
    let failed = false;
    const cache=cacheFor(userId,scope);
    setView({userId,scope,events:cache?.events||[],status:cache?'cached':'loading'});

    async function load() {
      if (!active || request || !userId) return;
      if(globalThis.navigator?.onLine===false){
        failed=true;
        setView(prev=>prev.userId===userId&&prev.scope===scope?{...prev,status:'error'}:prev);
        return;
      }
      const controller = new AbortController();
      request = controller;
      // Allows the bounded WebView/native read path to finish.
      let timeout;
      setView(prev=>prev.userId===userId&&prev.scope===scope?{...prev,status:'loading'}:prev);
      try {
        await requireSession(userId);
        if(!active||controller.signal.aborted)return;
        timeout=setTimeout(()=>controller.abort(),26000);
        const {data, error} = await supabase.rpc(followed?'forma_followed_feed_recent':'feed_recent', {p_limit: 30}).abortSignal(controller.signal);
        if (!active||controller.signal.aborted) return;
        if (error || !Array.isArray(data)) throw error || new Error('Invalid feed response');
        const events=data.slice(0,30);
        writeFeedCache(globalThis.window?.localStorage,userId,events,scope);
        failed=false;
        setView({userId,scope,events,status:'ready'});
        // A slow read receipt never holds up rendering the feed.
        void supabase.rpc('feed_mark_seen').then(({error}) => {
          if (error) console.warn('Forma feed read receipt', error);
        }).catch(()=>{});
      } catch (error) {
        if (active) {
          failed=true;
          console.warn('Forma feed load', error);
          setView(prev=>prev.userId===userId&&prev.scope===scope?{...prev,status:'error'}:prev);
        }
      } finally {
        clearTimeout(timeout);
        request = null;
        if(active&&controller.signal.aborted){failed=true;setView(prev=>prev.userId===userId&&prev.scope===scope?{...prev,status:'error'}:prev);}
        if (reloadAfterRequest) {
          reloadAfterRequest = false;
          void load();
        }
      }
    }

    function onVisible() {
      if (document.visibilityState === 'visible') void load();
    }
    const onOffline=()=>{failed=true;request?.abort();setView(prev=>prev.userId===userId&&prev.scope===scope?{...prev,status:'error'}:prev);};
    reload.current = load;
    void load();
    const channel = supabase.channel('forma-feed-screen-' + userId)
      .on('postgres_changes', {event: 'INSERT', schema: 'public', table: 'feed_events'}, () => {
        if (request) reloadAfterRequest = true;
        else void load();
      }).subscribe();
    // A reconnect event may happen during the SDK refresh cooldown: continue
    // trying at a bounded interval while the screen is visible.
    const timer=setInterval(()=>{if(failed&&document.visibilityState!=='hidden')void load();},30000);
    window.addEventListener('online', load);
    window.addEventListener('offline',onOffline);
    window.addEventListener('forma-resume', load);
    window.addEventListener('forma:session-recovered',load);
    const onFollowingChanged=e=>{if(e.detail?.userId!==userId)return;if(request)reloadAfterRequest=true;else void load();};
    window.addEventListener('forma:following-changed',onFollowingChanged);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      active = false;
      clearInterval(timer);
      request?.abort();
      reload.current = null;
      window.removeEventListener('online', load);
      window.removeEventListener('offline',onOffline);
      window.removeEventListener('forma-resume', load);
      window.removeEventListener('forma:session-recovered',load);
      window.removeEventListener('forma:following-changed',onFollowingChanged);
      document.removeEventListener('visibilitychange', onVisible);
      void supabase.removeChannel(channel);
    };
  }, [userId,requireSession,followed,scope]);

  // On an identity change never show another account's in-memory feed even
  // for the render before its effect runs.
  const current=view.userId===userId&&view.scope===scope?view:{events:cacheFor(userId,scope)?.events||[],status:cacheFor(userId,scope)?'cached':'loading'};
  return {events:current.events, status:current.status, retry: () => { void reload.current?.(); }};
}
