// The thumb's second press (#632). On phones up to about 680 px tall, Next
// (and Start, and Finish) sits where the next screen's answers or tab bar
// will be drawn. A double press 300-600 ms apart must never land on them:
// it answered the next question unseen, skipped the result, or started two
// attempts. Only real taps and clicks are dropped (event.detail > 0);
// keyboard presses and clicks made by code always go through.

// What a press meant for Next / Start can land on once the screen changes.
export const AFTER_NEXT = '.belts button, .wq-answers button, .wq-burst, .ship-truck, [data-nav]';
export const NEXT = '#rq-next, #ranked-start';

export const WINDOW_MS = 650;      // after a Next press, presses on AFTER_NEXT are dropped
export const NAV_WINDOW_MS = 1200; // the tab bar, after Finish
export const SHOWN_MS = 350;       // a screen that arrives late: its first presses are dropped
export const BORN_MS = 400;        // Next itself, right after it appears

export function createGuard() {
  return { after: 0, shown: 0 };
}

// What to do with one real press. `target` says what it landed on:
// 'next' (with `bornAt`, when that Next was drawn), 'nav', 'answer' or 'other'.
export function decide(guard, target, now, bornAt = 0) {
  if (target === 'next') {
    if (now - bornAt < BORN_MS) return 'drop';
    guard.after = now;
    guard.shown = 0;
    return 'pass';
  }
  if (target === 'other' || !guard.after) return 'pass';
  if (now - guard.after < (target === 'nav' ? NAV_WINDOW_MS : WINDOW_MS)) return 'drop';
  if (guard.shown > guard.after && guard.shown - guard.after < 3000 && now - guard.shown < SHOWN_MS) return 'drop';
  return 'pass';
}

// The next screen's targets appeared (on a slow server, later than Next).
export function noteShown(guard, now) {
  if (guard.after) guard.shown = now;
}

export function installPressGuard(doc = document) {
  if (doc.__pressGuard) return;
  const guard = createGuard();
  doc.__pressGuard = guard;
  new MutationObserver((records) => {
    if (!guard.after) return;
    for (const r of records) for (const n of r.addedNodes) {
      if (n.nodeType === 1 && (n.matches(AFTER_NEXT) || n.querySelector(AFTER_NEXT))) { noteShown(guard, performance.now()); return; }
    }
  }).observe(doc.documentElement, { childList: true, subtree: true });
  doc.addEventListener('click', (event) => {
    if (!event.isTrusted || !(event.detail > 0)) return;
    const el = event.target && event.target.nodeType === 1 ? event.target : null;
    if (!el) return;
    const next = el.closest(NEXT);
    const target = next ? 'next' : el.closest('[data-nav]') ? 'nav' : el.closest(AFTER_NEXT) ? 'answer' : 'other';
    if (decide(guard, target, performance.now(), next ? +next.dataset.born || 0 : 0) === 'drop') {
      event.preventDefault();
      event.stopImmediatePropagation();
    }
  }, true);
}
