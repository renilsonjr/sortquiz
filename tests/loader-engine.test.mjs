import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { loadAppModules } from './helpers/load-app-modules.mjs';

const { modules: [engine, routes], cleanup } = await loadAppModules(['src/loader/engine.js', 'src/conveyor/routes.js']);
after(cleanup);
const { LEVELS, LEVEL_ORDER, MATCH_RATE, MAX_TICK_MS, PACKAGE_GAP, PACKAGE_W, ROUND_MS, TRUCK_SLOTS,
  createLoaderGame, truckBelts } = engine;

// A small repeatable random source, so a round can be replayed exactly.
function seeded(seed) {
  let value = seed >>> 0;
  return () => {
    value = (value * 1664525 + 1013904223) >>> 0;
    return value / 4294967296;
  };
}
const poolFor = level => routes.routePool(LEVELS[level].deck);
function play(game, ms, step = 16) {
  const seen = { spawned: [], left: [] };
  for (let elapsed = 0; elapsed < ms && !game.state.ended; elapsed += step) {
    const events = game.tick(step);
    seen.spawned.push(...events.spawned);
    seen.left.push(...events.left);
  }
  return seen;
}

test('the owner\'s numbers: one minute, three levels, faster each time', () => {
  assert.equal(ROUND_MS, 60000);
  assert.deepEqual(LEVEL_ORDER, ['easy', 'medium', 'expert']);
  assert.deepEqual(LEVEL_ORDER.map(level => LEVELS[level].speed), [80, 122, 168]);
  assert.deepEqual(LEVEL_ORDER.map(level => LEVELS[level].deck), ['level-basic', 'level-medium', 'level-hard']);
  assert.equal(TRUCK_SLOTS, 30);
  assert.ok(MATCH_RATE < 0.5, 'tapping every box must lose points, not break even');
});

test('every level has a truck to load and boxes for other trucks', () => {
  for (const level of LEVEL_ORDER) {
    const pool = poolFor(level);
    const belts = truckBelts(pool);
    assert.ok(belts.length >= 2, `${level} offers ${belts.length} trucks`);
    for (const belt of belts) {
      assert.ok(pool.filter(entry => entry.card.belt === belt).length >= 2);
      assert.ok(pool.some(entry => entry.card.belt !== belt));
      assert.notEqual(belt, 'CHECK');
    }
  }
});

test('the same random source plays the same round', () => {
  const run = () => {
    const game = createLoaderGame({ level: 'medium', pool: poolFor('medium'), random: seeded(7) });
    const seen = play(game, 20000);
    return [game.state.belt, seen.spawned.map(pkg => `${pkg.code}>${pkg.belt}`).join(' ')];
  };
  assert.deepEqual(run(), run());
});

test('a package carries a real route: its code is one the chart sends to its belt', () => {
  const pool = poolFor('expert');
  const game = createLoaderGame({ level: 'expert', pool, random: seeded(3) });
  const { spawned } = play(game, ROUND_MS);
  assert.ok(spawned.length > 50);
  for (const pkg of spawned) {
    assert.ok(pool.some(entry => entry.card.belt === pkg.belt && entry.service === pkg.service
      && entry.card.state === pkg.state && entry.labels.includes(pkg.code)), `${pkg.service} ${pkg.code} > ${pkg.belt}`);
  }
});

test('packages enter one gap apart and move at the level\'s speed', () => {
  const game = createLoaderGame({ level: 'easy', pool: poolFor('easy'), random: seeded(1), laneWidth: 100000 });
  game.tick(16);
  assert.equal(game.state.packages.length, 1, 'the first box enters on the first tick');
  const first = game.state.packages[0];
  const start = first.x;
  play(game, 1000, 10);
  assert.ok(Math.abs((first.x - start) - LEVELS.easy.speed) < 0.001, 'one second moves it one speed');
  play(game, 9000, 10);
  const xs = game.state.packages.map(pkg => pkg.x).sort((a, b) => a - b);
  for (let index = 1; index < xs.length; index += 1) assert.ok(Math.abs(xs[index] - xs[index - 1] - PACKAGE_GAP) < 0.001);
  assert.ok(xs[0] >= -PACKAGE_W && xs[0] < -PACKAGE_W + PACKAGE_GAP);
});

test('a faster level brings more boxes in the minute', () => {
  const counts = LEVEL_ORDER.map((level) => {
    const game = createLoaderGame({ level, pool: poolFor(level), random: seeded(5) });
    return play(game, ROUND_MS).spawned.length;
  });
  assert.ok(counts[0] < counts[1] && counts[1] < counts[2], counts.join(' '));
  assert.equal(counts[0], Math.floor((80 * 60 + PACKAGE_GAP) / PACKAGE_GAP));
});

test('about 45% of the boxes belong to the truck', () => {
  const game = createLoaderGame({ level: 'expert', pool: poolFor('expert'), random: seeded(11), laneWidth: 100000 });
  let mine = 0, all = 0;
  for (let round = 0; round < 40; round += 1) {
    const fresh = createLoaderGame({ level: 'expert', pool: poolFor('expert'), random: seeded(100 + round) });
    for (const pkg of play(fresh, ROUND_MS, 50).spawned) { all += 1; if (pkg.belt === fresh.state.belt) mine += 1; }
  }
  assert.ok(game.state.belt);
  assert.ok(Math.abs(mine / all - MATCH_RATE) < 0.03, `${(mine / all).toFixed(3)}`);
});

test('a right box is one point and leaves the belt for the truck', () => {
  const game = createLoaderGame({ level: 'easy', pool: poolFor('easy'), random: seeded(2), laneWidth: 100000 });
  play(game, 15000);
  const right = game.state.packages.find(pkg => pkg.belt === game.state.belt);
  const outcome = game.tap(right.id);
  assert.deepEqual([outcome.result, outcome.delta], ['loaded', 1]);
  assert.deepEqual([game.state.score, game.state.loaded, game.state.wrong], [1, 1, 0]);
  assert.ok(!game.state.packages.includes(right));
  assert.equal(game.tap(right.id), null, 'it cannot be loaded twice');
});

test('a wrong box costs one point, never below zero, and rides on', () => {
  const game = createLoaderGame({ level: 'easy', pool: poolFor('easy'), random: seeded(2), laneWidth: 100000 });
  play(game, 20000);
  const wrongs = game.state.packages.filter(pkg => pkg.belt !== game.state.belt);
  const first = game.tap(wrongs[0].id);
  assert.deepEqual([first.result, first.delta, game.state.score, game.state.wrong], ['wrong', 0, 0, 1]);
  assert.equal(wrongs[0].status, 'wrong');
  assert.ok(game.state.packages.includes(wrongs[0]));
  assert.equal(game.tap(wrongs[0].id), null, 'one mistake is charged once');
  const rights = game.state.packages.filter(pkg => pkg.belt === game.state.belt);
  game.tap(rights[0].id); game.tap(rights[1].id);
  const second = game.tap(wrongs[1].id);
  assert.deepEqual([second.delta, game.state.score], [-1, 1]);
});

test('a right box left to pass costs nothing and is counted as missed', () => {
  const game = createLoaderGame({ level: 'medium', pool: poolFor('medium'), random: seeded(9), laneWidth: 375 });
  const { left } = play(game, 30000);
  assert.ok(left.length > 10);
  const missed = left.filter(pkg => pkg.missed);
  assert.ok(missed.length > 0);
  assert.ok(missed.every(pkg => pkg.belt === game.state.belt));
  assert.ok(left.filter(pkg => !pkg.missed).every(pkg => pkg.belt !== game.state.belt));
  assert.equal(game.state.missed, missed.length);
  assert.equal(game.state.score, 0);
  assert.ok(game.state.packages.every(pkg => pkg.x <= 375));
});

test('a wrong box that leaves is not also a miss', () => {
  const game = createLoaderGame({ level: 'easy', pool: poolFor('easy'), random: seeded(4), laneWidth: 375 });
  play(game, 4000);
  const wrong = game.state.packages.find(pkg => pkg.belt !== game.state.belt);
  game.tap(wrong.id);
  const { left } = play(game, 12000);
  const gone = left.find(pkg => pkg.id === wrong.id);
  assert.ok(gone);
  assert.equal(gone.missed, false);
});

test('the round ends at one minute and then nothing counts', () => {
  const game = createLoaderGame({ level: 'easy', pool: poolFor('easy'), random: seeded(6), laneWidth: 100000 });
  play(game, ROUND_MS - 100, 50);
  assert.equal(game.state.ended, false);
  const last = game.tick(5000);
  assert.equal(last.ended, true);
  assert.equal(game.state.remainingMs, 0);
  const right = game.state.packages.find(pkg => pkg.belt === game.state.belt);
  assert.equal(game.tap(right.id), null);
  assert.deepEqual(game.tick(1000), { spawned: [], left: [], ended: false });
});

test('a frozen tab does not jump the belt ahead', () => {
  const game = createLoaderGame({ level: 'expert', pool: poolFor('expert'), random: seeded(8) });
  game.tick(30000);
  assert.equal(game.state.remainingMs, ROUND_MS - MAX_TICK_MS);
});

test('the summary says what the round was', () => {
  const game = createLoaderGame({ level: 'easy', pool: poolFor('easy'), random: seeded(2), laneWidth: 100000 });
  assert.equal(game.summary().accuracy, null, 'no taps, no accuracy to claim');
  play(game, 30000);
  const rights = game.state.packages.filter(pkg => pkg.belt === game.state.belt).slice(0, 3);
  const wrong = game.state.packages.find(pkg => pkg.belt !== game.state.belt);
  for (const pkg of rights) game.tap(pkg.id);
  game.tap(wrong.id);
  assert.deepEqual(game.summary(), {
    level: 'easy', belt: game.state.belt, score: 2, loaded: 3, wrong: 1, missed: 0, accuracy: 75, fill: 10,
  });
});

test('the truck can be named, and a bad request is refused', () => {
  const pool = poolFor('easy');
  const belt = truckBelts(pool)[0];
  assert.equal(createLoaderGame({ level: 'easy', pool, belt }).state.belt, belt);
  assert.throws(() => createLoaderGame({ level: 'hard', pool }), /Unknown level/);
  assert.throws(() => createLoaderGame({ level: 'easy', pool: [] }), /route pool/);
  assert.throws(() => createLoaderGame({ level: 'easy', pool, belt: 'NOPE' }), /No route goes to NOPE/);
});
