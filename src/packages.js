// Questions about the package itself (#623, #624): the small sort and the
// damaged box. The rules are the owner's (2026-12-11):
//   * a box up to 16 x 16 x 7 inches and up to 8 lb goes to GREY, whatever
//     its ZIP says. Over any one limit, the ZIP decides;
//   * a bag with no label, or with mixed packages inside, goes to GREY;
//   * a damaged box goes in a blue tote and onto BLUE, before everything.
//
// The Quiz Cup's own questions are on the server (ranked_bank/packages.py);
// this file draws them, and holds the cards of the Practice test.

import { hubBagMarkup, hubBagTitle } from './bagChart.js';

// --- drawings ---------------------------------------------------------------

// The bag's mesh pocket. Drawn the same wherever the bag is.
const BAG_BODY = `<path d="M52 78q118 34 236 0c10 48 14 108 6 164q-124 14-248 0C38 186 42 126 52 78Z" fill="#f2bd05"/><path d="M256 86q18-3 32-8c10 48 14 108 6 164l-34 3q12-80-4-159Z" fill="#d39e00"/>
  <path d="M52 78q118 34 236 0" fill="none" stroke="#b98700" stroke-width="7" stroke-linecap="round"/><path d="M50 90q120 34 240 0" fill="none" stroke="#fff3c0" stroke-width="2" stroke-dasharray="7 5"/>
  <text x="172" y="140" text-anchor="middle" font-family="Inter,system-ui" font-weight="900" font-size="25" letter-spacing="5" fill="#1d1800">BAG</text>
  <rect x="80" y="152" width="180" height="82" rx="13" fill="#857210" stroke="#fff3c0" stroke-width="2" stroke-dasharray="6 4"/><rect x="75" y="147" width="190" height="92" rx="17" fill="none" stroke="#fff3c0" stroke-width="1.5" stroke-dasharray="6 4"/>`;

const BAG_PARTS = {
  no_label: { top: '<path d="M52 78q118-22 236 0q-118 34-236 0Z" fill="#dba800"/><path d="M136 70C136 24 204 24 204 70" fill="none" stroke="#2b2b2b" stroke-width="9"/>', pocket: 'no label' },
  mixed: {
    top: `<path d="M52 78q118-30 236 0l-6 30H58Z" fill="#7d5d00"/>
  <rect x="92" y="20" width="70" height="84" rx="3" fill="#c4945e" transform="rotate(-9 127 62)"/><rect x="120" y="18" width="13" height="84" fill="#efd6ab" transform="rotate(-9 127 62)"/>
  <rect x="176" y="10" width="58" height="96" rx="4" fill="#f4f1ea" transform="rotate(8 205 58)"/><rect x="146" y="52" width="54" height="56" rx="3" fill="#a87943" transform="rotate(4 173 80)"/><circle cx="250" cy="82" r="20" fill="#dcb27e"/>`,
    pocket: 'mixed packages',
  },
};

// #633: `hl`: once answered, a pen ring goes round what decided the belt.
const RING = (d) => `<g class="s2-ring" fill="none" stroke-linecap="round"><path d="${d}"/><path d="${d}"/></g>`;

function bagMarkup(bag, title, esc, hl = false, t = (x) => x) {
  const { top, pocket: said } = BAG_PARTS[bag] ?? BAG_PARTS.no_label;
  const pocket = t(said);
  const size = pocket.length > 15 ? 14 : 16;   // "paquetes variados" stays inside the pocket
  return `<svg class="pkg-draw" viewBox="0 0 340 262" role="img" aria-label="${esc(title)}">${top}${BAG_BODY}
  <rect x="96" y="166" width="148" height="54" fill="none" stroke="#fff" stroke-width="2.5" stroke-dasharray="6 5"/><text x="170" y="199" text-anchor="middle" font-family="Inter,system-ui" font-weight="800" font-size="${size}" fill="#fff">${esc(pocket)}</text>
  ${hl ? RING('M88 190C86 158 252 152 256 190S92 232 88 196') : ''}</svg>`;
}

function boxMarkup(pkg, label, title, esc, hl = false) {
  const [long, wide, high] = pkg.inches;
  // what decided it: the weight when it is over, the size when that is, both
  // when the box is small sort; and the ZIP once a limit is passed
  const small = isSmallSort(pkg.inches, pkg.pounds);
  const heavy = pkg.pounds > SMALL_SORT.pounds;
  const pen = !hl ? '' : `${heavy || small ? RING('M221 30C219 2 333 0 334 29S226 62 221 34') : ''}
  ${!heavy || small ? RING('M10 150h32M100 241h40M254 235h34') : ''}`;
  const route = label ? `${label.routing}` : '';
  const spoken = label ? `${title}. ${label.service}, ${label.routing}` : title;
  return `<svg class="pkg-draw" viewBox="0 0 340 262" role="img" aria-label="${esc(spoken)}">
  <path d="M58 92 150 58 292 88 200 122Z" fill="#dcb27e"/><path d="M58 92 200 122V206L58 176Z" fill="#c4945e"/><path d="M200 122 292 88V166L200 206Z" fill="#a87943"/>
  <path d="M122 106 214 72 236 77 144 111Z" fill="#efd6ab"/><path d="M122 106 144 111V136L122 131Z" fill="#e6c797"/>
  ${label ? `<g transform="matrix(1 .211 0 1 64 101)"><rect y="26" width="130" height="50" fill="#fff" stroke="#000" stroke-width="1.5"/>${hl && !small ? '<rect class="s2-hl-box" x="3" y="31" width="74" height="21"/>' : ''}<text x="6" y="48" font-family="Arial" font-weight="900" font-size="17" fill="#000">${esc(route)}</text><text x="6" y="67" font-family="Arial" font-weight="700" font-size="12" fill="#000">${esc(label.service)}</text></g>` : ''}
  <g stroke="currentColor" stroke-width="2" fill="none"><path d="M44 92V176M39 92h10M39 176h10M58 190 198 220M56 185l4 10M196 215l4 10M206 220 294 182M204 215l4 10M292 177l4 10"/></g>
  <g fill="currentColor" font-family="Inter,system-ui" font-weight="900" font-size="20"><text x="36" y="141" text-anchor="end">${high}"</text><text x="102" y="232">${long}"</text><text x="256" y="226">${wide}"</text></g>
  <rect x="226" y="10" width="102" height="38" rx="19" fill="#f4bd38"/><text x="277" y="36" text-anchor="middle" font-family="Inter,system-ui" font-weight="900" font-size="20" fill="#2b1c10">${pkg.pounds} lb</text>${pen}</svg>`;
}

// The same label twice: the top half of one and the bottom half of the
// other, pulled apart over the hole in the box.
function tornMarkup(labelHtml, title, esc, hl = false) {
  return `<div class="pkg-hurt"><span class="sr-only">${esc(title)}</span>
    <div class="pkg-torn"><div class="pkg-torn-top">${labelHtml}</div><div class="pkg-torn-bottom" aria-hidden="true">${labelHtml}</div>${hl ? `<svg class="s2-tear" viewBox="0 0 300 60" preserveAspectRatio="none" aria-hidden="true">${RING('M6 32C2 6 296 0 296 28S10 62 6 36')}</svg>` : ''}</div></div>`;
}

// A bag has no shipping label to draw, and nothing to draw one from.
export const hasLabel = (pkg) => pkg?.kind !== 'bag' && pkg?.kind !== 'hub_bag';

// What it is, in words: for screen readers, and for the line that names a
// question once it is answered.
export function packageTitle(pkg, t) {
  if (pkg.kind === 'hub_bag') return hubBagTitle(pkg);
  if (pkg.kind === 'damaged') return t('Damaged box');
  if (pkg.kind === 'bag') return t(pkg.bag === 'mixed' ? 'Bag with mixed packages' : 'Bag with no label');
  return t('Box {size} in, {pounds} lb', { size: pkg.inches.join(' x '), pounds: pkg.pounds });
}

// The question. `label` is the label drawn for it and `labelHtml` its
// markup; a bag has neither.
export function packageMarkup(pkg, { label = null, labelHtml = '', t, esc, hl = false }) {
  const title = packageTitle(pkg, t);
  if (pkg.kind === 'hub_bag') return hubBagMarkup(pkg, esc, hl);
  if (pkg.kind === 'bag') return bagMarkup(pkg.bag, title, esc, hl, t);
  if (pkg.kind === 'damaged') return tornMarkup(labelHtml, title, esc, hl);
  return boxMarkup(pkg, label, title, esc, hl);
}

const ON_BELT = {
  box: '<svg viewBox="0 0 132 98"><rect x="30" y="30" width="72" height="68" rx="4" fill="#c4945e"/><rect x="59" y="30" width="14" height="68" fill="#efd6ab"/><rect x="36" y="62" width="30" height="24" fill="#fff"/><path d="M40 69h22M40 75h15M40 81h19" stroke="#000" stroke-width="2.5"/></svg>',
  damaged: '<svg viewBox="0 0 132 98"><path d="M34 16 72 8l26 12v32H34Z" fill="#c4945e"/><path d="m34 32 12 6 10-8 10 9 11-9 11 7 10-6" fill="none" stroke="#2b1a0d" stroke-width="4"/><path d="M12 48h108l-8 50H20Z" fill="#2f6fd0"/><path d="M8 42h116v11H8Z" fill="#4d8be6"/><rect x="50" y="66" width="32" height="9" rx="4.5" fill="#1a458c"/></svg>',
  bag: '<svg viewBox="0 0 132 98"><path d="M44 24C44 4 88 4 88 24" fill="none" stroke="#2b2b2b" stroke-width="5"/><path d="M9 24q57-6 114 0c5 22 6 46 2 70q-59 5-118 0C3 70 4 46 9 24Z" fill="#f2bd05"/><path d="M109 23l14 1c5 22 6 46 2 70l-15 1q7-36-1-72Z" fill="#d39e00"/><path d="M9 24q57-6 114 0" fill="none" stroke="#b98700" stroke-width="5" stroke-linecap="round"/><text x="66" y="44" text-anchor="middle" font-family="Inter,system-ui" font-weight="900" font-size="14" letter-spacing="2.5" fill="#1d1800">BAG</text><rect x="22" y="50" width="88" height="39" rx="7" fill="#857210" stroke="#fff3c0" stroke-width="1.6" stroke-dasharray="4 2.5"/></svg>',
};

// a bag from the bag chart: the same one, with its white patch sewn on
ON_BELT.hub_bag = ON_BELT.bag.replace('</svg>', '<rect x="34" y="56" width="64" height="27" rx="2" fill="#fff" transform="rotate(-2 66 70)"/><path d="M40 64h30M40 70h22M40 76h44" stroke="#000" stroke-width="2.5"/></svg>');

// The package as it stands on a belt: a plain box unless the question was
// about something else. A damaged box is in its blue tote.
export function packageArt(pkg) {
  return ON_BELT[pkg?.kind] ?? ON_BELT.box;
}

// --- Practice ---------------------------------------------------------------

export const SMALL_SORT = { inches: [16, 16, 7], pounds: 8 };

export function isSmallSort(inches, pounds) {
  const sides = [...inches].sort((a, b) => b - a);
  return pounds <= SMALL_SORT.pounds && sides.every((side, i) => side <= SMALL_SORT.inches[i]);
}

// Ground rows of the chart, for the labels on the boxes.
const ROUTES = [
  ['CA', '910', 'RED'], ['FL', '331', 'PINK'], ['PA', '155', 'GREEN'], ['TX', '760', 'BLACK'],
  ['OH', '440', 'ORANGE'], ['IL', '604', 'YELLOW'], ['CT', '065', 'GOLD'], ['MI', '485', 'ORANGE'],
];
const SMALL = [[[16, 16, 7], 8], [[16, 12, 5], 6], [[14, 10, 7], 2], [[12, 9, 4], 3], [[10, 8, 6], 5], [[9, 6, 3], 1]];
const OVER = [[[12, 9, 5], 9], [[14, 12, 6], 10], [[18, 10, 5], 4], [[16, 14, 8], 6]];

function card(id, pkg, belt, why, whyEs, route = null) {
  const [state, code, labelBelt] = route ?? ['', pkg.bag === 'mixed' ? 'MIXED BAG' : 'NO LABEL', null];
  const wrong = [labelBelt, 'GREY', 'BLUE', 'YELLOW', 'ORANGE', 'RED']
    .filter((other, i, all) => other && other !== belt && all.indexOf(other) === i);
  return {
    id: `pkg-${id}`, svc: route ? 'GND' : '', state, code, belt, package: pkg, why, whyEs,
    confusions: wrong.slice(0, 3), tags: ['package'],
  };
}

const CARDS = {
  small: SMALL.map(([inches, pounds], i) => card(
    `small-${i}`, { kind: 'box', inches, pounds }, 'GREY',
    'Up to 16 x 16 x 7 inches and up to 8 lb is small sort: GREY, whatever the ZIP says.',
    'Hasta 16 x 16 x 7 pulgadas y hasta 8 lb es small sort: GREY, sin importar el código postal.',
    ROUTES[i],
  )),
  over: OVER.map(([inches, pounds], i) => {
    const route = ROUTES[i];
    const heavy = pounds > SMALL_SORT.pounds;
    return card(
      `over-${i}`, { kind: 'box', inches, pounds }, route[2],
      `${heavy ? `${pounds} lb is over the 8 lb limit` : `${inches.join(' x ')} is over the 16 x 16 x 7 inch limit`}, so it is not small sort. The ZIP decides: ${route[0]} ${route[1]} on Ground goes to ${route[2]}.`,
      `${heavy ? `${pounds} lb pasa del límite de 8 lb` : `${inches.join(' x ')} pasa del límite de 16 x 16 x 7 pulgadas`}, así que no es small sort. Decide el código postal: ${route[0]} ${route[1]} en Terrestre va a ${route[2]}.`,
      route,
    );
  }),
  bags: ['no_label', 'mixed'].map((bag) => card(
    `bag-${bag}`, { kind: 'bag', bag }, 'GREY',
    'A bag with no label, or with mixed packages inside, is small sort: GREY.',
    'Una bolsa sin etiqueta, o con paquetes variados adentro, es small sort: GREY.',
  )),
  damaged: ROUTES.slice(0, 4).map((route, i) => card(
    `damaged-${i}`, { kind: 'damaged' }, 'BLUE',
    'A damaged box goes in a blue tote and onto BLUE, whatever the label says.',
    'Una caja dañada va en un tote azul y a la banda BLUE, sin importar la etiqueta.',
    route,
  )),
};
const PER_RUN = { small: 3, over: 3, bags: 2, damaged: 2 };

export const PACKAGE_DECK = {
  id: 'packages', name: 'Small sort and damaged', sort: 'Twilight',
  blurb: 'Small boxes, bags with no label and damaged boxes',
  verified: true, questionCount: 10, cards: Object.values(CARDS).flat(),
};

// One run: some of each kind, never the same card twice. createRun shuffles.
export function selectPackageCards(rand = Math.random) {
  return Object.entries(PER_RUN).flatMap(([kind, count]) => {
    const pool = [...CARDS[kind]];
    return Array.from({ length: count }, () => pool.splice(Math.floor(rand() * pool.length), 1)[0]);
  });
}
