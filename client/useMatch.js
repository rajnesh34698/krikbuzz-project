import { useEffect, useRef, useState } from 'react';
import { api } from './api.js';

function readCache() {
  try { const value = JSON.parse(localStorage.getItem('krikbuzz:score')); return value?.match?.id === 'demo' && Number.isSafeInteger(value.seq) && Array.isArray(value.balls) ? value : null; }
  catch { return null; }
}

export function useMatch(notifications) {
  const [cached] = useState(readCache);
  const [data, setData] = useState({ match: cached?.match || null, balls: cached?.balls || [], leaderboard: [], messages: [], summaries: [], viewers: 0, ai: 'local' });
  const [status, setStatus] = useState(navigator.onLine ? 'connecting' : 'offline');
  const [error, setError] = useState('');
  const cursor = useRef(cached?.seq || 0);
  const notify = useRef(notifications);
  notify.current = notifications;
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let disposed = false; let socket; let timer; let retries = 0; let ready = false;
    async function hydrate() {
      const results = await Promise.allSettled([
        api('/matches'), api('/matches/demo/chat'), api('/matches/demo/leaderboard'), api('/matches/demo/summaries'), api('/status'),
      ]);
      if (disposed) return;
      setData(old => ({ ...old,
        ...(results[0].status === 'fulfilled' && (!old.match || results[0].value.matches[0].seq >= old.match.seq) ? { match: results[0].value.matches[0] } : {}),
        ...(results[1].status === 'fulfilled' ? { messages: [...new Map([...results[1].value.messages, ...old.messages].map(m => [m.id, m])).values()].sort((a, b) => a.createdAt - b.createdAt).slice(-60) } : {}),
        ...(results[2].status === 'fulfilled' ? { leaderboard: results[2].value.leaderboard } : {}),
        ...(results[3].status === 'fulfilled' ? { summaries: results[3].value.summaries } : {}),
        ...(results[4].status === 'fulfilled' ? { ai: results[4].value.ai } : {}),
      }));
      if (results[0].status === 'rejected') setError('Could not fetch the match. Reconnecting automatically.');
    }
    function connect() {
      if (disposed || !navigator.onLine) { setStatus('offline'); return; }
      ready = false;
      setStatus(retries ? 'reconnecting' : 'connecting');
      const ws = socket = new WebSocket(`${location.protocol === 'https:' ? 'wss:' : 'ws:'}//${location.host}/ws?matchId=demo&since=${cursor.current}`);
      ws.onmessage = event => {
        if (disposed || ws !== socket) return;
        let message;
        try { message = JSON.parse(event.data); } catch { return; }
        if (message.type === 'replay_start') setStatus('replaying');
        if (message.type === 'ready') {
          ready = true; retries = 0; setStatus('live'); setError('');
          setData(old => ({ ...old, match: message.match, viewers: message.viewers }));
          // Chat, leaderboard, and summaries use snapshot catch-up after every reconnect.
          hydrate();
        }
        if (message.type === 'ball') {
          if (message.seq <= cursor.current) return;
          if (message.seq !== cursor.current + 1) { ws.close(); return; }
          cursor.current = message.seq;
          setData(old => ({ ...old, balls: [...old.balls, message].slice(-120) }));
          if (ready && message.wicket && notify.current && Notification.permission === 'granted') {
            try { new Notification('Wicket! · Krikbuzz Live', { body: `${message.batter} is out. ${message.team} ${message.score.runs}/${message.score.wickets}`, icon: '/icon.svg', tag: `ball-${message.seq}` }); } catch { /* Some mobile browsers require service-worker notifications. */ }
          }
        }
        if (message.type === 'match') setData(old => ({ ...old, match: message.match }));
        if (message.type === 'commentary') setData(old => ({ ...old, balls: old.balls.map(ball => ball.seq === message.seq ? { ...ball, commentary: message.commentary, commentarySource: message.commentarySource } : ball) }));
        if (message.type === 'chat') setData(old => ({ ...old, messages: old.messages.some(m => m.id === message.message.id) ? old.messages : [...old.messages, message.message].slice(-60) }));
        if (message.type === 'leaderboard') setData(old => ({ ...old, leaderboard: message.leaderboard }));
        if (message.type === 'viewers') setData(old => ({ ...old, viewers: message.count }));
        if (message.type === 'summary') setData(old => ({ ...old, summaries: [message.summary, ...old.summaries.filter(s => !(s.game === message.summary.game && s.innings === message.summary.innings))].slice(0, 6) }));
      };
      ws.onerror = () => ws.close();
      ws.onclose = event => {
        if (disposed || ws !== socket) return;
        if (event.code === 1006 && retries >= 2) {
          // A restored database may have a lower high-water mark than this browser cache.
          api('/matches').then(({ matches }) => { if (matches[0].seq < cursor.current) { cursor.current = 0; setData(old => ({ ...old, balls: [] })); } }).catch(() => {});
        }
        setStatus(navigator.onLine ? 'reconnecting' : 'offline');
        timer = setTimeout(connect, Math.min(15000, 700 * 2 ** Math.min(retries++, 5)) + Math.random() * 300);
      };
    }
    function online() { clearTimeout(timer); if (socket) { socket.onclose = null; socket.close(); } connect(); }
    function offline() { setStatus('offline'); socket?.close(); }
    hydrate(); connect();
    window.addEventListener('online', online); window.addEventListener('offline', offline);
    return () => { disposed = true; clearTimeout(timer); socket?.close(); window.removeEventListener('online', online); window.removeEventListener('offline', offline); };
  }, [attempt]);
  useEffect(() => {
    if (!data.match || data.match.seq !== cursor.current) return;
    try { localStorage.setItem('krikbuzz:score', JSON.stringify({ match: data.match, balls: data.balls, seq: cursor.current, savedAt: Date.now() })); } catch { /* Storage can be disabled or full. */ }
  }, [data.match, data.balls]);
  return { ...data, status, error, retry: () => setAttempt(n => n + 1) };
}
