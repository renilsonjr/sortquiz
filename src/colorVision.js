// Color vision (#532): how a player sees color, and how each belt is drawn
// so it stays readable for them.
//
// The app answers with belt colors, and there are 12 belts. No palette of
// 12 colors can be told apart by color alone by a colorblind player, so
// color is half of the answer: each belt also has a pattern of its own, the
// same one in every setting. Belts that share a pattern are far apart in
// shade. Belt names never change: GOLD is still GOLD.
//
// The shades were checked belt by belt in a color vision simulation
// (tests/color-vision.test.mjs keeps the check); the owner approved them
// on 2026-12-02. The setting is kept on the device, like the theme and the
// language: no account needed, and a new phone starts on Standard.
import { BELT_STYLE } from './belts.js';

const KEY = 'sortTest.colorVision.v1';

// In the order the setting lists them.
export const COLOR_VISION_MODES = ['standard', 'redgreen', 'blueyellow', 'nocolor'];

// One pattern per belt, in every setting but Standard.
export const BELT_PATTERN = {
  YELLOW: 'solid', BLUE: 'solid', BLACK: 'solid',
  GOLD: 'dots', PINK: 'dots',
  ORANGE: 'stripes', PURPLE: 'stripes',
  RED: 'bars', BROWN: 'bars',
  GREEN: 'cross',
  GREY: 'rows',
  CHECK: 'check',
};

const DARK = '#14100a';
const LIGHT = '#ffffff';

// The shade of each belt in each setting, with the ink that reads on it.
export const BELT_PALETTES = {
  redgreen: {
    GOLD: { bg: '#c79a00', fg: DARK }, BLUE: { bg: '#0b5fb8', fg: LIGHT }, ORANGE: { bg: '#eda23c', fg: DARK },
    BROWN: { bg: '#3b2616', fg: LIGHT }, YELLOW: { bg: '#f7e04b', fg: DARK }, GREEN: { bg: '#0a7f72', fg: LIGHT },
    PINK: { bg: '#7d2460', fg: LIGHT }, RED: { bg: '#c8452c', fg: LIGHT }, PURPLE: { bg: '#3d2378', fg: LIGHT },
    BLACK: { bg: '#000000', fg: LIGHT }, GREY: { bg: '#6d6d6d', fg: LIGHT }, CHECK: { bg: '#4a4a4a', fg: LIGHT },
  },
  blueyellow: {
    GOLD: { bg: '#cf9a12', fg: DARK }, BLUE: { bg: '#12509e', fg: LIGHT }, ORANGE: { bg: '#ee7f2d', fg: DARK },
    BROWN: { bg: '#3f2617', fg: LIGHT }, YELLOW: { bg: '#f4d21f', fg: DARK }, GREEN: { bg: '#0f6b34', fg: LIGHT },
    PINK: { bg: '#8a1f55', fg: LIGHT }, RED: { bg: '#c42525', fg: LIGHT }, PURPLE: { bg: '#4a2273', fg: LIGHT },
    BLACK: { bg: '#000000', fg: LIGHT }, GREY: { bg: '#6d6d6d', fg: LIGHT }, CHECK: { bg: '#4a4a4a', fg: LIGHT },
  },
  nocolor: {
    GOLD: { bg: '#b9b9b9', fg: DARK }, BLUE: { bg: '#6e6e6e', fg: LIGHT }, ORANGE: { bg: '#d0d0d0', fg: DARK },
    BROWN: { bg: '#3a3a3a', fg: LIGHT }, YELLOW: { bg: '#f2f2f2', fg: DARK }, GREEN: { bg: '#8c8c8c', fg: DARK },
    PINK: { bg: '#4f4f4f', fg: LIGHT }, RED: { bg: '#9a9a9a', fg: DARK }, PURPLE: { bg: '#3f3f3f', fg: LIGHT },
    BLACK: { bg: '#000000', fg: LIGHT }, GREY: { bg: '#6d6d6d', fg: LIGHT }, CHECK: { bg: '#4a4a4a', fg: LIGHT },
  },
};

export function normalizeColorVision(mode) {
  return COLOR_VISION_MODES.includes(mode) ? mode : 'standard';
}

export function currentColorVision(storage = globalThis.localStorage) {
  try { return normalizeColorVision(storage?.getItem(KEY)); } catch { return 'standard'; }
}

// Saves the choice and marks <html>, so the stylesheet can follow it too.
export function setColorVision(mode, { storage = globalThis.localStorage, root = globalThis.document?.documentElement } = {}) {
  const next = normalizeColorVision(mode);
  try { storage?.setItem(KEY, next); } catch { /* private mode: lasts for this visit */ }
  if (root && typeof root.setAttribute === 'function') root.setAttribute('data-color-vision', next);
  return next;
}

// The pattern, drawn in the belt's own ink so it shows on a light belt and
// on a dark one alike.
function patternImage(kind, fg) {
  const ink = fg === LIGHT ? 'rgba(255,255,255,0.34)' : 'rgba(0,0,0,0.34)';
  if (kind === 'stripes') return `repeating-linear-gradient(45deg, ${ink} 0 6px, transparent 6px 14px)`;
  if (kind === 'dots') return `radial-gradient(${ink} 2.6px, transparent 3.2px)`;
  if (kind === 'bars') return `repeating-linear-gradient(90deg, ${ink} 0 5px, transparent 5px 15px)`;
  if (kind === 'rows') return `repeating-linear-gradient(0deg, ${ink} 0 5px, transparent 5px 15px)`;
  if (kind === 'cross') return `repeating-linear-gradient(0deg, ${ink} 0 2px, transparent 2px 11px), repeating-linear-gradient(90deg, ${ink} 0 2px, transparent 2px 11px)`;
  if (kind === 'check') return `conic-gradient(${ink} 25%, transparent 0 50%, ${ink} 0 75%, transparent 0)`;
  return null;
}
const PATTERN_SIZE = { dots: '12px 12px', check: '18px 18px' };

// How one belt is drawn in one setting: its shade, its ink, its pattern
// ('solid' in Standard, where the belts are as they have always been).
export function beltLook(belt, mode = currentColorVision()) {
  const palette = BELT_PALETTES[normalizeColorVision(mode)];
  if (!palette) return { ...(BELT_STYLE[belt] ?? { bg: '#333333', fg: LIGHT }), pattern: 'solid' };
  return { ...(palette[belt] ?? { bg: '#333333', fg: LIGHT }), pattern: BELT_PATTERN[belt] ?? 'solid' };
}

// The same, as an inline style for a belt button or chip.
export function beltCss(belt, mode = currentColorVision()) {
  const look = beltLook(belt, mode);
  const image = patternImage(look.pattern, look.fg);
  const size = PATTERN_SIZE[look.pattern];
  return `background-color:${look.bg};color:${look.fg}`
    + (image ? `;background-image:${image}` : '')
    + (size ? `;background-size:${size}` : '');
}

// What a belt button, chip or answer block carries in its style attribute.
// In Standard it is letter for letter what the app has always written, so a
// player who never opens the setting gets the belts they know.
export function beltPaint(belt, mode = currentColorVision()) {
  const setting = normalizeColorVision(mode);
  // --belt-bg lets the stylesheet put small print on a plate of the same shade.
  if (setting !== 'standard') return `${beltCss(belt, setting)};--belt-bg:${beltLook(belt, setting).bg}`;
  const style = BELT_STYLE[belt] ?? { bg: '#333', fg: '#fff' };
  return `background:${style.bg};color:${style.fg}`;
}

// The belt's name as it is written on the belt. On a patterned belt the
// name sits on a plate of the belt's own shade, so the pattern never runs
// through the letters. `esc` is the caller's HTML escaper.
export function beltName(belt, esc = (text) => String(text), mode = currentColorVision()) {
  const look = beltLook(belt, mode);
  if (look.pattern === 'solid') return esc(belt);
  return `<b class="belt-plate" style="background-color:${look.bg}">${esc(belt)}</b>`;
}

// Right and wrong outside Standard: blue and orange instead of green and
// red, which is the pair a red-green colorblind player cannot tell apart.
// The night pair reads on the dark page, the day pair on the cream one;
// index.html sets the same four values and the tests hold the two together.
export const VERDICT_COLORS = {
  night: { good: '#7ab8ff', bad: '#ffa24a' },
  day: { good: '#1d5fb8', bad: '#a85400' },
};
