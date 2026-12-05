// Loader, the second mini-game (#589) -- the game model only.
//
// A belt runs left to right in front of one truck. The truck takes one belt
// colour for the whole round; packages pass and the player taps the ones that
// belong to it. This module is the rules and nothing else: no DOM, no clock of
// its own, no sound, no storage. The screen (view.js) calls tick() with the
// time that passed and tap() with the package the player touched, and draws
// what comes back. Given the same random source it plays the same round, which
// is what lets the tests pin it.
//
// The owner approved every number here on a prototype (2026-12-05):
//   * a round is one minute;
//   * Easy, Medium and Expert differ in belt speed and in the routes used;
//   * a right box is +1 and goes into the truck, a wrong box is -1;
//   * the score never goes below zero;
//   * a right box left to pass costs nothing, and is counted as missed.

export const ROUND_MS = 60000;
// Pixels between the leading edges of two packages, and a package's width.
// The gap is fixed, so a faster belt also brings more boxes per minute.
export const PACKAGE_GAP = 132;
export const PACKAGE_W = 112;
// The share of packages that belong to the truck. Under a half, so tapping
// everything loses points rather than breaking even.
export const MATCH_RATE = 0.45;
// The truck shows this many boxes. Past it the round keeps scoring.
export const TRUCK_SLOTS = 30;
// A tab left in the background returns with one enormous frame; the belt
// does not jump a minute ahead because of it.
export const MAX_TICK_MS = 250;
export const DEFAULT_LANE = 375;

// Speeds are pixels per second. The decks are the app's own level decks, the
// same ones Handler's Easy, Medium and Hard use.
export const LEVELS = {
  easy: { deck: 'level-basic', speed: 80 },
  medium: { deck: 'level-medium', speed: 122 },
  expert: { deck: 'level-hard', speed: 168 },
};
export const LEVEL_ORDER = ['easy', 'medium', 'expert'];

// The belts a truck can be for: those with at least two routes in the pool,
// so the round asks for more than one remembered code. Sorted, so the draw
// depends on the random source and not on the deck's order.
export function truckBelts(pool) {
  const count = new Map();
  for (const entry of pool) count.set(entry.card.belt, (count.get(entry.card.belt) ?? 0) + 1);
  return [...count].filter(([, routes]) => routes >= 2).map(([belt]) => belt).sort();
}

function pick(list, random) {
  return list[Math.min(list.length - 1, Math.floor(random() * list.length))];
}

export function createLoaderGame({ level, pool, random = Math.random, laneWidth = DEFAULT_LANE, belt = null } = {}) {
  const definition = LEVELS[level];
  if (!definition) throw new Error(`Unknown level: ${level}`);
  if (!Array.isArray(pool) || !pool.length) throw new Error('createLoaderGame needs a route pool');

  const candidates = truckBelts(pool);
  if (!candidates.length) throw new Error('No belt has two routes in this pool');
  const truck = belt ?? pick(candidates, random);
  const mine = pool.filter(entry => entry.card.belt === truck);
  const others = pool.filter(entry => entry.card.belt !== truck);
  if (!mine.length) throw new Error(`No route goes to ${truck} in this pool`);

  const state = {
    level,
    belt: truck,
    speed: definition.speed,
    remainingMs: ROUND_MS,
    score: 0,
    loaded: 0,
    wrong: 0,
    missed: 0,
    ended: false,
    packages: [],
  };
  let lane = laneWidth;
  let nextId = 1;
  // A full gap already travelled: the first package enters on the first tick.
  let sinceSpawn = PACKAGE_GAP;

  function spawn(offset) {
    const fromTruck = !others.length || random() < MATCH_RATE;
    const entry = pick(fromTruck ? mine : others, random);
    const pkg = {
      id: nextId,
      // It enters from beyond the left edge, already `offset` into its travel.
      x: -PACKAGE_W + offset,
      service: entry.service,
      state: entry.card.state,
      code: pick(entry.labels, random),
      belt: entry.card.belt,
      // 'belt' while it can still be tapped; 'wrong' once tapped in error,
      // when it rides on showing where it belonged.
      status: 'belt',
    };
    nextId += 1;
    state.packages.push(pkg);
    return pkg;
  }

  // Advance the round. Returns what happened, for the screen to draw:
  // { spawned: [...], left: [...] } -- `left` are packages that ran off the
  // end, each with `missed: true` when it was a right box nobody tapped.
  function tick(elapsedMs) {
    const events = { spawned: [], left: [], ended: false };
    if (state.ended) return events;
    const dt = Math.min(Math.max(0, elapsedMs), MAX_TICK_MS, state.remainingMs);
    state.remainingMs -= dt;
    const move = state.speed * dt / 1000;
    for (const pkg of state.packages) pkg.x += move;
    sinceSpawn += move;
    while (sinceSpawn >= PACKAGE_GAP) {
      sinceSpawn -= PACKAGE_GAP;
      events.spawned.push(spawn(sinceSpawn));
    }
    const staying = [];
    for (const pkg of state.packages) {
      if (pkg.x <= lane) { staying.push(pkg); continue; }
      const missed = pkg.status === 'belt' && pkg.belt === state.belt;
      if (missed) state.missed += 1;
      events.left.push({ ...pkg, missed });
    }
    state.packages = staying;
    if (state.remainingMs <= 0) {
      state.ended = true;
      events.ended = true;
    }
    return events;
  }

  // The player touched a package. Returns null when the touch counts for
  // nothing (round over, unknown package, one already judged), or what the
  // touch was worth.
  function tap(id) {
    if (state.ended) return null;
    const pkg = state.packages.find(candidate => candidate.id === id);
    if (!pkg || pkg.status !== 'belt') return null;
    if (pkg.belt === state.belt) {
      state.score += 1;
      state.loaded += 1;
      state.packages = state.packages.filter(candidate => candidate !== pkg);
      return { result: 'loaded', pkg, delta: 1 };
    }
    const before = state.score;
    state.score = Math.max(0, state.score - 1);
    state.wrong += 1;
    pkg.status = 'wrong';
    return { result: 'wrong', pkg, delta: state.score - before };
  }

  function summary() {
    const taps = state.loaded + state.wrong;
    return {
      level: state.level,
      belt: state.belt,
      score: state.score,
      loaded: state.loaded,
      wrong: state.wrong,
      missed: state.missed,
      // Of the boxes the player chose to tap, how many were right.
      accuracy: taps ? Math.round((state.loaded / taps) * 100) : null,
      fill: Math.min(100, Math.round((state.loaded / TRUCK_SLOTS) * 100)),
    };
  }

  return {
    state,
    tick,
    tap,
    summary,
    setLaneWidth(width) { if (width > 0) lane = width; },
  };
}
