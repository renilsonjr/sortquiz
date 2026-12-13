// art.js — Sort Quiz, Season 2 art set in the "toy model" style.
//
// Every export returns ONE inline <svg> string: gradients and paths only, no
// <filter>, no raster, no animation, no script. Gradient and clip ids are
// unique per call, so any number of them can share a page. Colours go through
// --art-* custom properties with the Night value as the fallback; art.css
// holds the Day values. One light for the whole set: warm, from above and a
// little to the left.

let seq = 0;
const uid = () => `tm${(seq++).toString(36)}`;
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (ch) => `&#${ch.charCodeAt(0)};`);
const v = (name, night) => `var(--art-${name},${night})`;

// The palette. kraft-0 is the lit rim, kraft-5 the deepest crease.
const K0 = v('kraft-0', '#ffe3b0'), K1 = v('kraft-1', '#f2c98b'), K2 = v('kraft-2', '#dfad6b'),
  K3 = v('kraft-3', '#c08748'), K4 = v('kraft-4', '#a8733c'), K5 = v('kraft-5', '#7f4f24');
const G0 = v('gold-0', '#fff3bf'), G1 = v('gold-1', '#ffdf7a'), G2 = v('gold-2', '#f6bd38'),
  G3 = v('gold-3', '#e0921a'), G4 = v('gold-4', '#b56f0f'), G5 = v('gold-5', '#8a4f0a');
const CREAM = v('cream-1', '#fff6e0'), CREAM2 = v('cream-2', '#e9d3a6');
const SHADOW = v('shadow', '#000'), INK = v('ink', '#3a2210'), GHOST = v('ghost', '#f1dcb6');

const stop = (o, c, a) => `<stop${o ? ` offset="${String(o).replace(/^0\./, '.')}"` : ''} stop-color="${c}"${a === undefined ? '' : ` stop-opacity="${String(a).replace(/^0\./, '.')}"`}/>`;
// Every colour is written in full while drawing (var(--art-x,#night)); a colour
// used three times or more is then declared once on the <svg> as a short alias
// (--_a ...) that still resolves through --art-x, so Day keeps working and the
// markup stays light.
function svg(w, h, body, more = 'aria-hidden="true"') {
  const seen = {};
  for (const m of body.match(/var\(--art-[^)]+\)/g) || []) seen[m] = (seen[m] || 0) + 1;
  let style = '', n = 0;
  for (const full of Object.keys(seen)) {
    if (seen[full] < 3) continue;
    const alias = `--_${(n++).toString(36)}`;
    style += `${alias}:${full};`;
    body = body.split(full).join(`var(${alias})`);
  }
  // No xmlns: these strings go into HTML (innerHTML), where it is not needed.
  return `<svg viewBox="0 0 ${w} ${h}" ${more}${style ? ` style="${style.slice(0, -1)}"` : ''}>${body}</svg>`;
}

// --- the small box ----------------------------------------------------------
// Drawn in a 122 x 110 space: front face 90 x 74, a shallow top and right side.
const BOX_EDGE = 'M6 93V34Q6 28 10.6 24.1L20.7 15.5Q26 11 33 11H109Q116 11 116 18V80Q116 85 112.2 88.2L99.8 98.8Q96 102 91 102H15Q6 102 6 93Z';
const TAPE_FRONT = 'M39 28h26v80H39Z', TAPE_TOP = 'M39 28 65.6 5.4h26L65 28Z';

function boxDefs(p, gold) {
  const [a, b, c, d, e, f] = gold ? [G0, G1, G2, G3, G4, G5] : [K0, K1, K2, K3, K4, K5];
  return `<clipPath id="${p}c"><path d="${BOX_EDGE}"/></clipPath>`
    + `<radialGradient id="${p}f" cx=".16" cy="0" r="1.2">${stop(0, b)}${stop(0.4, c)}${stop(1, d)}</radialGradient>`
    + `<linearGradient id="${p}t" x1="0" y1="1" x2="1" y2="0">${stop(0, a)}${stop(1, b)}</linearGradient>`
    + `<linearGradient id="${p}s" x1="0" y1="0" x2="0" y2="1">${stop(0, e)}${stop(1, f)}</linearGradient>`
    + `<linearGradient id="${p}o" x1="0" y1="0" x2="0" y2="1">${stop(0, '#fff', 0.2)}${stop(1, '#4a2600', 0.3)}</linearGradient>`;
}

const SHADOW_DEF = (p) => `<radialGradient id="${p}h">${stop(0, SHADOW, 0.6)}${stop(1, SHADOW, 0)}</radialGradient>`;

function star(cx, cy, R, r, turn = 0) {
  let d = '';
  for (let i = 0; i < 10; i++) {
    const a = (i * 36 - 90 + turn) * Math.PI / 180, q = i % 2 ? r : R;
    d += `${i ? 'L' : 'M'}${+(cx + q * Math.cos(a)).toFixed(1)} ${+(cy + q * Math.sin(a)).toFixed(1)}`;
  }
  return `${d}Z`;
}

// The box itself, no ground shadow: shared by smallBox and the truck.
function boxBody(p, tape, state) {
  const gold = state === 'star';
  const band = gold ? CREAM : tape;
  const mark = state === 'ok'
    ? `<circle cx="52" cy="68" r="21.5" opacity=".28"/><circle cx="52" cy="65.5" r="21" fill="#fffdf5"/><circle cx="52" cy="65.5" r="17.5" fill="#17924a"/><path d="M43 66l6.5 6.5 12-13.5" fill="none" stroke="#fff" stroke-width="6" stroke-linecap="round" stroke-linejoin="round"/>`
    : gold
      ? `<circle cx="52" cy="68" r="21.5" opacity=".28"/><circle cx="52" cy="65.5" r="19.5" fill="${INK}" stroke="${G1}" stroke-width="3"/><path d="${star(52, 66, 13.5, 6.2)}" fill="${G1}" stroke="${G1}" stroke-width="2" stroke-linejoin="round"/>`
      : '';
  return `<g clip-path="url(#${p}c)"><path d="M96 0h30v110H96Z" fill="url(#${p}s)"/><path d="M-2 28 28.6 2h98L96 28Z" fill="url(#${p}t)"/><path d="M0 28h96v80H0Z" fill="url(#${p}f)"/>`
    + (gold ? `<path d="M0 56h96v19H0Z" fill="${CREAM}"/><path d="M96 56l24-20.4v19L96 75Z" fill="${CREAM2}"/>` : '')
    + `<path d="${TAPE_FRONT}${TAPE_TOP}" fill="${band}"/><path d="${TAPE_FRONT}" fill="url(#${p}o)"/><path d="${TAPE_TOP}" fill="#fff" opacity=".1"/><path d="M65 28h3.5v80H65Z" fill="#4a2600" opacity=".2"/>`
    + `<path d="M39 104V28L65.6 5.4M65 104V28L91.6 5.4" fill="none" stroke="#2a1505" stroke-opacity=".55" stroke-width="1.5"/>`
    + `<path d="M44.5 34v56" stroke="#fff" stroke-opacity=".3" stroke-width="4.5" stroke-linecap="round"/>`
    + `<path d="M96 28v76" stroke="#4a2808" stroke-opacity=".3"/><path d="M7 28.8h88.5M97.2 27 115 11.9" fill="none" stroke="${gold ? G0 : K0}" stroke-opacity=".85" stroke-width="1.6" stroke-linecap="round"/></g>${mark}`;
}

export function smallBox({ tape = '#5b3a21', state = 'plain' } = {}) {
  const p = uid();
  return svg(122, 110, `<defs>${boxDefs(p, state === 'star')}${SHADOW_DEF(p)}</defs><ellipse cx="65" cy="101.5" rx="57" ry="8" fill="url(#${p}h)"/>${boxBody(p, esc(tape), state)}`);
}

// --- the empty space --------------------------------------------------------
// The same box as a dashed ghost: a place kept for a parcel that never came.
const ghostBody = (ink) => `<path d="${BOX_EDGE}" fill="${ink}" fill-opacity=".09" stroke="${ink}" stroke-opacity=".75" stroke-width="4.2" stroke-linecap="round" stroke-dasharray="8.5 8"/><path d="M8.5 28.5h87.5L114 13M96 29v71" fill="none" stroke="${ink}" stroke-opacity=".22" stroke-width="2.6" stroke-linecap="round"/>`;

export function emptySpace() {
  return svg(122, 110, ghostBody(GHOST));
}

// --- the truck ---------------------------------------------------------------
// 326 x 172. The cargo side is open: two shelves of five bays, 46 x 46 each.
const B1 = v('truck-1', '#b8763f'), B2 = v('truck-2', '#86502a'), B3 = v('truck-3', '#562e17');
const M1 = v('metal-1', '#5a4d45'), M2 = v('metal-2', '#2b2320'), M3 = v('metal-3', '#15100d');
const R1 = v('copper-1', '#f0d2b6'), R2 = v('copper-2', '#c98a5e'), R3 = v('copper-3', '#7c4a2e');
const BAY = 'translate(1 8.6)scale(.3607)';

export function truck({ cells = [], tap = false } = {}) {
  const p = uid();
  const load = cells.slice(0, 10);
  const any = (test) => load.some(test);
  const u = (k) => `url(#${p}${k})`;
  const defs = `<linearGradient id="${p}b" x1="0" y1="0" x2="0" y2="1">${stop(0, B1)}${stop(0.55, B2)}${stop(1, B3)}</linearGradient>`
    + `<linearGradient id="${p}i" x1="0" y1="0" x2="1" y2="1">${stop(0, v('hold-1', '#170d07'))}${stop(1, v('hold-2', '#3b2415'))}</linearGradient>`
    + `<linearGradient id="${p}g" x1="0" y1="0" x2="0" y2="1">${stop(0, G1)}${stop(1, G3)}</linearGradient>`
    + `<linearGradient id="${p}d" x1="0" y1="0" x2="0" y2="1">${stop(0, '#000', 0.5)}${stop(1, '#000', 0)}</linearGradient>`
    + `<linearGradient id="${p}a" x1="0" y1="0" x2="1" y2="1">${stop(0, v('glass-1', '#fff9ea'))}${stop(1, v('glass-2', '#aebcbc'))}</linearGradient>`
    + `<linearGradient id="${p}m" x1="0" y1="0" x2="0" y2="1">${stop(0, M1)}${stop(1, M3)}</linearGradient>`
    + `<radialGradient id="${p}t" cx=".32" cy=".26" r=".8">${stop(0, M1)}${stop(0.6, M2)}${stop(1, M3)}</radialGradient>`
    + `<radialGradient id="${p}u" cx=".35" cy=".3" r=".8">${stop(0, R1)}${stop(0.45, R2)}${stop(1, R3)}</radialGradient>`
    + SHADOW_DEF(p)
    + `<clipPath id="${p}v"><path id="${p}q" d="M261.5 45Q261.5 40.5 266 40.5H281Q287 40.5 289.5 46L300.5 70.5Q302.5 75 297.5 75H266Q261.5 75 261.5 70.5Z"/></clipPath>`
    + `<g id="${p}w"><circle r="20" fill="${u('t')}"/><circle r="18.3" fill="none" stroke="#000" stroke-opacity=".45" stroke-width="3.4" stroke-dasharray="2.3 3.45"/><circle r="12.2" fill="${R1}"/><circle r="9.6" fill="${u('u')}"/><circle r="3.2" fill="${R3}"/><path d="M-14.4-6.2A15.7 15.7 0 0 1-4.4-15" fill="none" stroke="#fff" stroke-opacity=".28" stroke-width="2.4" stroke-linecap="round"/></g>`
    + (any((c) => c.ok && !c.star) ? `${boxDefs(`${p}k`)}<g id="${p}B" transform="${BAY}"><ellipse cx="62" cy="103" rx="54" ry="5" opacity=".5"/>${boxBody(`${p}k`, 'currentColor', 'plain')}</g><g id="${p}T" transform="${BAY}">${boxBody(`${p}k`, '', 'ok').split('</g>').pop()}</g>` : '')
    + (any((c) => c.ok && c.star) ? `${boxDefs(`${p}s`, true)}<g id="${p}S" transform="${BAY}"><ellipse cx="62" cy="103" rx="54" ry="5" opacity=".5"/>${boxBody(`${p}s`, '', 'star')}</g>` : '')
    + (any((c) => !c.ok) ? `<g id="${p}E" transform="${BAY}">${ghostBody(v('ghost-in', '#f1dcb6'))}</g>` : '');
  const body = `<ellipse cx="163" cy="163" rx="162" ry="8.5" fill="${u('h')}"/>`
    // what is under and behind: chassis, wheel wells, the gap behind the cab
    + `<path d="M20 124h290v17H20Z" fill="${M3}"/><circle cx="62" cy="143" r="24" fill="${M3}"/><circle cx="283" cy="143" r="24" fill="${M3}"/><path d="M250 50h8v78h-8Z" fill="${M3}"/>`
    + `<rect x="146" y="125" width="58" height="15.5" rx="7.7" fill="${u('m')}"/><path d="M153 127.6h44" stroke="#fff" stroke-opacity=".28" stroke-width="1.6" stroke-linecap="round"/>`
    // the cargo box and the cab
    + `<path d="M6 135V19Q6 10 15 10H243Q252 10 252 19V139H85.7A24 24 0 0 0 38.3 139H10Q6 139 6 135Z" fill="${u('b')}"/>`
    + `<path d="M255 139V42Q255 34 263 34H282Q290 34 293.6 41.2L306.5 70Q308.5 74.5 313.5 76.5Q322 80 322 90V139H306.7A24 24 0 0 0 259.3 139Z" fill="${u('b')}"/>`
    + `<path d="M36.8 139A25.5 25.5 0 0 1 87.2 139M257.8 139A25.5 25.5 0 0 1 308.2 139" fill="none" stroke="${B1}" stroke-width="4" stroke-linecap="round"/>`
    // roof
    + `<rect x="3.5" y="4" width="251" height="9.5" rx="4" fill="${u('g')}"/><path d="M8 6.3H250" stroke="${G0}" stroke-opacity=".9" stroke-width="1.6" stroke-linecap="round"/><path d="M8 14.3H250" stroke="#000" stroke-opacity=".3" stroke-width="1.6"/>`
    // the hold: back wall, bay lines, rolled door, shadows, shelf and floor
    + `<rect x="14" y="19" width="230" height="96" rx="3" fill="${u('i')}"/><path d="M60 24v91M106 24v91M152 24v91M198 24v91" stroke="#000" stroke-opacity=".28"/>`
    + `<path d="M14 24h230v13H14ZM14 69h230v12H14Z" fill="${u('d')}"/>`
    + `<path d="M14 61.5h230v4H14ZM14 110.5h230v4.5H14ZM14 19h230v5H14Z" fill="${B2}"/><path d="M14 65.5h230v3.5H14Z" fill="${B1}"/><path d="M14 65.8h230M17 20.6h224" stroke="${K0}" stroke-opacity=".45"/>`
    + `<path d="M9.6 24V108" stroke="#fff" stroke-opacity=".14" stroke-width="2.4" stroke-linecap="round"/>`
    // the gold line, glass, lamp, bumpers
    + `<path d="M6 117.5H252M255 117.5H322" stroke="${G2}" stroke-width="3.4"/>`
    + `<use href="#${p}q" fill="${u('a')}" stroke="${M3}" stroke-width="1.6"/><path clip-path="${u('v')}" d="M266 76 279.5 40h8.5L274.5 76Z" fill="#fff" opacity=".55"/>`
    + `<path d="M306.8 55v9.5" stroke="${M2}" stroke-width="5" stroke-linecap="round"/>`
    + `<path d="M258.6 52V42.5Q258.6 37.4 263.5 37.4H281M310 79.2Q317.6 81.4 318.8 89" fill="none" stroke="#fff" stroke-opacity=".3" stroke-width="1.8" stroke-linecap="round"/>`
    + `<path d="M259 80.5H300V117" fill="none" stroke="${B3}" stroke-opacity=".55" stroke-width="1.2"/><path d="M92 122.5H246" stroke="#fff" stroke-opacity=".13" stroke-width="2.4" stroke-linecap="round"/>`
    + `<rect x="265" y="83" width="11" height="4" rx="2" fill="${G1}"/>`
    + `<rect x="315.4" y="95" width="7.6" height="12.5" rx="3.5" fill="#fff1b8" stroke="${B3}"/>`
    + `<rect x="301.5" y="127" width="23.5" height="13" rx="5.5" fill="${u('m')}"/><path d="M306 129.8h15" stroke="#fff" stroke-opacity=".35" stroke-width="1.6" stroke-linecap="round"/>`
    + `<rect x="1.5" y="129.5" width="13.5" height="9.5" rx="3.5" fill="${u('m')}"/><rect x="3.4" y="120.6" width="4.6" height="7.6" rx="2" fill="#ee4f2f"/>`
    + `<use href="#${p}w" x="62" y="143"/><use href="#${p}w" x="283" y="143"/>`;
  const bays = load.map((cell, i) => {
    const x = 14 + (i % 5) * 46, y = i > 4 ? 69 : 19;
    const thing = !cell.ok ? `<use href="#${p}E"/>` : cell.star ? `<use href="#${p}S"/>` : `<use href="#${p}B" color="${esc(cell.tape ?? '#5b3a21')}"/><use href="#${p}T"/>`;
    return `<g class="art-cell" data-cell="${i}" transform="translate(${x} ${y})"${tap ? ` role="button" tabindex="0" aria-label="${esc(cell.label)}"` : ''}>${thing}<rect class="art-hit" y="${i > 4 ? 0 : -6}" width="46" height="52" rx="6" fill="transparent"/></g>`;
  }).join('');
  return svg(326, 172, `<defs>${defs}</defs><g${tap ? ' aria-hidden="true"' : ''}>${body}</g>${bays}`, tap ? 'role="group"' : 'aria-hidden="true"');
}

// --- the bonus gift ----------------------------------------------------------
// 150 x 150. The lid is its own <g class="art-lid"> and the star <g class="art-star">,
// so the app can move them with CSS; open: true is the end of that move.
export function gift({ open = false } = {}) {
  const p = uid(), u = (k) => `url(#${p}${k})`;
  const defs = `<radialGradient id="${p}f" cx=".1" cy="0" r="1.3">${stop(0, G1)}${stop(0.5, G2)}${stop(1, G3)}</radialGradient>`
    + `<linearGradient id="${p}t" x1="0" y1="1" x2="1" y2="0">${stop(0, G0)}${stop(1, G1)}</linearGradient>`
    + `<linearGradient id="${p}s" x1="0" y1="0" x2="0" y2="1">${stop(0, G4)}${stop(1, G5)}</linearGradient>`
    + `<linearGradient id="${p}r" x1="0" y1="0" x2="0" y2="1">${stop(0, CREAM)}${stop(1, CREAM2)}</linearGradient>`
    + `<radialGradient id="${p}g">${stop(0.2, v('glow', '#ffd978'), 0.6)}${stop(1, v('glow', '#ffd978'), 0)}</radialGradient>`
    + SHADOW_DEF(p);
  // a pool of light behind it: a glow in Night, and what lifts gold off the gold announcement
  const back = `<ellipse cx="78" cy="139" rx="62" ry="8.5" fill="${u('h')}"/><circle cx="78" cy="${open ? 62 : 84}" r="${open ? 60 : 66}" fill="${u('g')}"/>`;
  const box = `<path d="M104 92 122 78V124Q122 128 119 130.4L104 142Z" fill="${u('s')}"/><path d="M30 92H104V142H37Q30 142 30 135Z" fill="${u('f')}"/>`
    + `<path d="M57 92H77V142H57Z" fill="${u('r')}"/><path d="M109.5 87.7 116.5 82.3V132.4L109.5 137.8Z" fill="${CREAM2}"/>`
    + `${open ? `<path d="M31 93H103" stroke="${G0}" stroke-width="1.8"/>` : '<path d="M30 92H104V99H30Z" fill="#5a2c00" opacity=".3"/>'}<path d="M36 100V132" stroke="#fff" stroke-opacity=".4" stroke-width="4" stroke-linecap="round"/>`;
  // open: the lid swings back on its left edge, as the app's own keyframe does
  const lid = `<g class="art-lid"${open ? ' transform="rotate(-62 24 92)"' : ''}>`
    + `<path d="M110 70 130 54V72Q130 76 127 78.4L110 92Z" fill="${u('s')}"/><path d="M28 70 46 54H130L110 70Z" fill="${u('t')}"/><path d="M24 74Q24 70 28 70H110V92H28Q24 92 24 88Z" fill="${u('f')}"/>`
    + `<path d="M57 70 77 54H97L77 70V92H57Z" fill="${u('r')}"/><path d="M33 66 40.5 60H122.5L115 66Z" fill="${CREAM}"/><path d="M115 66 122.5 60V81L115 87Z" fill="${CREAM2}"/>`
    + `<path d="M26 71.2H109M111.5 69 128.5 55.4" stroke="${G0}" stroke-width="1.8" stroke-linecap="round"/>`
    + `<path d="M78 62C62 38 42 44 49 58 54 67 70 65 78 62ZM78 62C92 36 114 42 107 57 102 67 86 65 78 62Z" fill="${u('r')}" stroke="${G4}" stroke-width="1.4" stroke-linejoin="round"/>`
    + `<ellipse cx="78" cy="61" rx="7.5" ry="6.5" fill="${CREAM}" stroke="${G4}" stroke-width="1.4"/></g>`;
  const body = open
    ? `<g transform="translate(20 20)scale(.86)">${back}${lid}<path d="M30 92 48 78H122L104 92Z" fill="#4a2500"/>`
      + `<g class="art-star"><path d="${star(80, 50, 29, 13.5, 8)}" fill="${u('t')}" stroke="${G4}" stroke-width="3.4" stroke-linejoin="round"/><path d="M66 44Q70 36 78 33" fill="none" stroke="#fffb" stroke-width="3" stroke-linecap="round"/></g>${box}</g>`
    : `${back}${box}<path d="${spark(22, 44, 9)}${spark(134, 30, 6.5)}${spark(138, 100, 5)}" fill="${v('spark', '#fff')}"/>${lid}`;
  return svg(150, 150, `<defs>${defs}</defs>${body}`);
}
const spark = (x, y, r) => `M${x} ${y - r}Q${x} ${y} ${x + r} ${y}Q${x} ${y} ${x} ${y + r}Q${x} ${y} ${x - r} ${y}Q${x} ${y} ${x} ${y - r}Z`;

// --- the sweatshirt ----------------------------------------------------------
// 200 x 170. Brown fleece, gold tipping on the ribbing, a blank sewn patch.
const S0 = v('fleece-0', '#b98150'), S1 = v('fleece-1', '#8e5a33'), S2 = v('fleece-2', '#6c4121'),
  S3 = v('fleece-3', '#4c2b13'), S4 = v('fleece-4', '#2e180a');

export function sweatshirt() {
  const p = uid(), u = (k) => `url(#${p}${k})`, h = (k) => `<use href="#${p}${k}"`;
  // a ribbed band from one path: the knit, a gold stripe, then the ribs
  // (dashes across the stroke) over both, so the gold is knitted in
  const rib = (k, w) => `${h(k)} stroke="${S3}" stroke-width="${w}" stroke-linecap="round"/>${h(k)} stroke="${G2}" stroke-width="${+(w * 0.36).toFixed(1)}"/>${h(k)} stroke="#150a0273" stroke-width="${w - 1}" stroke-dasharray="1.3 2.3"/>`;
  const defs = `<radialGradient id="${p}b" cx=".3" cy=".12" r="1">${stop(0, S0)}${stop(0.4, S1)}${stop(1, S2)}</radialGradient>`
    + `<linearGradient id="${p}d">${stop(0.45, S4, 0)}${stop(1, S4, 0.6)}</linearGradient>`
    + SHADOW_DEF(p)
    + `<path id="${p}s" d="M79 16Q49 20 39 46Q26 82 13 104Q10 110 16 113L32 120Q38 122 41 116Q49 98 60 76Z"/>`
    + `<path id="${p}o" d="M79 16Q100 31 121 16L151 62Q152 106 146 131Q144 141 136 141H64Q56 141 54 131Q48 106 49 62Z"/>`
    + `<path id="${p}1" d="M16 115 33 123"/><path id="${p}2" d="M65 147H135"/><path id="${p}3" d="M80.5 17.5Q100 32 119.5 17.5"/>`
    // one sleeve's creases, cuff and seam; drawn twice
    + `<g id="${p}c"><path d="M23 88Q32 95 44 93Q33 100 23 88ZM18 98Q28 106 40 104Q28 110 18 98ZM60 76Q52 70 50 58Q57 66 60 76L79 16 80 17Z" fill="${S4}" opacity=".5"/>${rib(1, 11)}</g>`;
  const mirror = ' transform="matrix(-1 0 0 1 200 0)"';
  return svg(200, 170, `<defs>${defs}</defs><ellipse cx="100" cy="158" rx="84" ry="8.5" fill="${u('h')}"/><g fill="none">`
    // the body, its shaded side, the drapes from the armpits and the gathers over the hem
    + `${h('o')} fill="${u('b')}"/>${h('o')} fill="${u('d')}"/>`
    + `<path d="M60 76Q76 96 70 126Q66 98 60 76ZM140 76Q122 98 131 128Q132 98 140 76ZM75 141Q73 130 78 121Q78 131 80 141ZM99 141Q98 133 101 127Q101 134 103 141ZM121 141Q124 131 119 122Q121 132 116 141ZM92 27 100 38 108 27Q100 31 92 27Z" fill="${S4}" opacity=".5"/>`
    // sleeves over the body (raglan), the lit shoulder
    + `${h('s')} fill="${u('b')}"/><g${mirror}>${h('s')} fill="${u('b')}"/>${h('s')} fill="${S4}" opacity=".3"/></g>${h('c')}/>${h('c')}${mirror}/>`
    + `<path d="M73 19Q49 24 41 47Q52 28 73 19Z" fill="#ffe0b4" opacity=".4"/>`
    // hem; the back of the neck with its tag, then the collar
    + rib(2, 13)
    + `<path d="M79 16Q100 4 121 16Q100 31 79 16Z" fill="${S4}"/>` + rib(3, 8.5)
    // the blank patch, sewn on
    + `<rect x="86" y="58.5" width="28" height="20" rx="4" fill="${CREAM}" stroke="#2010045e" stroke-width="2"/><rect x="88.6" y="60.6" width="22.8" height="14.8" rx="2" stroke="${G3}" stroke-width="1.2" stroke-dasharray="2.4 1.7"/></g>`);
}

// --- the season stamp --------------------------------------------------------
// 160 x 160: a gold seal with a milled edge. Words come in; nothing is baked.
// Inter's advance widths at weight 800, in hundredths of the font size, so the
// words are fitted by their real length (W and M are wide, I and 1 are not).
const ADV = { A: 74, B: 65, C: 73, D: 71, E: 62, F: 59, G: 74, H: 72, I: 27, J: 57, K: 71, L: 57, M: 91, N: 73, O: 75, P: 64, Q: 75, R: 66, S: 67, T: 65, U: 70, V: 73, W: 102, X: 72, Y: 71, Z: 64, 0: 67, 1: 40, 2: 61, 3: 63, 4: 67, 5: 61, 6: 63, 7: 56, 8: 63, 9: 63, ' ': 20, '–': 50, '-': 45, '.': 25, '·': 25 };
const wide = (s, gap) => [...String(s).normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase()].reduce((n, ch) => n + (ADV[ch] ?? 75) / 100 + gap, 0);
const fit = (s, size, room, gap = 0) => +Math.min(size, room / (wide(s, gap) || 1)).toFixed(1);

export function seasonStamp({ top = '', big = '', bottom = '' } = {}) {
  const p = uid(), u = (k) => `url(#${p}${k})`;
  // with no bottom line (the 64 px use) the top word takes a larger size
  const one = !bottom, T = one ? 25 : 19;
  const font = 'font-family="Inter,system-ui,sans-serif" font-weight="800" text-anchor="middle"';
  const defs = `<linearGradient id="${p}g" x1=".2" y1="0" x2=".8" y2="1">${stop(0, G0)}${stop(0.3, G1)}${stop(0.7, G3)}${stop(1, G5)}</linearGradient>`
    + `<radialGradient id="${p}d" cx=".3" cy=".2" r="1">${stop(0, v('seal-1', '#7a4a26'))}${stop(1, v('seal-2', '#2c1608'))}</radialGradient>`
    + `<radialGradient id="${p}c" cx=".32" cy=".22" r=".9">${stop(0, G0)}${stop(0.45, G2)}${stop(1, G4)}</radialGradient>`
    + SHADOW_DEF(p)
    + `<path id="${p}a" d="M${one ? '37 84A43 43 0 0 1 123 84' : '35.5 80A44.5 44.5 0 0 1 124.5 80'}"/><path id="${p}z" d="M22 80A58 58 0 0 0 138 80"/>`;
  return svg(160, 160, `<defs>${defs}</defs><ellipse cx="82" cy="150" rx="62" ry="8" fill="${u('h')}"/>`
    + `<circle cx="80" cy="79" r="74" fill="${u('g')}"/><circle cx="80" cy="79" r="70.5" fill="none" stroke="#5a2c00" stroke-opacity=".4" stroke-width="7" stroke-dasharray="2.2 3.33"/>`
    + `<circle cx="80" cy="79" r="64.5" fill="${G4}"/><circle cx="80" cy="80" r="62" fill="${u('d')}"/>`
    + `<circle cx="80" cy="${one ? 85 : 81}" r="30" fill="${G5}"/><circle cx="80" cy="${one ? 84 : 80}" r="29" fill="${u('c')}"/><circle cx="80" cy="${one ? 84 : 80}" r="25" fill="none" stroke="#fff" stroke-opacity=".4" stroke-width="1.4"/>`
    + `<path d="${one ? star(80, 129, 5.5, 2.5) + star(58, 123, 4, 1.8) + star(102, 123, 4, 1.8) : star(26.5, 84, 4.6, 2.1) + star(133.5, 84, 4.6, 2.1)}" fill="${G1}"/>`
    + `<text ${font} font-size="${fit(top, T, one ? 116 : 106, 0.06)}" letter-spacing=".06em" fill="${CREAM}" stroke="${v('seal-2', '#2c1608')}" stroke-width="1.2" paint-order="stroke"><textPath href="#${p}a" startOffset="50%">${esc(top)}</textPath></text>`
    + (one ? '' : `<text ${font} font-size="${fit(bottom, 14, 128, 0.02)}" letter-spacing=".02em" fill="${CREAM}"><textPath href="#${p}z" startOffset="50%">${esc(bottom)}</textPath></text>`)
    + `<text ${font} x="80" y="${one ? 100.5 : 96.5}" font-size="${fit(big, 46, 46)}" font-weight="900" fill="#4a2504" stroke="${G0}" stroke-opacity=".5" paint-order="stroke">${esc(big)}</text>`
    + `<path d="M21 58A62 62 0 0 1 62 18" fill="none" stroke="#fff" stroke-opacity=".55" stroke-width="4" stroke-linecap="round"/>`);
}

// --- the conveyor -------------------------------------------------------------
// width x 26: a belt edge, a dark rail and round rollers with a warm glint.
export function conveyor({ width = 326 } = {}) {
  const p = uid(), u = (k) => `url(#${p}${k})`, W = Math.round(width);
  const n = Math.max(6, Math.round((W - 14) / 27)), gap = (W - 14) / n;
  let rollers = '';
  for (let i = 0; i < n; i++) rollers += `<use href="#${p}o" x="${(7 + gap * (i + 0.5)).toFixed(1)}"/>`;
  const defs = `<linearGradient id="${p}m" x1="0" y1="0" x2="0" y2="1">${stop(0, v('rail-1', '#6e5d52'))}${stop(0.3, v('rail-2', '#3d312b'))}${stop(1, M3)}</linearGradient>`
    + `<radialGradient id="${p}r" cx=".34" cy=".28" r=".8">${stop(0, v('roller-1', '#d9c8b8'))}${stop(0.45, v('roller-2', '#75655a'))}${stop(1, M3)}</radialGradient>`
    + SHADOW_DEF(p)
    + `<g id="${p}o"><circle cy="13.5" r="8.6" fill="${M3}"/><circle cy="13.5" r="7.2" fill="${u('r')}"/><circle cy="13.5" r="2.6" fill="${R2}"/><circle cy="13.5" r="1" fill="${R3}"/><path d="M-4.8 10.6A5.6 5.6 0 0 1-1 8.2" fill="none" stroke="#fff" stroke-opacity=".6" stroke-width="1.6" stroke-linecap="round"/></g>`;
  return svg(W, 26, `<defs>${defs}</defs><ellipse cx="${W / 2}" cy="23" rx="${W / 2 - 2}" ry="3" fill="${u('h')}"/>`
    + `<rect x="1" y="3" width="${W - 2}" height="21" rx="10.5" fill="${u('m')}"/><path d="M11 6.2H${W - 11}" stroke="${v('belt-glint', '#9c8a7c')}" stroke-opacity=".7" stroke-linecap="round"/>`
    + `<rect x="0" y="0" width="${W}" height="5" rx="2.5" fill="${M3}"/><path d="M3 1.2H${W - 3}" stroke="${v('belt-glint', '#9c8a7c')}" stroke-width="1.2" stroke-linecap="round"/>`
    + `${rollers}`);
}

// --- two helpers for the app ---------------------------------------------------
// The truck's cells are <g role="button">, which a keyboard cannot press by
// itself: onCell makes a click, Enter or Space on a cell call pick(index, cell).
export function onCell(root, pick) {
  const go = (event) => {
    const cell = event.target.closest?.('.art-cell');
    if (!cell || (event.type === 'keydown' && event.key !== 'Enter' && event.key !== ' ')) return;
    if (event.type === 'keydown') event.preventDefault();
    pick(+cell.dataset.cell, cell);
  };
  root.addEventListener('click', go);
  root.addEventListener('keydown', go);
}

// The strings have no xmlns (HTML does not need it). To save one as a .svg
// file, pass it through asFile; a file cannot read the page's Day variables
// and draws with the Night values.
export const asFile = (markup) => markup.replace('<svg ', '<svg xmlns="http://www.w3.org/2000/svg" ');
