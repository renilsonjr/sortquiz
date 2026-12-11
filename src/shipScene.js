// The moving pictures of a quiz (#625), from the mockup the owner approved
// on 2026-12-11: the box that carries the label in, the belt the answer
// rides on, and the truck at the end. Drawings and motion only; nothing
// here decides anything, and with reduced motion it all stands still.
import { packageArt } from './packages.js';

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
