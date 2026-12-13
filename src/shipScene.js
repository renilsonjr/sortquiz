// The moving pictures of a quiz (#625), from the mockup the owner approved
// on 2026-12-11: the box that carries the label in, the belt the answer
// rides on, and the truck at the end. Drawings and motion only; nothing
// here decides anything, and with reduced motion it all stands still.
import { packageArt } from './packages.js';
import { conveyor, onCell, truck } from './art.js';

const calm = () => globalThis.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches === true;

// A question on the conveyor. `bare` is for what is already a whole package
// (a box, a bag, a torn label): it rides without a box around it.
export function shipStage(html, { bare = false } = {}) {
  return `<div class="ship-stage"><div class="ship-parcel${bare ? ' bare' : ''}">${html}</div><div class="ship-roll" aria-hidden="true"></div></div>`;
}

// The package goes to the belt that was tapped. It says nothing about
// whether that was right: the answer is not known yet.
export function shipTo(view, button) {
  const parcel = view.querySelector('.ship-parcel');
  if (!parcel?.getBoundingClientRect || !button?.getBoundingClientRect || calm()) return;
  // where it lies, not where a tap during the ride in happened to catch it
  parcel.style.animation = 'none';
  const from = parcel.getBoundingClientRect();
  const to = button.getBoundingClientRect();
  parcel.style.setProperty('--dx', `${to.left + to.width / 2 - from.left - from.width / 2}px`);
  parcel.style.setProperty('--dy', `${to.top + to.height / 2 - from.top - from.height / 2}px`);
  parcel.classList.add('go');
}

const STRIPS = 10;
function strips() {
  return Array.from({ length: STRIPS }, (_, i) => {
    const angle = Math.PI * (1 + i / (STRIPS - 1));
    const color = ['#f4bd38', '#6cd39a', '#fffdf8'][i % 3];
    return `<i class="ship-strip" style="background:${color};--x:${Math.round(Math.cos(angle) * 130)}px;--y:${Math.round(Math.sin(angle) * 70 + 6)}px;--r:${i * 50}deg"></i>`;
  }).join('');
}

// The answer: the package on the right belt. After a wrong choice it hops
// over from the belt that was chosen. `stamp` is what it was worth, when it
// was worth anything. The belt is also said in words under the picture.
export function answerScene({ belt, chosen = null, right, pkg = null, stamp = '' }, { esc, beltPaint, beltName }) {
  const missed = !right && chosen && chosen !== belt;
  const lane = (name, kind) => `<div class="ship-lane ${kind}" data-belt="${esc(name)}" style="${esc(beltPaint(name))}"><b>${beltName(name, esc)}</b></div>`;
  return `<div class="ship-show">
      <div aria-hidden="true">${missed ? lane(chosen, 'wrong') : ''}${lane(belt, 'main')}${right ? strips() : ''}
      <div class="ship-thing${missed ? ' hop' : ''}">${packageArt(pkg)}</div></div>
      ${stamp ? `<span class="ship-stamp">${esc(stamp)}</span>` : ''}
    </div>`;
}

// The truck. One space per question: a right answer is a box aboard, with
// its belt's colour for tape; anything else is an empty space. `load` holds
// { ok, label, color } by question. With `tap` each space is a button.
export function truckMarkup(load, { esc, tap = false }) {
  const small = load.length > 15;
  const cells = load.map((one, i) => {
    const look = `class="ship-cell${one.ok ? '' : ' miss'}${one.star ? ' star' : ''}" style="--i:${small ? i / 3 : i};--c:${esc(one.color ?? 'transparent')}"`;
    const face = `<i aria-hidden="true"><b>${one.ok ? (one.star ? '★' : '✓') : '×'}</b></i>`;
    return tap
      ? `<button type="button" ${look} data-cell="${i}" aria-pressed="false" aria-label="${esc(one.label)}">${face}</button>`
      : `<span ${look}>${face}</span>`;
  }).join('');
  return `<div class="ship-truck${small ? ' small' : ''}"${tap ? '' : ' aria-hidden="true"'}><div class="ship-trailer">${cells}</div><div class="ship-cab"></div><i class="ship-wheel" style="left:24px"></i><i class="ship-wheel" style="left:66px"></i><i class="ship-wheel" style="right:13px"></i></div>`;
}

// Tapping a box says what it was, in the line under the truck.
export function wireTruck(view, details, line) {
  const cells = [...view.querySelectorAll('.ship-cell[data-cell]')];
  cells.forEach((cell) => cell.addEventListener('click', () => {
    cells.forEach((other) => other.setAttribute('aria-pressed', String(other === cell)));
    line.textContent = details[Number(cell.dataset.cell)];
  }));
}

// A figure that counts up from zero to what it already says.
export function countUp(node, value, format) {
  if (!node || calm() || !globalThis.requestAnimationFrame) return;
  const started = globalThis.performance.now();
  const step = (now) => {
    if (!node.isConnected) return;
    const p = Math.min(1, Math.max(0, (now - started) / 900));
    node.textContent = format(p === 1 ? value : Math.round(value * (1 - (1 - p) ** 3)));
    if (p < 1) globalThis.requestAnimationFrame(step);
  };
  globalThis.requestAnimationFrame(step);
}

// ---------------------------------------------------------------------------
// #633: One screen, never a cut. The Quiz Cup draws the question and its answer
// in the same frame: the parcel stays where it is, and only what is under the
// thumb changes. Practice still uses the functions above.

const ROLL = `<div class="ship-roll" aria-hidden="true">${conveyor({ width: 320 })}</div>`;

// The parcel on the conveyor. A label (or a card of words) lies on a
// cardboard box as tall as the stage, so every label question has the same
// outline; `bare` is for what is already a whole package. `stamp` is the
// belt, stamped on once the answer is known. `kind` only places the stamp.
// `run` is the right belt laid over the rollers once the answer is known
// (beltRun): the parcel ends up standing on its belt.
export function stage(html, { bare = false, gold = false, kind = 'label', stamp = '', run = '' } = {}) {
  return `<div class="ship-stage"><div class="ship-parcel ${bare ? 'bare' : 'art-parcel'}${gold ? ' gold' : ''} kind-${kind}">${html}${stamp}</div>${run ? ROLL.replace('</div>', `${run}</div>`) : ROLL}</div>`;
}
export function beltRun(belt, { esc, beltPaint, beltName }) {
  return `<span class="s2-run" aria-hidden="true"><i class="s2-run-belt" data-belt="${esc(belt)}" style="${esc(beltPaint(belt))}"><b>${beltName(belt, esc)}</b></i></span>`;
}

// The belt, stamped on the parcel. It is painted the way the player's Color
// vision setting paints a belt, and says its name.
export function beltStamp(belt, word, { esc, beltPaint, beltName }) {
  return `<div class="s2-stamp" data-belt="${esc(belt)}" style="${esc(beltPaint(belt))}" aria-hidden="true"><small>${esc(word)}</small><b>${beltName(belt, esc)}</b></div>`;
}

// The wait between two questions: the answered parcel leaves, an empty box
// rides in, and the four answers are four blank places. Nothing here can be
// read or tapped as a question; the real one is drawn over it, in the same
// places, the moment it arrives. `leaving` is the old parcel's own markup.
export function waitStage({ leaving = '', gold = false, card = '' } = {}) {
  return `<div class="ship-stage"><div class="s2-lane">${leaving ? `<div class="s2-leave" aria-hidden="true">${leaving}</div>` : ''}<div class="s2-empty art-parcel${gold ? ' gold' : ''}">${card}</div></div>${ROLL}</div>`;
}
export const blankAnswers = () => `<div class="belts s2-blanks" aria-hidden="true">${'<i></i>'.repeat(4)}</div>`;

// The truck's spaces so far, from the attempt's tally (#633). `at` is the
// question on screen ('bonus' for the bonus, which rides last, with a star:
// it is not one of the nine). `colorOf(belt)` is the tape a right box wears.
export function loadCells(tally, at, colorOf = () => '') {
  const cells = Array.from({ length: tally.total }, (_, i) => {
    const one = tally.load?.[i];
    if (one) return { state: one.ok ? 'ok' : 'miss', color: one.ok ? colorOf(one.belt) : '' };
    return { state: i === at ? 'now' : i < at ? 'done' : '' };
  });
  if (tally.bonusAfter) cells.push({ star: true, state: tally.bonus ? (tally.bonus.ok ? 'ok' : 'miss') : at === 'bonus' ? 'now' : '' });
  return cells;
}

// "Perfect" and the seal only for a full load: every question right, and the
// bonus right too when the attempt had one (#633).
export function perfectLoad(tally) {
  return tally.correctCount === tally.total && (!tally.bonusAfter || Boolean(tally.bonus?.ok));
}

// The progress row, as the truck being loaded: one small space per question.
// A right answer is a box with its belt's tape and a tick, a miss an empty
// space with a cross, the bonus a star at the end. `cells` holds
// { state: 'ok' | 'miss' | 'now' | '', color } and `fresh` is the one that
// has just been decided (it drops in). `said` is the row in words.
export function loadRow(cells, { esc, fresh = -1, said = '' }) {
  const one = (cell, i) => `<i class="${cell.state}${cell.star ? ' star' : ''}${i === fresh ? ' in' : ''}"${cell.color ? ` style="--c:${esc(cell.color)}"` : ''}><b>${cell.star ? '★' : cell.state === 'ok' ? '✓' : cell.state === 'miss' ? '×' : ''}</b></i>`;
  return `<div class="s2-load" role="img" aria-label="${esc(said)}"><div class="s2-hold">${cells.map(one).join('')}</div><svg class="s2-cab" viewBox="0 0 30 36" aria-hidden="true"><path d="M0 4h13q4 0 5.6 3.6L23 17q1 2 3 2.6 4 1.2 4 5.4v7H0Z" fill="var(--art-truck-2,#86502a)"/><path d="M4 8h8.4q2.2 0 3 2l3 6.6q.8 2-1.4 2H4Z" fill="var(--art-glass-1,#fff9ea)" opacity=".92"/><path d="M0 27h30" stroke="var(--art-gold-2,#f6bd38)" stroke-width="2"/><circle cx="17" cy="32" r="4" fill="var(--art-metal-3,#15100d)"/><circle cx="17" cy="32" r="1.6" fill="var(--art-copper-2,#c98a5e)"/></svg></div>`;
}

// The truck on the result, drawn properly (src/art.js). `load` holds
// { ok, label, color, star } by question; every space is a button.
export function truckArt(load, { esc }) {
  return `<div class="ship-truck s2-truck">${truck({ cells: load.map((one) => ({ ok: one.ok, star: one.star, tape: one.color, label: one.label })), tap: true })}</div>`;
}

// Tapping a box opens that question again: `show(index)` returns its markup.
export function wireTruckArt(view, show, panel) {
  const root = view.querySelector('.s2-truck');
  if (!root) return;
  onCell(root, (index, cell) => {
    root.querySelectorAll('.art-cell').forEach((other) => other.setAttribute('aria-pressed', String(other === cell)));
    panel.innerHTML = show(index);
  });
}
