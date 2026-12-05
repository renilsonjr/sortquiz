// Loader, the second mini-game (#589) -- the screen.
//
// Three screens in one mount point: the level list, the round and the
// summary. The rules live in engine.js; this file draws what the engine says
// and hands it the player's taps. It owns an animation frame and one resize
// listener, and unmount() gives both back.
//
// Packages are real buttons rather than a canvas: the whole game is tapping a
// box, and a button is the thing a thumb, a keyboard and a screen reader can
// all tap. The belt only moves them with a transform.
//
// The look is the prototype the owner approved (mockups/loader-prototype.html):
// a truck seen from behind with its doors open, backed up to a belt that runs
// left to right. Colours come from the --ld-* tokens in index.html, which have
// a night and a day version.
import { beltName, beltPaint } from './../colorVision.js';
import { escapeHtml as esc } from './../common.js';

// How long a loaded box takes to fly into the truck, in milliseconds. The
// crate lands when it arrives, not when it was tapped.
export const LOAD_MS = 260;
// How long the "+1" stays in the air.
export const FLOAT_MS = 620;

export function formatClock(ms) {
  const seconds = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}

// The class that sizes a code so the longest ones ("MEXICO", "575 3-6") fit
// the label at the width a three-digit prefix is set for.
export function codeSize(code) {
  const length = String(code).length;
  return length > 5 ? ' is-long' : length > 4 ? ' is-mid' : '';
}

// What the truck's corner says: a percentage while there is room, and how
// many boxes went on top once it is full.
export function fillText(loaded, slots, t = source => source) {
  if (loaded > slots) return t('FULL +{extra}', { extra: loaded - slots });
  return `${Math.round((loaded / slots) * 100)}%`;
}

function memoryBest() {
  const scores = {};
  return { get: level => scores[level] ?? 0, set: (level, score) => { scores[level] = score; } };
}

// The best score per level, kept in this browser only (#589 slice 1). A
// browser that refuses storage still plays; it just forgets.
export function createLocalBest(storage = globalThis.localStorage) {
  const key = level => `sort-loader-best-${level}`;
  return {
    get(level) { try { return Number(storage?.getItem(key(level))) || 0; } catch { return 0; } },
    set(level, score) { try { storage?.setItem(key(level), String(score)); } catch { /* plays on, unsaved */ } },
  };
}

export function createLoaderScreen({
  root,
  t = source => source,
  engine,
  routes,
  best = memoryBest(),
  // The app's own sound switch and its tone maker, so the header's switch
  // silences this game too.
  sound = { isEnabled: () => false, toggle: () => false, tone: () => {} },
  random = Math.random,
  // A round is a timed minute, so the page takes the dock away for it.
  onRound = () => {},
  raf = callback => requestAnimationFrame(callback),
  caf = handle => cancelAnimationFrame(handle),
  win = globalThis.window,
} = {}) {
  if (!root) throw new Error('createLoaderScreen needs a root element');
  if (!engine?.createLoaderGame) throw new Error('createLoaderScreen needs the engine module');
  if (!routes?.routePool) throw new Error('createLoaderScreen needs the routes module');

  const { LEVELS, LEVEL_ORDER, ROUND_MS, TRUCK_SLOTS, PACKAGE_W, createLoaderGame } = engine;
  const LEVEL_NAME = { easy: 'Easy', medium: 'Medium', expert: 'Expert' };
  const levelName = level => t(LEVEL_NAME[level]);

  let game = null;
  let frame = null;
  let last = null;
  let paused = false;
  let timers = [];
  // Package id -> its button, for the ones still on the belt.
  const nodes = new Map();

  const later = (fn, ms) => { timers.push(setTimeout(fn, ms)); };
  function stop() {
    if (frame !== null) caf(frame);
    frame = null;
    last = null;
    for (const timer of timers) clearTimeout(timer);
    timers = [];
    nodes.clear();
    if (game) onRound(false);
    game = null;
    paused = false;
  }

  function showLevels() {
    stop();
    root.innerHTML = `
      <div class="ld">
        <p class="ld-eyebrow">${esc(t('One minute at the truck'))}</p>
        <h1 class="ld-title">${esc(t('Loader'))}</h1>
        <ol class="ld-how">
          <li><b>1</b><span>${esc(t('Read the belt on the truck'))}</span></li>
          <li><b>2</b><span>${esc(t('Tap the boxes that go to it'))}</span></li>
          <li><b>3</b><span>${esc(t('A wrong box costs a point'))}</span></li>
        </ol>
        <ul class="ld-levels">
          ${LEVEL_ORDER.map((level) => {
            const score = best.get(level);
            return `
          <li><button type="button" class="ld-level" data-ld-level="${level}">
            <span class="ld-level-name">${esc(levelName(level))}</span>
            <span class="ld-level-best">${score > 0 ? `${esc(t('Best'))} <strong>${score}</strong>` : esc(t('Not played yet'))}</span>
          </button></li>`;
          }).join('')}
        </ul>
        <p class="ld-note">${esc(t('Your best score is kept on this phone only.'))}</p>
      </div>`;
    for (const button of root.querySelectorAll('[data-ld-level]')) {
      button.addEventListener('click', () => start(button.dataset.ldLevel));
    }
  }

  function start(level) {
    stop();
    game = createLoaderGame({ level, pool: routes.routePool(LEVELS[level].deck), random });
    const belt = game.state.belt;
    root.innerHTML = `
      <div class="ld">
        <p class="ld-eyebrow">${esc(levelName(level))} · ${esc(t('One minute at the truck'))}</p>
        <div class="ld-head">
          <h1 class="ld-title">${esc(t('Loader'))}</h1>
          <button type="button" class="ld-btn" data-ld-leave>← ${esc(t('Change level'))}</button>
        </div>
        <dl class="ld-strip">
          <div><dt>${esc(t('Score'))}</dt><dd data-ld-score>0</dd></div>
          <div><dt>${esc(t('Time left'))}</dt><dd data-ld-clock>${formatClock(ROUND_MS)}</dd></div>
          <div><dt>${esc(t('Loaded / wrong / missed'))}</dt><dd data-ld-tally>0 / 0 / 0</dd></div>
        </dl>
        <div class="ld-stage" data-ld-stage>
          <div class="ld-truck">
            <div class="ld-plate" style="${esc(beltPaint(belt))}">
              <span><small>${esc(t('This truck takes'))}</small><b>${beltName(belt, esc)}</b></span>
            </div>
            <div class="ld-bay"><div class="ld-cargo" data-ld-cargo></div><span class="ld-fill" data-ld-fill>0%</span></div>
            <div class="ld-bumper"></div>
          </div>
          <div class="ld-belt" aria-hidden="true"></div>
          <p class="ld-paused" data-ld-paused hidden>${esc(t('Paused'))}</p>
        </div>
        <div class="ld-bar">
          <button type="button" class="ld-btn" data-ld-pause aria-pressed="false">${esc(t('Pause'))}</button>
          <button type="button" class="ld-btn" data-ld-restart>${esc(t('Restart round'))}</button>
          <button type="button" class="ld-btn" data-ld-sound aria-pressed="${sound.isEnabled()}">${esc(t('Sound'))}</button>
        </div>
        <p class="ld-sr" data-ld-live role="status" aria-live="polite"></p>
      </div>`;
    const stage = root.querySelector('[data-ld-stage]');
    game.setLaneWidth(stage.clientWidth);
    root.querySelector('[data-ld-leave]').addEventListener('click', showLevels);
    root.querySelector('[data-ld-restart]').addEventListener('click', () => start(level));
    root.querySelector('[data-ld-sound]').addEventListener('click', (event) => {
      event.currentTarget.setAttribute('aria-pressed', String(sound.toggle()));
    });
    root.querySelector('[data-ld-pause]').addEventListener('click', (event) => {
      paused = !paused;
      last = null;
      event.currentTarget.setAttribute('aria-pressed', String(paused));
      event.currentTarget.textContent = t(paused ? 'Resume' : 'Pause');
      root.querySelector('[data-ld-paused]').hidden = !paused;
    });
    onRound(true);
    frame = raf(step);
  }

  function addPackage(pkg) {
    const stage = root.querySelector('[data-ld-stage]');
    if (!stage) return;
    const node = stage.ownerDocument.createElement('button');
    node.type = 'button';
    node.className = 'ld-pkg';
    node.setAttribute('aria-label', `${t(pkg.service)} ${pkg.state} ${pkg.code}`);
    node.innerHTML = `<i></i><span class="ld-lab"><span class="ld-svc"><span>${esc(t(pkg.service))}</span><span>${esc(pkg.state)}</span></span><span class="ld-code${codeSize(pkg.code)}">${esc(pkg.code)}</span><span class="ld-bars"></span></span><span class="ld-verdict"></span>`;
    // pointerdown answers the touch at once; click still serves the keyboard.
    let handled = false;
    const tap = () => { if (!handled && !paused) { handled = true; choose(pkg.id); } };
    node.addEventListener('pointerdown', tap);
    node.addEventListener('click', tap);
    node.style.transform = `translateX(${pkg.x}px)`;
    stage.append(node);
    nodes.set(pkg.id, node);
  }

  function floatText(x, text, kind) {
    const stage = root.querySelector('[data-ld-stage]');
    if (!stage) return;
    const node = stage.ownerDocument.createElement('span');
    node.className = `ld-float is-${kind}`;
    node.textContent = text;
    node.style.left = `${x + PACKAGE_W / 2 - 8}px`;
    stage.append(node);
    later(() => node.remove(), FLOAT_MS);
  }

  function say(text) {
    const live = root.querySelector('[data-ld-live]');
    if (live) live.textContent = text;
  }

  function choose(id) {
    if (!game || paused) return;
    const playing = game;
    const outcome = playing.tap(id);
    if (!outcome) return;
    const node = nodes.get(id);
    const { pkg } = outcome;
    if (outcome.result === 'loaded') {
      nodes.delete(id);
      if (sound.isEnabled()) { sound.tone(660, 'triangle', 0.09, 0, 0.16); sound.tone(990, 'triangle', 0.12, 0.06, 0.16); }
      if (node) {
        node.classList.add('is-ok');
        node.querySelector('.ld-verdict').textContent = '✓';
        // Into the truck: up and towards the middle, shrinking.
        const stage = root.querySelector('[data-ld-stage]');
        const bay = root.querySelector('.ld-bay');
        const dx = stage.clientWidth / 2 - (pkg.x + PACKAGE_W / 2);
        const to = bay?.getBoundingClientRect?.();
        const from = node.getBoundingClientRect?.();
        const dy = to && from ? (to.top + to.height / 2) - (from.top + from.height / 2) : -220;
        node.style.transition = `transform ${LOAD_MS}ms cubic-bezier(.3,0,.2,1), opacity ${LOAD_MS}ms ease-in`;
        node.style.transform = `translate(${pkg.x + dx}px, ${dy}px) scale(.3)`;
        node.style.opacity = '0';
      }
      const count = playing.state.loaded;
      later(() => {
        node?.remove();
        if (game !== playing) return;
        const cargo = root.querySelector('[data-ld-cargo]');
        if (cargo && count <= TRUCK_SLOTS) {
          const crate = cargo.ownerDocument.createElement('span');
          crate.className = 'ld-crate';
          cargo.append(crate);
        }
        const fill = root.querySelector('[data-ld-fill]');
        if (fill) fill.textContent = fillText(count, TRUCK_SLOTS, t);
      }, LOAD_MS);
      floatText(pkg.x, '+1', 'ok');
      say(t('Right. {belt}.', { belt: pkg.belt }));
    } else {
      if (sound.isEnabled()) sound.tone(150, 'sawtooth', 0.22, 0, 0.12);
      if (node) {
        node.classList.add('is-bad');
        node.querySelector('.ld-verdict').innerHTML = `<span><b>✗</b>${esc(t('goes to {belt}', { belt: pkg.belt }))}</span>`;
      }
      floatText(pkg.x, outcome.delta < 0 ? '−1' : '0', 'bad');
      say(t('Wrong. That one goes to {belt}.', { belt: pkg.belt }));
    }
    paintHud();
  }

  function paintHud() {
    if (!game) return;
    const { state } = game;
    const score = root.querySelector('[data-ld-score]');
    if (!score) return;
    score.textContent = String(state.score);
    const clock = root.querySelector('[data-ld-clock]');
    clock.textContent = formatClock(state.remainingMs);
    clock.classList.toggle('is-low', state.remainingMs <= 10000);
    root.querySelector('[data-ld-tally]').textContent = `${state.loaded} / ${state.wrong} / ${state.missed}`;
  }

  function step(stamp) {
    if (!game) return;
    frame = raf(step);
    if (paused) return;
    if (last === null) { last = stamp; return; }
    const elapsed = stamp - last;
    last = stamp;
    const events = game.tick(elapsed);
    for (const pkg of events.spawned) addPackage(pkg);
    for (const pkg of events.left) {
      nodes.get(pkg.id)?.remove();
      nodes.delete(pkg.id);
    }
    for (const pkg of game.state.packages) {
      const node = nodes.get(pkg.id);
      if (node) node.style.transform = `translateX(${pkg.x}px)`;
    }
    paintHud();
    if (events.ended) finish();
  }

  function finish() {
    const result = game.summary();
    const previous = best.get(result.level);
    const beaten = result.score > previous;
    if (beaten) best.set(result.level, result.score);
    stop();
    const name = levelName(result.level);
    root.innerHTML = `
      <div class="ld">
        <p class="ld-eyebrow">${esc(name)} · ${esc(t('One minute at the truck'))}</p>
        <h1 class="ld-title">${esc(t('Truck closed'))}</h1>
        <p class="ld-final"><span>${esc(t('Score'))}</span><strong>${result.score}</strong></p>
        <p class="ld-muted">${esc(beaten
          ? t('A new best for {level}.', { level: name })
          : t('Your best for {level} is {score}.', { level: name, score: previous }))}</p>
        <dl class="ld-stats">
          <div><dt>${esc(t('Truck'))}</dt><dd><span class="ld-chip" style="${esc(beltPaint(result.belt))}">${beltName(result.belt, esc)}</span></dd></div>
          <div><dt>${esc(t('Loaded'))}</dt><dd>${result.loaded}</dd></div>
          <div><dt>${esc(t('Wrong boxes'))}</dt><dd>${result.wrong}</dd></div>
          <div><dt>${esc(t('Missed'))}</dt><dd>${result.missed}</dd></div>
          <div><dt>${esc(t('Accuracy of your taps'))}</dt><dd>${result.accuracy === null ? '—' : `${result.accuracy}%`}</dd></div>
          <div><dt>${esc(t('Truck filled'))}</dt><dd>${result.fill}%</dd></div>
        </dl>
        <div class="ld-two">
          <button type="button" class="ld-btn is-primary" data-ld-again>${esc(t('Play again'))}</button>
          <button type="button" class="ld-btn" data-ld-back>${esc(t('Change level'))}</button>
        </div>
      </div>`;
    root.querySelector('[data-ld-again]').addEventListener('click', () => start(result.level));
    root.querySelector('[data-ld-back]').addEventListener('click', showLevels);
  }

  // A phone turned on its side changes where the belt ends.
  const onResize = () => {
    const stage = root.querySelector('[data-ld-stage]');
    if (game && stage) game.setLaneWidth(stage.clientWidth);
  };
  win?.addEventListener?.('resize', onResize);

  showLevels();

  return {
    showLevels,
    start,
    // For the page: is a minute running right now?
    isLive: () => game !== null,
    unmount() {
      stop();
      win?.removeEventListener?.('resize', onResize);
      root.innerHTML = '';
    },
  };
}
