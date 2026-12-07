import {useEffect, useRef, useState} from 'react';
import {supabase} from './supabase.js';

export function useFeedEvents(userId) {
  const [events, setEvents] = useState([]);
  const [status, setStatus] = useState('loading');
  const reload = useRef(null);

  useEffect(() => {
    let active = true;
    let request = null;
    let reloadAfterRequest = false;

    async function load() {
      if (!active || request) return;
      const controller = new AbortController();
      request = controller;
      const timeout = setTimeout(() => controller.abort(), 10000);
      setStatus('loading');
      try {
        const {data, error} = await supabase.rpc('feed_recent', {p_limit: 100}).abortSignal(controller.signal);
        if (!active) return;
        if (error || !Array.isArray(data)) throw error || new Error('Invalid feed response');
        setEvents(data);
        setStatus('ready');
        // A slow read receipt must never hold up rendering the feed.
        void supabase.rpc('feed_mark_seen').then(({error}) => {
          if (error) console.warn('Forma feed read receipt', error);
        });
      } catch (error) {
        if (active) {
          console.warn('Forma feed load', error);
          setStatus('error');
        }
      } finally {
        clearTimeout(timeout);
        request = null;
        if (reloadAfterRequest) {
          reloadAfterRequest = false;
          void load();
        }
      }
    }

    function onVisible() {
      if (document.visibilityState === 'visible') void load();
    }

    reload.current = load;
    void load();
    const channel = supabase.channel('forma-feed-screen-' + userId)
      .on('postgres_changes', {event: 'INSERT', schema: 'public', table: 'feed_events'}, () => {
        if (request) reloadAfterRequest = true;
        else void load();
      }).subscribe();
    window.addEventListener('online', load);
    window.addEventListener('forma-resume', load);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      active = false;
      request?.abort();
      reload.current = null;
      window.removeEventListener('online', load);
      window.removeEventListener('forma-resume', load);
      document.removeEventListener('visibilitychange', onVisible);
      void supabase.removeChannel(channel);
    };
  }, [userId]);

  return {events, status, retry: () => { void reload.current?.(); }};
}
