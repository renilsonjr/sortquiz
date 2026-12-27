// Versus -- the reactions two players send each other (#672). A row of six
// under the tug bar; the one that is sent jumps out over the screen for about
// two seconds. It changes no score and no clock, it never takes a tap, and
// while somebody is answering it keeps off the clock, the package and the
// belts.
import { reactionArt } from './reactionArt.js';

// In the server's words (backend/versus/match.py), with the name a screen
// reader hears.
export const REACTIONS = [
  ['clap', 'Clap'], ['fire', 'On fire'], ['laugh', 'Laugh'],
  ['wow', 'Wow'], ['strong', 'Strong'], ['good_game', 'Good game'],
];
export const REACTION_LIMIT = 20;
// The server takes one every two seconds. The row rests a little longer, so
// a slow request never makes the next tap arrive too early.
export const REACTION_REST_MS = 2400;
// The server takes them for a minute after the result; the screen stops a
// little before it.
export const REACTION_AFTER_MS = 57000;
export const REACTION_RESULT_POLL_MS = 2000;
export const REACTION_PREF_KEY = 'sortTest.duelReactions.v1';

const LIFE_MS = 2400;
const STILL_MS = 2000;

// How each one moves: [time, across, down, turn, wide, tall], where across and
// down go from 0 to 1 inside the space it may use.
const PATHS = [
  [[.16, .3, 1, -8, 1, 1], [.27, .38, .35, 6, .94, 1.08], [.38, .46, 1, -6, 1.1, .88], [.49, .54, .3, 8, .94, 1.08], [.6, .62, 1, -8, 1.1, .88], [.72, .7, .35, 6, .94, 1.08], [.86, .75, .9, 0, 1, 1]],
  [[.2, .2, 1, -10, .9, .9], [.36, .7, .75, 12, 1, 1], [.52, .25, .5, -12, 1.05, 1.05], [.68, .65, .25, 8, 1.12, 1.12], [.86, .5, 0, 0, 1.15, 1.15]],
  [[.18, .1, .7, -18, 1, 1], [.28, .2, .55, 16, 1.05, .95], [.38, .3, .75, -18, .95, 1.05], [.48, .45, .55, 18, 1.05, .95], [.7, .8, .85, 380, 1, 1], [.86, .85, .8, 350, 1, 1]],
  [[.14, .5, .6, 0, .5, .5], [.24, .5, .35, 0, 1.22, 1.22], [.3, .47, .4, -5, 1.1, 1.1], [.36, .53, .4, 5, 1.12, 1.12], [.42, .47, .4, -5, 1.1, 1.1], [.48, .53, .4, 5, 1.12, 1.12], [.56, .5, .4, 0, 1.1, 1.1], [.86, .5, .5, 0, 1.1, 1.1]],
  [[.16, .5, -.25, 0, .9, 1.15], [.25, .5, 1, 0, 1.3, .7], [.33, .5, .75, 0, .95, 1.1], [.4, .5, 1, 0, 1.08, .94], [.55, .5, 1, -7, 1.1, 1.1], [.7, .5, 1, 7, 1.14, 1.14], [.86, .5, 1, 0, 1.18, 1.18]],
  [[.16, .5, .6, 0, 1, 1], [.25, .5, .6, 0, 1.18, .88], [.34, .5, .4, 0, .96, 1.08], [.5, .5, .6, -5, 1, 1], [.68, .5, .35, 5, 1.05, 1.05], [.86, .5, .5, 0, 1, 1]],
];

// The confetti of each one, and how many pieces: stars, flames, tears,
// exclamation marks, lightning, paper.
const INK = 'stroke="#4a2a10" stroke-width="1.8" stroke-linejoin="round"';
const BITS = [
  [`<path d="M12 1l3 8 8 3-8 3-3 8-3-8-8-3 8-3z" fill="#ffd34d" ${INK}/>`, 7],
  [`<path d="M12 1c1 5 8 8 8 14a8 8 0 0 1-16 0c0-4 3-5 3-9 2 1 3 3 3 5 2-2 3-6 2-10z" fill="#ff7a1f" ${INK}/><path d="M12 13c1 2 3 3 3 5a3 3 0 0 1-6 0c0-2 2-3 3-5z" fill="#ffe27a"/>`, 9],
  [`<path d="M12 2c4 6 7 9 7 13a7 7 0 0 1-14 0c0-4 3-7 7-13z" fill="#5fb0ff" ${INK}/><path d="M9 15c0 2 1 3 2 3" stroke="#fff" stroke-width="1.8" stroke-linecap="round" fill="none"/>`, 10],
  [`<path d="M8 2h8l-2 13h-4z" fill="#ff5a4a" ${INK}/><circle cx="12" cy="20" r="2.8" fill="#ff5a4a" ${INK}/>`, 6],
  [`<path d="M13 1 4 14h6l-2 9 11-14h-7z" fill="#ffc247" ${INK}/>`, 7],
  [`<path d="M3 5l8 2-2 7-8-3z" fill="#8453dd" ${INK}/><path d="M15 9l7-3 1 7-6 2z" fill="#ffc247" ${INK}/><path d="M9 17l6-1 1 5-7 2z" fill="#3fb489" ${INK}/>`, 10],
];

// The space a character may use, from the boxes of what is on the screen.
// Each number is a pixel of the window. Pure, so a test can hold it to its
// promise: never the clock, the package or a belt while somebody answers,
// and never the right belt after the answer.
export function flightZone({ place, width, height, row, package: pkg, leave, stats, stage, review }) {
  const top = row?.bottom ?? 180;
  if (place === 'question' || place === 'handler') {
    // Between the row and the package, and to the left of Leave and the
    // clock. In a Handler round that is the Score tile, whose number the bar
    // above already says. The countdown before it has neither tile nor stage.
    const end = (place === 'question' ? pkg?.top : stage?.top) ?? top + 110;
    const size = Math.max(40, Math.min(104, end - top - 6));
    const right = place === 'question' ? (leave ? leave.left - 8 : width * .55) : (stats ? stats.left - 4 : width * .4);
    return { busy: true, size, x0: 14, x1: Math.max(14, right - size), y0: top + 1, y1: Math.max(top + 1, end - size - 3) };
  }
  if (place === 'review' && review) {
    const end = review.top - 16;
    const size = Math.max(60, Math.min(150, (end - top - 4) * .62));
    return { busy: false, size, x0: 16, x1: Math.max(16, Math.min(width - 16, 560) - size), y0: top + 4, y1: Math.max(top + 4, end - size) };
  }
  const size = Math.min(190, width * .46);
  const y0 = place === 'result' ? 90 : Math.min(top + 10, height * .35);
  return { busy: false, size, x0: 16, x1: width - size - 16, y0, y1: Math.max(y0, height - size - (place === 'result' ? 70 : 20)) };
}

export function createReactions({ t, esc, client, storage = readStorage() }) {
  // What this phone knows of each duel: the other player's count when it was
  // last looked at, how many of its own were sent, and when a result closes.
  const duels = new Map();
  let now = null;        // { view, id, opponent } of the duel screen on the page
  let restUntil = 0;
  let restTimer = null;
  const air = { you: null, opponent: null };

  const shown = () => { try { return storage?.getItem(REACTION_PREF_KEY) !== 'off'; } catch { return true; } };
  const live = () => Boolean(now?.view.isConnected);
  const duel = id => {
    if (!duels.has(id)) duels.set(id, { seen: null, sent: 0, until: null, closed: false });
    return duels.get(id);
  };

  // ------------------------------------------------------------- the row

  function open(view, state) {
    // A character launched over an answered question must not cross into the
    // next one. One that had only just left starts again, in the space the
    // new screen allows.
    const cut = ['you', 'opponent'].map(who => [who, air[who]]).filter(([, one]) => one && Date.now() - one.at < 1000);
    clearAir();
    now = { view, id: state.id, opponent: state.opponent.username };
    const known = duel(state.id);
    known.sent = Math.max(known.sent, state.you.reactions ?? 0);
    drawSwitch();
    drawRow();
    for (const [who, one] of cut) if (one.id === state.id) launch(who, one.index);
    take(state);
  }

  function drawRow() {
    const box = now?.view.querySelector('[data-vs-reactions]');
    if (!box) return;
    const screen = box.closest('.screen-versus');
    const on = shown();
    screen.classList.toggle('has-reactions', on);
    if (!on) { box.innerHTML = ''; return; }
    const known = duel(now.id);
    const over = known.closed
      ? t('Reactions are closed.')
      : known.sent >= REACTION_LIMIT && Date.now() >= restUntil ? t('No more reactions in this duel.') : null;
    box.innerHTML = `${over
      ? `<p class="vs-reactions-out">${esc(over)}</p>`
      : `<div class="vs-reactions" role="group" aria-label="${esc(t('Send a reaction'))}">${REACTIONS.map(([key, name], index) =>
        `<button type="button" data-reaction="${key}" aria-label="${esc(t(name))}">${reactionArt(index)}</button>`).join('')}</div>`}
      <p class="sr-only" role="status" data-reaction-say></p>`;
    box.querySelectorAll('[data-reaction]').forEach((button, index) => button.addEventListener('click', () => send(index, button)));
    if (Date.now() < restUntil) rest();
  }

  function rest() {
    const row = now?.view.querySelector('.vs-reactions');
    row?.classList.add('is-resting');
    row?.querySelectorAll('button').forEach(button => button.setAttribute('aria-disabled', 'true'));
    if (restTimer) clearTimeout(restTimer);
    restTimer = setTimeout(() => {
      restTimer = null;
      if (!live()) return;
      if (duel(now.id).sent >= REACTION_LIMIT) { drawRow(); return; }
      const resting = now.view.querySelector('.vs-reactions');
      resting?.classList.remove('is-resting');
      resting?.querySelectorAll('button').forEach(button => {
        button.classList.remove('is-sent');
        button.removeAttribute('aria-disabled');
      });
    }, Math.max(0, restUntil - Date.now()));
  }

  async function send(index, button) {
    const known = duel(now.id);
    if (Date.now() < restUntil || known.closed || known.sent >= REACTION_LIMIT) return;
    restUntil = Date.now() + REACTION_REST_MS;
    known.sent += 1;
    button.classList.add('is-sent');
    rest();
    launch('you', index);
    say(t('You sent: {reaction}', { reaction: t(REACTIONS[index][1]) }));
    // Sent on its own, and never waited for: an answer or a score report
    // leaves the phone exactly when it did before.
    const answer = await client.react(now.id, REACTIONS[index][0]);
    if (answer.ok) known.sent = Math.max(known.sent, answer.data.you.reactions);
    else known.sent -= 1;
  }

  // What the poll brought. A first look at a duel only learns the count, so
  // a page opened again does not play an old reaction.
  function take(state) {
    if (!live() || state.id !== now.id) return;
    const known = duel(state.id);
    known.sent = Math.max(known.sent, state.you.reactions ?? 0);
    const count = state.opponent.reactions ?? 0;
    if (known.seen === null) { known.seen = count; return; }
    if (count <= known.seen) return;
    known.seen = count;
    const index = REACTIONS.findIndex(([key]) => key === state.opponent.reaction);
    if (index < 0 || !shown()) return;
    launch('opponent', index);
    say(t('{name} sent: {reaction}', { name: now.opponent, reaction: t(REACTIONS[index][1]) }));
  }

  function say(text) {
    const node = now?.view.querySelector('[data-reaction-say]');
    if (node) node.textContent = text;
  }

  // The minute after the result, counted from the first time it was shown.
  function resultUntil(id) {
    const known = duel(id);
    known.until ??= Date.now() + REACTION_AFTER_MS;
    return known.until;
  }
  function close() {
    if (!now) return;
    duel(now.id).closed = true;
    if (live()) drawRow();
  }

  // ---------------------------------------------------- hiding them here

  // A row in the menu at the top, beside sound and theme, and only while a
  // duel is on the page. It changes the row in place: drawing the screen
  // again would start a Handler round over.
  function drawSwitch() {
    const panel = now.view.querySelector('#top-quick-panel');
    if (!panel || panel.querySelector('[data-reactions-toggle]')) return;
    panel.insertAdjacentHTML('beforeend', `<div class="lab-quick-row"><span>${esc(t('Duel reactions'))}</span><button type="button" class="lab-theme-btn" data-reactions-toggle aria-label="${esc(t('Duel reactions'))}"></button></div>`);
    const button = panel.querySelector('[data-reactions-toggle]');
    const paint = () => {
      const on = shown();
      button.setAttribute('aria-pressed', String(on));
      button.innerHTML = `<span class="lab-btn-ic" aria-hidden="true"><svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M8.5 14.5a4.2 4.2 0 0 0 7 0M9 9.6v.1M15 9.6v.1"/>${on ? '' : '<path d="M4 4l16 16"/>'}</svg></span>`;
    };
    paint();
    button.addEventListener('click', () => {
      try { storage?.setItem(REACTION_PREF_KEY, shown() ? 'off' : 'on'); } catch { /* private mode: they stay as they are */ }
      if (!shown()) clearAir();
      paint();
      drawRow();
    });
  }

  // ---------------------------------------------------------- in the air

  function clearAir(who = null) {
    for (const side of who ? [who] : ['you', 'opponent']) {
      air[side]?.nodes.forEach(node => node.remove());
      if (air[side]) clearInterval(air[side].watch);
      air[side] = null;
    }
  }

  function measure(view) {
    const box = selector => view.querySelector(selector)?.getBoundingClientRect() ?? null;
    const review = view.querySelector('#vs-review');
    const place = view.querySelector('.vs-finals') ? 'result'
      : view.querySelector('[data-handler-root]') ? 'handler'
        : !view.querySelector('#vs-question') ? 'waiting'
          : review && !review.hidden ? 'review' : 'question';
    return flightZone({
      place,
      width: globalThis.innerWidth,
      height: globalThis.innerHeight,
      row: box('[data-vs-reactions]'),
      package: box('#vs-question .rq-label .sl') ?? box('#vs-question > *'),
      leave: box('.rq-quit'),
      stats: box('.hd-strip > div:nth-child(2)'),
      stage: box('.hd-stage'),
      review: box('#vs-review'),
    });
  }

  function piece(className, size, html, side) {
    const node = document.createElement('div');
    node.className = className;
    node.setAttribute('aria-hidden', 'true');
    node.style.width = node.style.height = `${size}px`;
    node.innerHTML = html;
    document.body.append(node);
    side.nodes.push(node);
    return node;
  }

  function launch(who, index) {
    if (!live()) return;
    const faces = now.view.querySelectorAll('.vs-face');
    const from = faces[who === 'you' ? 0 : faces.length - 1]?.getBoundingClientRect();
    if (!from) return;
    clearAir(who);
    const view = now.view;
    const zone = measure(view);
    const { size, busy } = zone;
    const side = { index, id: now.id, at: Date.now(), nodes: [], watch: null };
    air[who] = side;
    // It goes when its screen goes, whatever way out was taken.
    side.watch = setInterval(() => { if (!view.isConnected && air[who] === side) clearAir(who); }, 100);
    const name = who === 'you' ? t('You') : now.opponent;
    const node = piece('vs-fly', size, `${reactionArt(index)}${busy ? '' : `<span class="vs-fly-who">${esc(name)}</span>`}`, side);
    const done = () => { if (air[who] === side) clearAir(who); };

    // Each player has a side, the left for you and the right for the other,
    // and a height too where there is room: two at once do not hide each
    // other.
    const mine = who === 'you';
    const wide = zone.x1 - zone.x0;
    const tall = zone.y1 - zone.y0;
    const across = v => zone.x0 + wide * (busy ? (mine ? v * .12 : .88 + v * .12) : (mine ? v * .6 : .4 + v * .6));
    const down = v => (busy
      ? Math.max(zone.y0 - 8, zone.y0 + tall * v)
      : Math.max(60, zone.y0 + (mine ? tall * (.55 + v * .45) : tall * v * .45)));
    const at = (x, y, turn, sx, sy) => `translate(${x}px, ${y}px) rotate(${turn}deg) scale(${sx}, ${sy})`;
    if (globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches || typeof node.animate !== 'function') {
      node.style.transform = at(across(.5), down(.5), 0, 1, 1);
      setTimeout(done, STILL_MS);
      return;
    }
    const soft = v => 1 + (v - 1) * (busy ? .45 : 1);
    const path = PATHS[index];
    const last = path[path.length - 1];
    const flight = node.animate([
      { offset: 0, opacity: .6, easing: 'cubic-bezier(.2, .7, .3, 1)', transform: at(from.left + from.width / 2 - size / 2, from.top + from.height / 2 - size / 2, 0, .15, .15) },
      ...path.map(([time, x, y, turn, sx, sy]) => ({
        offset: time, opacity: 1, easing: 'ease-in-out',
        transform: at(across(x), down(y), busy && Math.abs(turn) < 90 ? turn * .6 : turn, soft(sx), soft(sy)),
      })),
      { offset: 1, opacity: 0, transform: at(across(last[1]), down(last[2]) - (busy ? 10 : 60), Math.abs(last[3]) > 90 ? 360 : 0, busy ? .5 : 1.25, busy ? .5 : 1.25) },
    ], { duration: LIFE_MS, fill: 'both' });
    flight.finished.then(done, () => {});
    // No confetti while somebody is answering.
    if (!busy) for (const time of [.3, .62]) setTimeout(() => { if (air[who] === side) confetti(node, index, size, time, side); }, LIFE_MS * time);
  }

  function confetti(node, index, size, time, side) {
    const box = node.getBoundingClientRect();
    const x = box.left + box.width / 2;
    const y = box.top + box.height / 2;
    const [shape, count] = BITS[index];
    for (let i = 0; i < count; i += 1) {
      const wide = 16 + (i * 7) % 15;
      const angle = (i / count) * Math.PI * 2 + time * 3;
      const far = size * (.62 + (i % 3) * .17);
      const toX = x + Math.cos(angle) * far - wide / 2;
      const toY = y + Math.sin(angle) * far - wide / 2;
      const turn = i % 2 ? 70 : -70;
      const bit = piece('vs-bit', wide, `<svg viewBox="0 0 24 24" focusable="false">${shape}</svg>`, side);
      bit.animate([
        { offset: 0, opacity: 1, easing: 'cubic-bezier(.1, .8, .3, 1)', transform: `translate(${x - wide / 2}px, ${y - wide / 2}px) scale(.2)` },
        { offset: .45, opacity: 1, easing: 'ease-in', transform: `translate(${toX}px, ${toY}px) scale(1.15) rotate(${turn}deg)` },
        { offset: 1, opacity: 0, transform: `translate(${toX}px, ${toY + (index === 1 ? -70 : 60)}px) scale(.7) rotate(${turn * 2}deg)` },
      ], { duration: 900, fill: 'both' });
    }
  }

  return { open, take, close, resultUntil };
}

function readStorage() {
  try { return typeof localStorage === 'undefined' ? null : localStorage; } catch { return null; }
}
