import test from 'node:test';
import assert from 'node:assert/strict';
import { initialMatch, deliver, viewMatch, bucketFor, pointsFor } from '../server/cricket.js';

test('legal deliveries, wides, no-balls, free hits, byes, strike and run rate', () => {
  let state = initialMatch();
  let result = deliver(state, { runs: 0, extra: 'wide' }); state = result.state;
  assert.equal(state.current.runs, 1); assert.equal(state.current.legalBalls, 0);
  assert.equal(state.current.batters[0].balls, 0);
  assert.equal(viewMatch(state).predictionTarget.over, 2, 'first wide locks over one');
  result = deliver(state, { runs: 4, extra: 'no-ball' }); state = result.state;
  assert.equal(state.current.runs, 6); assert.equal(state.current.batters[0].runs, 4);
  assert.equal(state.current.legalBalls, 0); assert.equal(state.current.freeHit, true);
  state = deliver(state, { runs: 0, extra: 'wide' }).state;
  assert.equal(state.current.freeHit, true, 'wide preserves free hit');
  result = deliver(state, { runs: 0, wicket: true }); state = result.state;
  assert.equal(result.ball.wicket, false, 'simulated caught wicket invalid on a free hit');
  assert.equal(state.current.wickets, 0); assert.equal(state.current.legalBalls, 1);
  state = deliver(state, { runs: 1, extra: 'leg-bye' }).state;
  assert.equal(state.current.runs, 8); assert.equal(state.current.extras, 4);
  assert.equal(state.current.striker, 1); assert.equal(state.current.bowlers[0].runs, 7);
  assert.equal(viewMatch(state).score.runRate, 24);
  for (let i = 0; i < 4; i++) state = deliver(state, { runs: 0 }).state;
  assert.equal(viewMatch(state).score.overs, '1.0'); assert.equal(state.current.striker, 0, 'strike changes at end of over');
  assert.equal(state.current.overDeliveries, 0); assert.equal(viewMatch(state).predictionTarget.over, 2);
});

test('over settlement includes extras and final partial over is settled', () => {
  let state = initialMatch();
  state = deliver(state, { runs: 0, extra: 'wide' }).state;
  let result;
  for (let i = 0; i < 6; i++) { result = deliver(state, { runs: 2 }); state = result.state; }
  assert.equal(result.settlement.runs, 13); assert.equal(result.settlement.bucket, '11+');
  assert.equal(result.ball.overComplete, true);
  for (let i = 0; i < 10; i++) { result = deliver(state, { runs: 0, wicket: true }); state = result.state; }
  assert.equal(result.ball.inningsComplete, true); assert.equal(state.innings, 2);
  assert.equal(state.target, 14); assert.equal(state.completed[0].wickets, 10);
  assert.equal(result.settlement.over, 3); assert.equal(result.settlement.runs, 0);
});

test('innings, chase, automatic repeat and monotonic sequence', () => {
  let state = initialMatch(1);
  for (let i = 0; i < 6; i++) state = deliver(state, { runs: 1 }).state;
  assert.equal(state.innings, 2); assert.equal(state.target, 7);
  state = deliver(state, { runs: 6 }).state;
  const result = deliver(state, { runs: 1 }); state = result.state;
  assert.equal(state.finished, true); assert.equal(state.result, 'Australia won by 10 wickets');
  assert.equal(result.settlement.runs, 7, 'partial final over is scored');
  state = deliver(state, { runs: 0 }).state;
  assert.equal(state.game, 2); assert.equal(state.seq, 9); assert.equal(state.current.runs, 0);
  assert.equal(state.innings, 1); assert.equal(state.completed.length, 0);
});

test('bucket boundaries and adjacent bucket scoring', () => {
  assert.deepEqual([0,5,6,10,11,36].map(bucketFor), ['0-5','0-5','6-10','6-10','11+','11+']);
  assert.equal(pointsFor('0-5', '0-5'), 10); assert.equal(pointsFor('0-5', '6-10'), 3);
  assert.equal(pointsFor('0-5', '11+'), 0); assert.equal(pointsFor('11+', '6-10'), 3);
});

test('cannot predict an over beyond the innings limit', () => {
  const state = deliver(initialMatch(1), { runs: 0 }).state;
  assert.equal(viewMatch(state).predictionTarget, null);
});
