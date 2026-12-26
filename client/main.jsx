import React, { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { api, setToken, hasToken } from './api.js';
import { useMatch } from './useMatch.js';
import './styles.css';

function Icon({ name, size = 20, ...props }) {
  const paths = {
    bolt: <path d="m13 2-9 12h7l-1 8 10-13h-7l1-7Z" />,
    chat: <path d="M21 11.5a8.5 8.5 0 0 1-8.5 8.5H4l-2 2V11.5a9.5 9.5 0 0 1 19 0ZM7 10h10M7 14h6" />,
    spark: <><path d="m12 3 2.5 6.5L21 12l-6.5 2.5L12 21l-2.5-6.5L3 12l6.5-2.5L12 3Z" /><path d="m20 2 .7 1.3L22 4l-1.3.7L20 6l-.7-1.3L18 4l1.3-.7L20 2Z" /></>,
    trophy: <><path d="M7 3h10v6a5 5 0 0 1-10 0V3ZM12 14v7M8 21h8M7 5H3v3a4 4 0 0 0 5 4M17 5h4v3a4 4 0 0 1-5 4" /></>,
    users: <><circle cx="9" cy="8" r="3" /><path d="M3 21v-3a6 6 0 0 1 12 0v3M16 5a3 3 0 0 1 0 6M21 21v-3a6 6 0 0 0-4-5" /></>,
    bell: <><path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4" /></>,
    send: <path d="m22 2-7 20-4-9-9-4 20-7ZM11 13 22 2" />,
    mic: <><rect x="9" y="2" width="6" height="12" rx="3" /><path d="M5 10v2a7 7 0 0 0 14 0v-2M12 19v3M8 22h8" /></>,
    close: <path d="m6 6 12 12M6 18 18 6" />,
    check: <path d="m5 12 4 4L19 6" />,
    shield: <path d="m12 2 9 4v6c0 5-9 10-9 10S3 17 3 12V6l9-4Zm-4 10 3 3 5-6" />,
    ball: <><circle cx="12" cy="12" r="9" /><path d="M7 4c7 3 3 13 10 16M10 3c7 3 3 13 10 16" /></>,
    wifi: <><path d="M2 8a16 16 0 0 1 20 0M5 12a11 11 0 0 1 14 0M8.5 15.5a5 5 0 0 1 7 0" /><circle cx="12" cy="20" r=".7" /></>,
    info: <><circle cx="12" cy="12" r="9" /><path d="M12 11v6M12 7h.01" /></>,
  };
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" {...props}>{paths[name] || paths.ball}</svg>;
}

function ErrorText({ children }) { return children ? <p className="error" role="alert">{children}</p> : null; }
function BallChip({ ball }) { return <span className={`ball-chip ${ball.wicket ? 'wicket' : ball.batRuns >= 4 ? 'boundary' : ball.extra ? 'extra' : ''}`} title={`${ball.label}: ${ball.wicket ? 'wicket' : ball.runs + ' runs'}${ball.extra ? ', ' + ball.extra : ''}`}>{ball.wicket ? 'W' : ball.extra === 'wide' ? 'Wd' : ball.extra === 'no-ball' ? 'Nb' : ball.runs === 0 ? '•' : ball.runs}</span>; }
const initials = name => name.split(' ').slice(0, 2).map(n => n[0]).join('').toUpperCase();
const overs = balls => `${Math.floor(balls / 6)}.${balls % 6}`;

function Modal({ children, title, onClose }) {
  const ref = useRef(null);
  useEffect(() => { const modal = ref.current; modal.showModal(); return () => modal.close(); }, []);
  return <dialog ref={ref} className="modal" onCancel={onClose} onClick={e => { if (e.target === ref.current) onClose(); }}>
    <div className="modal-head"><h2>{title}</h2><button className="icon-button" onClick={onClose} aria-label="Close dialog"><Icon name="close" /></button></div>{children}
  </dialog>;
}

function AuthModal({ onClose, onAuth }) {
  const [mode, setMode] = useState('signup'); const [busy, setBusy] = useState(false); const [error, setError] = useState('');
  async function submit(event) {
    event.preventDefault(); setBusy(true); setError('');
    const form = Object.fromEntries(new FormData(event.currentTarget));
    try { const result = await api(`/auth/${mode}`, form); setToken(result.token); onAuth(result.user); onClose(); }
    catch (e) { setError(e.message); } finally { setBusy(false); }
  }
  return <Modal title={mode === 'signup' ? 'Your seat in the stands.' : 'Welcome back, fan.'} onClose={onClose}>
    <p className="muted">Predict the next over. Join the conversation. Follow every ball.</p>
    <form onSubmit={submit} className="auth-form">
      {mode === 'signup' && <label>Your name<input name="name" autoComplete="nickname" minLength={2} maxLength={40} required autoFocus /></label>}
      <label>Email address<input type="email" name="email" autoComplete="email" maxLength={254} required autoFocus={mode === 'login'} /></label>
      <label>Password<input type="password" name="password" autoComplete={mode === 'signup' ? 'new-password' : 'current-password'} minLength={mode === 'signup' ? 8 : 1} maxLength={128} required /></label>
      {mode === 'signup' && <span className="muted small">At least 8 characters. No real email is required for the demo.</span>}
      <ErrorText>{error}</ErrorText><button className="button primary" disabled={busy}>{busy ? 'One moment…' : mode === 'signup' ? 'Create free account' : 'Sign in'}</button>
    </form>
    <p className="switch-auth">{mode === 'signup' ? 'Already a fan? ' : 'New to the stands? '}<button className="text-button" onClick={() => { setMode(mode === 'signup' ? 'login' : 'signup'); setError(''); }}>{mode === 'signup' ? 'Sign in' : 'Create an account'}</button></p>
  </Modal>;
}

function Scoreboard({ match, balls, status }) {
  if (!match) return <section className="scoreboard skeleton" aria-busy="true"><div className="skeleton-bar" /><h2>Taking you to the middle…</h2><p>Connecting to the live demo match</p></section>;
  const c = match.current;
  const striker = c.batters[c.striker]; const non = c.batters[c.nonStriker];
  const first = match.completed.find(i => i.innings === 1);
  const last = balls.filter(b => b.game === match.game && b.innings === match.innings).slice(-1)[0];
  const thisOver = balls.filter(b => b.game === match.game && b.innings === match.innings && b.over === (last?.over || 1));
  const live = status === 'live';
  return <section className="scoreboard" aria-label="Live scoreboard">
    <div className="score-top"><span className="live-badge"><i />{live ? 'LIVE' : 'LAST KNOWN SCORE'}</span><span className="score-context">{match.finished ? 'FULL TIME' : `${match.innings === 1 ? '1st' : '2nd'} INNINGS`}<span className="divider">/</span>20 OVERS</span><span className="simulation">SIMULATED MATCH</span></div>
    <div className="team-scores">
      <div className={`team-score ${c.team === 'IND' ? 'active-team' : ''}`}><div className="team-title"><span className="flag">🇮🇳</span><span>INDIA</span>{c.team === 'IND' && !match.finished && <Icon name="ball" size={16} />}</div>
        <div className="big-score">{c.team === 'IND' ? c.runs : first?.runs ?? '—'}<span>/{c.team === 'IND' ? c.wickets : first?.wickets ?? '—'}</span></div>
        <p>{c.team === 'IND' ? match.score.overs : first ? overs(first.legalBalls) : '0.0'} <span>overs</span></p></div>
      <div className="versus"><span>vs</span><div className="pitch-art"><span /><span /><span /></div></div>
      <div className={`team-score away ${c.team === 'AUS' ? 'active-team' : ''}`}><div className="team-title"><span className="flag">🇦🇺</span><span>AUSTRALIA</span>{c.team === 'AUS' && !match.finished && <Icon name="ball" size={16} />}</div>
        <div className="big-score">{c.team === 'AUS' ? <>{c.runs}<span>/{c.wickets}</span></> : <span className="yet-to-bat">Yet to bat</span>}</div><p>{c.team === 'AUS' ? <>{match.score.overs} <span>overs</span></> : <span>Waiting for the chase</span>}</p></div>
    </div>
    <div className="score-status"><span>{match.finished ? match.result : match.target ? `Australia need ${Math.max(0, match.target - c.runs)} runs in ${match.maxOvers * 6 - c.legalBalls} balls` : 'India won the simulated toss and chose to bat'}</span><span>CRR <strong>{match.score.runRate.toFixed(2)}</strong></span></div>
    <div className="batting-mini"><div className="mini-head"><span>BATTER</span><span>R</span><span>B</span><span>SR</span></div>{[striker, non].map((b, i) => <div className="mini-row" key={b.name}><span>{b.name}{i === 0 && !match.finished && <em>*</em>}</span><strong>{b.runs}</strong><span>{b.balls}</span><span>{b.balls ? (b.runs * 100 / b.balls).toFixed(1) : '0.0'}</span></div>)}</div>
    <div className="recent-over"><span>THIS OVER</span><div>{thisOver.length ? thisOver.map(ball => <BallChip ball={ball} key={ball.seq} />) : <span className="over-wait">First delivery coming up</span>}</div><span className="last-bowler">{last?.bowler || 'A new innings begins'}</span></div>
  </section>;
}

function Predictions({ match, user, onSignIn }) {
  const target = match?.predictionTarget;
  const [choice, setChoice] = useState(null); const [predictions, setPredictions] = useState([]); const [busy, setBusy] = useState(false); const [error, setError] = useState('');
  const key = target ? `${target.game}-${target.innings}-${target.over}` : 'none';
  useEffect(() => { setChoice(null); setError(''); }, [key]);
  useEffect(() => {
    let cancelled = false;
    if (!user) { setPredictions([]); return; }
    api('/matches/demo/predictions').then(r => { if (!cancelled) setPredictions(r.predictions); }).catch(e => { if (!cancelled) setError(e.message); });
    return () => { cancelled = true; };
  }, [user, key]);
  const saved = predictions.find(p => p.game === target?.game && p.innings === target?.innings && p.over === target?.over);
  const recent = predictions.find(p => p.points !== null);
  async function submit() {
    if (!user) { onSignIn(); return; }
    if (!choice || !target) return;
    setBusy(true); setError('');
    try { const r = await api('/matches/demo/predictions', { ...target, bucket: choice }); setPredictions(old => [r.prediction, ...old]); }
    catch (e) { setError(e.message); } finally { setBusy(false); }
  }
  return <section className="panel predictions"><div className="panel-heading"><span className="icon-tile green"><Icon name="bolt" /></span><h2>Call the next over</h2><span className="points-badge">+10 PTS</span></div>
    <p className="panel-description">Your cricket instinct. Put it to the test.</p>
    <div className="prediction-question"><span className="eyebrow">{target ? `INNINGS ${target.innings} · OVER ${target.over}` : 'PREDICTIONS PAUSED'}</span><h3>How many runs {target ? `in over ${target.over}` : 'in the next over'}?</h3></div>
    <div className="bucket-options" role="group" aria-label="Predicted runs bucket">{['0-5', '6-10', '11+'].map((bucket, i) => <button key={bucket} disabled={!!saved || !target || busy} aria-pressed={(saved?.bucket || choice) === bucket} onClick={() => setChoice(bucket)} className={(saved?.bucket || choice) === bucket ? 'selected' : ''}><strong>{bucket.replace('-', '–')}</strong><span>{['Steady', 'Building', 'Explosive'][i]}</span></button>)}</div>
    <button className={`button ${saved ? 'saved' : 'primary'}`} disabled={busy || !!saved || !target || (user && !choice)} onClick={submit}>{saved ? <><Icon name="check" size={17} />Prediction locked · {saved.bucket}</> : busy ? 'Locking it in…' : user ? 'Lock my prediction' : 'Sign in to predict'}</button>
    <ErrorText>{error}</ErrorText><p className="prediction-footnote">{target ? 'Locks on the first delivery. Correct: 10 pts · Adjacent: 3 pts.' : 'The next prediction window opens with the next innings.'}</p>
    {recent && <div className="recent-result">Over {recent.over}: <strong>{recent.actualBucket === 'void' ? 'Not played' : `+${recent.points} points`}</strong></div>}
  </section>;
}

function AskMatch({ user, onSignIn, ai }) {
  const [question, setQuestion] = useState(''); const [answer, setAnswer] = useState(null); const [busy, setBusy] = useState(false); const [error, setError] = useState(''); const [listening, setListening] = useState(false);
  const recognition = useRef(null);
  useEffect(() => () => recognition.current?.abort(), []);
  async function ask(value) {
    if (!user) { onSignIn(); return; }
    if (!value.trim()) return;
    setBusy(true); setError(''); setQuestion(value);
    try { setAnswer(await api('/matches/demo/ask', { question: value })); } catch (e) { setError(e.message); } finally { setBusy(false); }
  }
  function voice() {
    const Speech = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!Speech) { setError('Voice input is not supported here. Type your question instead.'); return; }
    if (listening) { recognition.current?.stop(); return; }
    const r = new Speech(); recognition.current = r; r.lang = 'en-IN'; r.interimResults = false;
    r.onresult = e => setQuestion(e.results[0][0].transcript); r.onend = () => setListening(false);
    r.onerror = () => { setError('Microphone unavailable. Check your browser permissions or type your question.'); setListening(false); };
    setError(''); setListening(true);
    try { r.start(); } catch { setListening(false); setError('Microphone unavailable. Check your browser permissions or type your question.'); }
  }
  return <section className="panel ask-panel"><div className="panel-heading"><span className="icon-tile purple"><Icon name="spark" /></span><h2>Ask the match</h2><span className="subtle-badge">{ai === 'llm' ? 'AI CONNECTED' : 'LOCAL MODE'}</span></div>
    <p className="panel-description">A little more insight. Every answer backed by this match.</p>
    <form className="ask-form" onSubmit={e => { e.preventDefault(); ask(question); }}><label className="sr-only" htmlFor="question">Ask a question about this match</label><input id="question" value={question} onChange={e => setQuestion(e.target.value)} placeholder="Who is the top scorer?" maxLength={400} minLength={2} required disabled={busy} /><button type="button" className={`icon-button mic ${listening ? 'listening' : ''}`} aria-label={listening ? 'Stop voice input' : 'Use voice input'} onClick={voice}><Icon name="mic" size={18} /></button><button className="ask-send" type="submit" disabled={busy} aria-label="Ask the match">{busy ? <span className="spinner" /> : <Icon name="send" size={18} />}</button></form>
    <div className="suggestions">{['Who is the top scorer?', 'What’s the run rate?', 'Summarize this game'].map(q => <button disabled={busy} onClick={() => ask(q)} key={q}>{q}</button>)}</div>
    <ErrorText>{error}</ErrorText>{answer && <div className="answer" aria-live="polite"><Icon name="spark" size={18} /><div><p>{answer.answer}</p><span>Stored match data · through ball #{answer.asOfSeq} · {answer.source === 'llm' ? 'AI selected' : 'Local answer'}</span></div></div>}
    <p className="grounding-note"><Icon name="shield" size={13} />{ai === 'llm' ? 'AI selects verified facts. Statistics come from stored deliveries.' : 'Grounded local answers. Connect an LLM in .env to enable AI.'}</p>
  </section>;
}

function MatchFeed({ balls, match, summaries, ai }) {
  const [tab, setTab] = useState('commentary'); const [filter, setFilter] = useState('all');
  const gameBalls = balls.filter(b => b.game === match?.game);
  const shown = [...gameBalls].reverse().filter(b => filter === 'all' || (filter === 'wickets' ? b.wicket : b.batRuns >= 4));
  return <section className="panel feed-panel"><div className="feed-tabs" role="tablist" aria-label="Match details">{['commentary', 'scorecard', 'match info'].map(t => <button role="tab" id={`tab-${t.replace(' ', '-')}`} aria-controls="match-tab-panel" aria-selected={tab === t} key={t} onClick={() => setTab(t)}>{t === 'commentary' && <span className="tiny-live" />}{t.replace(/^./, c => c.toUpperCase())}</button>)}</div>
    <div role="tabpanel" id="match-tab-panel" aria-labelledby={`tab-${tab.replace(' ', '-')}`}>
      {tab === 'commentary' && <><div className="feed-toolbar"><h2>From the middle <span>{ai === 'llm' ? 'AI + live data' : 'Live match data'}</span></h2><label className="sr-only" htmlFor="feed-filter">Filter commentary</label><select id="feed-filter" value={filter} onChange={e => setFilter(e.target.value)}><option value="all">All deliveries</option><option value="boundaries">Boundaries</option><option value="wickets">Wickets</option></select></div>
        {!shown.length ? <div className="empty-state"><Icon name="ball" size={28} /><h3>{gameBalls.length ? 'No matching deliveries yet' : 'The stage is set'}</h3><p>{gameBalls.length ? 'Try another filter or wait for the next ball.' : 'The first ball is on its way. Stay close.'}</p></div> : <div className="commentary-list">{shown.slice(0, 35).map((ball, i) => <article className={`delivery ${i === 0 ? 'newest' : ''}`} key={ball.seq}><div className="delivery-marker"><span>{ball.label}</span><BallChip ball={ball} /></div><div className="delivery-content"><div className="delivery-heading"><strong>{ball.wicket ? 'Breakthrough!' : ball.batRuns === 6 ? 'That’s a maximum!' : ball.batRuns === 4 ? 'Finds the boundary' : ball.extra ? 'An extra on the board' : ball.runs === 0 ? 'A dot to build pressure' : 'Keeping it moving'}</strong><span>{ball.team} {ball.score.runs}/{ball.score.wickets}</span></div><p>{ball.commentary || `${ball.bowler} to ${ball.batter}: ${ball.runs} runs.`}</p><span className="delivery-meta">{ball.bowler} to {ball.batter} <span>· {ball.commentarySource === 'llm' ? 'AI commentary' : 'Match commentary'}</span></span>{ball.overComplete && <div className="over-end">END OF OVER {ball.over} · {ball.score.runs}/{ball.score.wickets} · RR {ball.score.runRate.toFixed(2)}</div>}</div></article>)}</div>}
        {gameBalls.length >= 120 && <p className="feed-limit">Showing the most recent 120 deliveries. Every ball is retained by the API.</p>}
      </>}
      {tab === 'scorecard' && <div className="scorecard-content">{match ? [...match.completed, ...(!match.finished ? [{ ...match.current, innings: match.innings }] : [])].map((innings, index) => <div key={index}><div className="scorecard-title"><h3>{innings.team} innings</h3><strong>{innings.runs}/{innings.wickets} <span>({overs(innings.legalBalls)})</span></strong></div><div className="table-scroll"><table><thead><tr><th>Batter</th><th>R</th><th>B</th><th>4s</th><th>6s</th><th>SR</th></tr></thead><tbody>{innings.batters.filter((b, i) => b.balls || b.runs || i === innings.striker || i === innings.nonStriker).map(b => <tr key={b.name}><td>{b.name}<small>{b.out ? 'out' : 'not out'}</small></td><td><strong>{b.runs}</strong></td><td>{b.balls}</td><td>{b.fours}</td><td>{b.sixes}</td><td>{b.balls ? (b.runs * 100 / b.balls).toFixed(1) : '0.0'}</td></tr>)}</tbody></table></div><p className="extras">Extras <strong>{innings.extras}</strong></p><div className="table-scroll"><table><thead><tr><th>Bowler</th><th>O</th><th>R</th><th>W</th><th>Econ</th></tr></thead><tbody>{innings.bowlers.map(b => <tr key={b.name}><td>{b.name}</td><td>{overs(b.legalBalls)}</td><td>{b.runs}</td><td><strong>{b.wickets}</strong></td><td>{b.legalBalls ? (b.runs * 6 / b.legalBalls).toFixed(2) : '—'}</td></tr>)}</tbody></table></div></div>) : <p className="empty-state">Loading the scorecard…</p>}</div>}
      {tab === 'match info' && <div className="match-info"><h3>A match that never sleeps.</h3><p>This is a simulated T20 between India and Australia. A new delivery arrives every 2.5 seconds. After both innings, a new game starts automatically.</p><dl><div><dt>Venue</dt><dd>{match?.venue || 'Wankhede Stadium, Mumbai'}</dd></div><div><dt>Format</dt><dd>20 overs per innings</dd></div><div><dt>Current demo game</dt><dd>#{match?.game || 1}</dd></div><div><dt>Delivery sequence</dt><dd>#{match?.seq || 0} · never resets</dd></div><div><dt>Match intelligence</dt><dd>{ai === 'llm' ? 'LLM connected · guarded output' : 'Local fallback · LLM key not configured'}</dd></div></dl><h3>Latest innings highlights</h3>{summaries.length ? summaries.slice(0, 2).map(s => <div className="innings-summary" key={`${s.game}-${s.innings}`}><strong>{s.title}</strong><span>Game {s.game} · {s.source === 'llm' ? 'AI selected' : 'From stored data'}</span><ul>{s.highlights.map(h => <li key={h}>{h}</li>)}</ul></div>) : <p className="muted">Three highlights will appear when an innings ends.</p>}</div>}
    </div>
  </section>;
}

function Leaderboard({ leaderboard, user }) {
  return <section className="panel leaderboard"><div className="panel-heading"><span className="icon-tile gold"><Icon name="trophy" /></span><h2>The sharpest calls</h2><span className="subtle-badge">LIVE</span></div><p className="panel-description">Prediction points across all demo games.</p>
    {!leaderboard.length ? <div className="leaderboard-empty"><span className="podium">01</span><div><strong>The top spot is open.</strong><p>Make a prediction to get on the board.</p></div></div> : <ol className="rank-list">{leaderboard.slice(0, 5).map((fan, i) => <li key={fan.userId} className={fan.userId === user?.id ? 'you' : ''}><span className={`rank rank-${i}`}>{i === 0 ? <Icon name="trophy" size={16} /> : String(i + 1).padStart(2, '0')}</span><span className="avatar">{initials(fan.name)}</span><span className="fan-name">{fan.name}{fan.userId === user?.id && <em>you</em>}<small>{fan.correct} correct · {fan.settled} settled</small></span><strong>{fan.points}<small>pts</small></strong></li>)}</ol>}
  </section>;
}

function FanChat({ messages, user, onSignIn, viewers, ai }) {
  const [text, setText] = useState(''); const [busy, setBusy] = useState(false); const [error, setError] = useState(''); const list = useRef(null); const stayAtBottom = useRef(true);
  useEffect(() => { if (stayAtBottom.current && list.current) list.current.scrollTop = list.current.scrollHeight; }, [messages]);
  async function send(e) {
    e.preventDefault(); if (!user) { onSignIn(); return; }
    if (!text.trim()) return; setBusy(true); setError('');
    try { await api('/matches/demo/chat', { text }); setText(''); stayAtBottom.current = true; }
    catch (e) { setError(e.message); } finally { setBusy(false); }
  }
  return <section className="panel chat-panel"><div className="panel-heading"><span className="icon-tile peach"><Icon name="chat" /></span><h2>The fan stand</h2><span className="chat-online"><i />{viewers}</span></div><p className="panel-description">One match. A thousand opinions.</p><div className="chat-messages" ref={list} role="log" aria-label="Fan chat messages" aria-live="polite" aria-relevant="additions" onScroll={() => { const el = list.current; stayAtBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 50; }}>
    <div className="chat-welcome"><Icon name="users" size={24} /><strong>Welcome to the stands</strong><p>Cheer loud. Keep it friendly.<br />You could start the conversation.</p></div>
    {messages.map(m => <div className={`chat-message ${m.userId === user?.id ? 'own' : ''}`} key={m.id}><span className="avatar">{initials(m.name)}</span><div><div className="chat-name"><strong>{m.name}</strong><time dateTime={new Date(m.createdAt).toISOString()}>{new Date(m.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</time></div><p>{m.text}</p></div></div>)}</div>
    <form className="chat-form" onSubmit={send}><label className="sr-only" htmlFor="chat-text">Chat message</label><input id="chat-text" maxLength={280} value={text} onChange={e => setText(e.target.value)} placeholder={user ? 'Your take on the match…' : 'Sign in to join the conversation'} disabled={busy} /><button aria-label={user ? 'Send chat message' : 'Sign in to chat'} disabled={busy || (user && !text.trim())}>{busy ? <span className="spinner" /> : <Icon name="send" size={18} />}</button></form><ErrorText>{error}</ErrorText><p className="chat-note"><Icon name="shield" size={13} />{ai === 'llm' ? 'AI moderated' : 'Local moderation'} · 5 messages per 10 seconds</p>
  </section>;
}

function App() {
  const [user, setUser] = useState(null); const [authOpen, setAuthOpen] = useState(false); const [helpOpen, setHelpOpen] = useState(false); const [toast, setToast] = useState('');
  const [notifications, setNotifications] = useState(false); const data = useMatch(notifications);
  useEffect(() => {
    if (hasToken()) api('/auth/me').then(r => setUser(r.user)).catch(e => { if (e.status === 401) setToken(null); });
    if ('serviceWorker' in navigator && import.meta.env.PROD) navigator.serviceWorker.register('/sw.js').catch(() => {});
  }, []);
  useEffect(() => { if (!toast) return; const timer = setTimeout(() => setToast(''), 6000); return () => clearTimeout(timer); }, [toast]);
  async function toggleNotifications() {
    if (!('Notification' in window)) { setToast('Notifications are unavailable in this browser.'); return; }
    if (notifications) { setNotifications(false); setToast('Wicket alerts turned off.'); return; }
    try {
      const permission = await Notification.requestPermission();
      if (permission === 'granted') { setNotifications(true); setToast('Wicket alerts are on while this page is open.'); }
      else setToast('Allow notifications in browser settings to receive wicket alerts.');
    } catch { setToast('Notifications are unavailable. Check your browser permissions.'); }
  }
  async function logout() {
    try { await api('/auth/logout', {}); setToken(null); setUser(null); }
    catch (e) { setToast(e.message); }
  }
  const live = data.status === 'live';
  return <><a className="skip-link" href="#match-centre">Skip to match centre</a><header className="site-header"><div className="header-inner"><a className="brand" href="/" aria-label="Krikbuzz Live home"><span className="brand-icon"><Icon name="bolt" size={21} /></span><span>krikbuzz<span className="brand-live">live</span><i /></span></a><nav aria-label="Main navigation"><a className="nav-active" href="#match-centre">Match centre</a><button onClick={() => setHelpOpen(true)}>How it works</button></nav><div className="header-actions"><button className={`icon-button notification-button ${notifications ? 'enabled' : ''}`} onClick={toggleNotifications} aria-label={notifications ? 'Turn off wicket notifications' : 'Enable wicket notifications'} aria-pressed={notifications}><Icon name="bell" /></button>{user ? <div className="user-menu"><span className="avatar">{initials(user.name)}</span><button onClick={logout}>Sign out</button></div> : <button className="button sign-in" onClick={() => setAuthOpen(true)}>Join the stands <Icon name="users" size={16} /></button>}</div></div></header>
    <main id="match-centre" className="page-shell"><div className="page-top"><div className="breadcrumb">CRICKET <span>/</span> INTERNATIONAL <span>/</span> LIVE MATCH CENTRE</div><div className={`connection ${live ? 'connected' : ''}`} role="status"><Icon name="wifi" size={15} /><span>{({ live: 'You’re live', connecting: 'Connecting…', replaying: 'Catching up on every ball…', reconnecting: 'Reconnecting · replay will catch you up', offline: 'Offline · showing saved score' })[data.status]}</span></div></div>
    <div className="title-row"><div><div className="match-kicker"><span className="red-dot" />ALWAYS-LIVE DEMO <span className="kicker-separator">·</span> T20 INTERNATIONAL</div><h1>India <span>vs</span> Australia<span className="title-period">.</span></h1><p className="match-subtitle"><span>Wankhede Stadium, Mumbai</span><span className="subtitle-dot">·</span><span>Every ball. Every heartbeat.</span></p></div><div className="watching"><div className="fan-stack"><span>NK</span><span>AS</span><span>RP</span></div><div><strong>{data.viewers} {data.viewers === 1 ? 'fan' : 'fans'} connected</strong><span>Be part of the moment</span></div></div></div>
    {data.error && <div className="connection-error" role="alert"><span>{data.error}</span><button className="text-button" onClick={data.retry}>Retry now</button></div>}
    <div className="match-layout"><div className="main-column"><Scoreboard match={data.match} balls={data.balls} status={data.status} /><div className="live-ribbon"><span><Icon name="bolt" size={15} />A fresh delivery every 2.5 seconds</span><span><Icon name="check" size={14} />Miss a ball? We’ll catch you up.</span></div><AskMatch user={user} onSignIn={() => setAuthOpen(true)} ai={data.ai} /><MatchFeed {...data} /></div><aside className="side-column" aria-label="Fan zone"><Predictions match={data.match} user={user} onSignIn={() => setAuthOpen(true)} /><Leaderboard leaderboard={data.leaderboard} user={user} /><FanChat messages={data.messages} user={user} onSignIn={() => setAuthOpen(true)} viewers={data.viewers} ai={data.ai} /></aside></div>
    <footer><a className="footer-brand" href="/">krikbuzz<span>live</span></a><p>Made for the love of the game.</p><span><Icon name="info" size={13} />Demo simulation. Not a real match or betting service.</span></footer></main>
    <div className="sr-only" aria-live="polite" aria-atomic="true">{data.match ? `${data.match.current.team} ${data.match.score.runs} for ${data.match.score.wickets}, ${data.match.score.overs} overs.` : 'Loading match'}</div>
    {authOpen && <AuthModal onClose={() => setAuthOpen(false)} onAuth={setUser} />}
    {helpOpen && <Modal title="Your match-day companion." onClose={() => setHelpOpen(false)}><div className="help-content"><p>This demo runs forever. Watch two simulated T20 innings, then a new game begins. Scores and deliveries come from the server.</p><h3>Make your call</h3><p>Sign up and choose the runs bucket for the next available over. Predictions lock on its first delivery, including extras. Earn 10 points for the right bucket, 3 for an adjacent bucket. An unplayed over earns no points.</p><h3>Never miss a ball</h3><p>If your connection drops, we save your last delivery number and replay everything you missed before returning to live play. The most recent scorecard stays available offline after the production app has loaded.</p><h3>Ask with confidence</h3><p>Ask about the top scorer, score, run rates, target, wickets or boundaries. Answers use stored facts from this demo. With no LLM key configured, clearly labeled local responses keep the experience working.</p><h3>Keep the stands friendly</h3><p>Chat is moderated and limited to 5 messages every 10 seconds. Wicket alerts work while this page is open; voice input depends on your browser.</p></div></Modal>}
    {toast && <div className="toast" role="status">{toast}<button className="icon-button" onClick={() => setToast('')} aria-label="Dismiss notification"><Icon name="close" size={16} /></button></div>}
  </>;
}

createRoot(document.getElementById('root')).render(<App />);
