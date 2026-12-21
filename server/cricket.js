export const TEAMS = {
  IND: { name: 'India', short: 'IND', flag: '🇮🇳', players: ['Rohit Sharma', 'Shubman Gill', 'Virat Kohli', 'Suryakumar Yadav', 'Rishabh Pant', 'Hardik Pandya', 'Ravindra Jadeja', 'Axar Patel', 'Kuldeep Yadav', 'Jasprit Bumrah', 'Arshdeep Singh'] },
  AUS: { name: 'Australia', short: 'AUS', flag: '🇦🇺', players: ['Travis Head', 'Matthew Short', 'Mitchell Marsh', 'Josh Inglis', 'Tim David', 'Marcus Stoinis', 'Glenn Maxwell', 'Pat Cummins', 'Mitchell Starc', 'Adam Zampa', 'Josh Hazlewood'] },
};

export const buckets = ['0-5', '6-10', '11+'];
export const bucketFor = runs => runs <= 5 ? '0-5' : runs <= 10 ? '6-10' : '11+';
export const pointsFor = (predicted, actual) => predicted === actual ? 10 : Math.abs(buckets.indexOf(predicted) - buckets.indexOf(actual)) === 1 ? 3 : 0;
export const oversLabel = balls => `${Math.floor(balls / 6)}.${balls % 6}`;

function newInnings(team) {
  return { team, runs: 0, wickets: 0, legalBalls: 0, extras: 0, striker: 0, nonStriker: 1, nextBatter: 2, overRuns: 0, overDeliveries: 0, freeHit: false,
    batters: TEAMS[team].players.map(name => ({ name, runs: 0, balls: 0, fours: 0, sixes: 0, out: false })),
    bowlers: [], };
}

export function initialMatch(maxOvers = 20, game = 1, seq = 0) {
  return { id: 'demo', title: 'India vs Australia', venue: 'Wankhede Stadium, Mumbai', format: 'T20', simulated: true,
    maxOvers, game, seq, innings: 1, current: newInnings('IND'), completed: [], target: null, finished: false, result: null,
    updatedAt: Date.now(), startedAt: Date.now() };
}

export function viewMatch(state) {
  const c = state.current;
  const nextOver = Math.floor(c.legalBalls / 6) + (c.overDeliveries > 0 ? 2 : 1);
  return { ...state, teams: TEAMS, score: { runs: c.runs, wickets: c.wickets, overs: oversLabel(c.legalBalls),
    legalBalls: c.legalBalls, runRate: c.legalBalls ? Number((c.runs * 6 / c.legalBalls).toFixed(2)) : 0 },
    predictionTarget: state.finished || nextOver > state.maxOvers ? null : { game: state.game, innings: state.innings, over: nextOver },
  };
}

export function randomDelivery(random = Math.random) {
  const value = random();
  if (value < .035) return { runs: 0, extra: 'wide' };
  if (value < .055) return { runs: 1, extra: 'no-ball' };
  if (value < .095) return { runs: 0, wicket: true };
  if (value < .32) return { runs: 0 };
  if (value < .65) return { runs: 1 };
  if (value < .77) return { runs: 2 };
  if (value < .90) return { runs: 4 };
  if (value < .98) return { runs: 6 };
  return { runs: 1, extra: 'leg-bye' };
}

// Pure reducer: one completed delivery in, authoritative score and events out.
export function deliver(previous, outcome, now = Date.now()) {
  const state = previous.finished ? initialMatch(previous.maxOvers, previous.game + 1, previous.seq) : structuredClone(previous);
  const c = state.current;
  const over = Math.floor(c.legalBalls / 6) + 1;
  const batting = c.batters[c.striker];
  const bowlingTeam = c.team === 'IND' ? 'AUS' : 'IND';
  const bowlerName = TEAMS[bowlingTeam].players[7 + ((over - 1) % 4)];
  let bowler = c.bowlers.find(item => item.name === bowlerName);
  if (!bowler) { bowler = { name: bowlerName, legalBalls: 0, runs: 0, wickets: 0 }; c.bowlers.push(bowler); }
  const extra = outcome.extra || null;
  const legal = extra !== 'wide' && extra !== 'no-ball';
  const batRuns = extra === 'wide' || extra === 'leg-bye' || extra === 'bye' ? 0 : outcome.runs;
  const extraRuns = extra === 'wide' || extra === 'no-ball' ? 1 : (extra ? outcome.runs : 0);
  const totalRuns = batRuns + extraRuns;
  const wicket = Boolean(outcome.wicket && legal && !c.freeHit);
  c.overDeliveries++;
  c.runs += totalRuns;
  c.overRuns += totalRuns;
  c.extras += extraRuns;
  batting.runs += batRuns;
  if (legal || extra === 'no-ball') batting.balls++;
  if (batRuns === 4) batting.fours++;
  if (batRuns === 6) batting.sixes++;
  if (legal) { c.legalBalls++; bowler.legalBalls++; }
  bowler.runs += extra === 'leg-bye' || extra === 'bye' ? 0 : totalRuns;
  if (extra === 'no-ball') c.freeHit = true;
  else if (legal) c.freeHit = false;
  if (wicket) {
    c.wickets++; bowler.wickets++; batting.out = true;
    if (c.nextBatter < 11) c.striker = c.nextBatter++;
  } else if ((batRuns + (extra === 'bye' || extra === 'leg-bye' ? extraRuns : 0)) % 2) {
    [c.striker, c.nonStriker] = [c.nonStriker, c.striker];
  }
  const overComplete = legal && c.legalBalls % 6 === 0;
  const inningsComplete = c.wickets === 10 || c.legalBalls >= state.maxOvers * 6 || (state.innings === 2 && c.runs >= state.target);
  const settlement = overComplete || inningsComplete ? { game: state.game, innings: state.innings, over, runs: c.overRuns, bucket: bucketFor(c.overRuns) } : null;
  const score = { runs: c.runs, wickets: c.wickets, legalBalls: c.legalBalls, overs: oversLabel(c.legalBalls),
    runRate: Number((c.legalBalls ? c.runs * 6 / c.legalBalls : 0).toFixed(2)) };
  state.seq++;
  state.updatedAt = now;
  const ball = { type: 'ball', matchId: state.id, seq: state.seq, game: state.game, innings: state.innings, over,
    ball: legal ? ((c.legalBalls - 1) % 6) + 1 : (c.legalBalls % 6) + 1, label: `${over - 1}.${legal ? ((c.legalBalls - 1) % 6) + 1 : (c.legalBalls % 6) + 1}`,
    runs: totalRuns, batRuns, extras: extraRuns, extra, legal, wicket, batter: batting.name, bowler: bowlerName, team: c.team,
    score, overComplete, inningsComplete, createdAt: now, commentary: null, commentarySource: 'pending' };
  if (overComplete) {
    [c.striker, c.nonStriker] = [c.nonStriker, c.striker]; c.overRuns = 0; c.overDeliveries = 0;
  }
  let endedInnings = null;
  if (inningsComplete) {
    endedInnings = { ...structuredClone(c), game: state.game, innings: state.innings, score, seq: state.seq };
    state.completed.push(endedInnings);
    if (state.innings === 1) { state.innings = 2; state.target = c.runs + 1; state.current = newInnings('AUS'); }
    else {
      state.finished = true;
      const first = state.completed[0].runs;
      state.result = c.runs > first ? `Australia won by ${10 - c.wickets} wickets` : c.runs === first ? 'Match tied' : `India won by ${first - c.runs} runs`;
    }
  }
  return { state, ball, settlement, endedInnings };
}
