import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Game, PHASE } from '../src/game.js';

// Deterministic name factory for stable assertions.
const fixedNames = () => {
  let i = 0;
  const list = ['Alfa', 'Bravo', 'Charlie', 'Delta', 'Echo'];
  return () => {
    const name = list[i % list.length];
    i += 1;
    return { name, emoji: '⭐', seq: i, label: `${name} #${i}` };
  };
};

function freshGame(opts = {}) {
  return new Game({ countdownMs: 3000, durationMs: 10000, nameFactory: fixedNames(), ...opts });
}

test('join issues stable identity and is idempotent per id', () => {
  const g = freshGame();
  const a = g.join('id-1');
  assert.equal(a.seq, 1);
  const again = g.join('id-1');
  assert.equal(again.seq, 1); // same player, no new identity
  assert.equal(g.players.size, 1);
});

test('taps during countdown trigger fouls and disqualify from winning', () => {
  const g = freshGame();
  g.join('p1');
  g.join('p2');
  let now = 0;

  // Start round: phase becomes COUNTDOWN
  g.start({ now });
  assert.equal(g.phase, PHASE.COUNTDOWN);

  // Player 1 taps early (during countdown)
  g.tap('p1', 1, now + 1000);
  assert.equal(g.players.get('p1').fouled, true);
  assert.ok(g.players.get('p1').tappedAt > 0);

  // Tick to RUNNING phase (at now + 3000ms)
  g.tick(now + 3000);
  assert.equal(g.phase, PHASE.RUNNING);

  // Player 1 taps again during running: should be ignored because they already tapped
  g.tap('p1', 1, now + 3500);

  // Player 2 taps during running: they should win since Player 1 fouled!
  g.tap('p2', 1, now + 4000);
  assert.equal(g.phase, PHASE.ENDED);
  assert.equal(g.winner.id, 'p2');
  assert.equal(g.players.get('p2').score, 1);
  assert.equal(g.players.get('p1').score, 0);
});

test('first tap during running wins and ends the round immediately', () => {
  const g = freshGame();
  g.join('p1');
  g.join('p2');
  let now = 0;

  g.start({ now });
  // Advance to RUNNING
  g.tick(now + 3000);
  assert.equal(g.phase, PHASE.RUNNING);

  // Player 1 taps first
  g.tap('p1', 1, now + 3500);
  assert.equal(g.phase, PHASE.ENDED);
  assert.equal(g.winner.id, 'p1');
  assert.equal(g.players.get('p1').score, 1);
  assert.equal(g.players.get('p1').reactionTime, 500); // 3500 - 3000

  // Player 2 taps late: recorded but doesn't change winner
  g.tap('p2', 1, now + 3800);
  assert.equal(g.winner.id, 'p1');
  assert.equal(g.players.get('p2').score, 0);
  assert.equal(g.players.get('p2').reactionTime, 800); // 3800 - 3000
});

test('ranking is by wins score descending, ties broken by join order', () => {
  const g = freshGame();
  g.join('a'); g.join('b'); g.join('c');
  
  // Give wins directly to simulate scores
  g.players.get('a').score = 2;
  g.players.get('b').score = 2;
  g.players.get('c').score = 3;
  
  g.tick(1000); // triggers _recount
  assert.equal(g.ranks.get('c'), 1);
  assert.equal(g.ranks.get('a'), 2); // tie broken by earlier seq (a joined before b)
  assert.equal(g.ranks.get('b'), 3);
  assert.equal(g.top[0].id, 'c');
});

test('playerView reports yourScore, yourRank, fouled, and winner details', () => {
  const g = freshGame();
  g.join('a'); g.join('b');
  g.start({ now: 0 });
  g.tick(3000); // phase: RUNNING
  
  g.tap('b', 1, 3500); // b wins
  const view = g.playerView('b', 3500);
  
  assert.equal(view.total, 2);
  assert.equal(view.yourScore, 1);
  assert.equal(view.phase, PHASE.ENDED);
  assert.equal(view.winner.name, 'Bravo');
  assert.equal(view.winner.reactionTime, 500);
});

test('start zeroes current-round stats but preserves persistent wins scores', () => {
  const g = freshGame();
  g.join('a');
  g.start({ now: 0 });
  g.tick(3000); // RUNNING
  g.tap('a', 1, 3500); // a wins
  
  assert.equal(g.players.get('a').score, 1);
  assert.equal(g.players.get('a').tappedAt, 3500);
  
  // Start second round
  g.start({ now: 10000 });
  assert.equal(g.players.get('a').score, 1); // preserved!
  assert.equal(g.players.get('a').tappedAt, null); // reset!
  assert.equal(g.players.get('a').fouled, false); // reset!
  assert.equal(g.roundId, 2);
});

test('reset back to lobby zeroes stats and can optionally clear scores', () => {
  const g = freshGame();
  g.join('a');
  g.start({ now: 0 });
  g.tick(3000);
  g.tap('a', 1, 3500);
  
  // Soft reset keeping scores
  g.reset({ now: 5000, resetScores: false });
  assert.equal(g.phase, PHASE.LOBBY);
  assert.equal(g.players.get('a').score, 1);
  assert.equal(g.players.get('a').tappedAt, null);

  // Hard reset clearing scores
  g.players.get('a').score = 5;
  g.reset({ now: 6000, resetScores: true });
  assert.equal(g.players.get('a').score, 0);
});

test('no limit option (durationMs === 0) handles taps correctly and records reactionTime', () => {
  const g = new Game({ countdownMs: 0, durationMs: 0, nameFactory: fixedNames() });
  g.join('p1');
  g.join('p2');
  let now = 0;

  // Start with durationMs = 0 (Sem limite)
  g.start({ durationMs: 0, now });
  
  // Since countdownMs is 0, it starts in PHASE.RUNNING immediately!
  assert.equal(g.phase, PHASE.RUNNING);
  assert.equal(g.endsAt, null); // No end time

  // Player 1 taps
  g.tap('p1', 1, now + 1500);
  assert.equal(g.phase, PHASE.ENDED);
  assert.equal(g.winner.id, 'p1');
  assert.equal(g.players.get('p1').reactionTime, 1500);
  assert.equal(g.players.get('p1').score, 1);
});

test('rename updates player name and triggers recount', () => {
  const g = freshGame();
  g.join('p1');
  const view1 = g.playerView('p1', 0);
  assert.equal(view1.name, 'Alfa');

  const updated = g.rename('p1', 'Guerreiro da Selva');
  assert.equal(updated.name, 'Guerreiro da Selva');

  const view2 = g.playerView('p1', 0);
  assert.equal(view2.name, 'Guerreiro da Selva');
  assert.equal(g.top[0].name, 'Guerreiro da Selva');
});
