// The label quiz (#533): a Practice question drawn as a shipping label
// instead of a bare routing code. The player finds the code on the label,
// then picks the belt.
//
// Everything on the label comes from a question the app already has -- its
// service, state, code and belt -- plus decoration that decides nothing: an
// invented name and street, a tracking line, drawn barcodes. Owner decisions
// (2026-11-30): no table of real cities, and the two digits after the dash
// are only an extension of the code.
//
// The label is not a real one and must never pass for one: no carrier name
// or mark, and it says NOT A REAL LABEL.
import { SERVICE_NAMES, parseRange, shadowedPrefixes } from './conveyor/routes.js';
import { CHART } from './chart.js?v=chart-destination-20261108-r2';

// The shapes a chart code takes when it is about a ZIP. Anything else --
// MEXICO, CANADA, PR, WORLD, "ends 2S", "ALL 1DA EAM" -- is printed on the
// label exactly as the chart writes it (owner, 2026-11-30: keep them, as
// they are in the bank; they need not follow the ZIP pattern).
const BARE = /^(\d{3})$/;
const QUALIFIED = /^(\d{3}) (\d)$/;
// "575 3-6", "833 9-7", "890 0-0": the chart's own writing, already in the
// shape of a label's routing line. The app does not know it as a span of
// fourth digits (833 9-7 and 922 2-0 are not one), and the Ranked bank holds
// these as exact literals, so the label prints them exactly as written.
const LITERAL = /^(\d{3}) (\d)-(\d)$/;
const SUFFIXED = /^(\d{3}) ([12]S)$/;

// Codes that name a place rather than a ZIP.
const PLACES = new Set(['MEXICO', 'CANADA', 'PR']);

const NAMES = ['ALEX SAMPLE', 'JORDAN EXAMPLE', 'TAYLOR SAMPLE', 'CASEY EXAMPLE', 'MORGAN SAMPLE', 'RILEY EXAMPLE'];
const STREETS = ['EXAMPLE DR', 'SAMPLE ST', 'PRACTICE AVE', 'EXAMPLE RD', 'SAMPLE LN'];

// Next Day Air Early. The chart writes the row as "ALL 1DA EAM" and the bank
// calls the mode EAM; a label prints NEXT DAY AIR EARLY with a large 1+ where
// the service mark goes, and an ordinary routing code (owner, 2026-12-10).
const EARLY_ROW = 'ALL 1DA EAM';
const isEarly = (card) => card.destinationModifier === 'EAM' || plain(card.code).toUpperCase() === EARLY_ROW;

// A label whose address is in another state than its routing code: the ZIP
// prefix its address shows. The label of the rule was HEBRON KY 41048 under
// a routing code of OH 452.
const ADDRESS_ZIP = { KY: '410' };

const pick = (items, rand) => items[Math.floor(rand() * items.length)];
const digits = (count, rand) => Array.from({ length: count }, () => Math.floor(rand() * 10)).join('');

// The chart writes ranges with an en dash and some cards with a hyphen;
// they are the same code.
const plain = (code) => String(code).trim().replace(/\u2013/g, '-');

function chartCode(card) {
  return plain(card.code);
}

// A card for every service ("109 2S" goes to BLUE whatever the service)
// prints one of them.
const ANY_SERVICE = ['GND', 'NDA', '2DA', '3DS'];
function labelSvc(card, rand) {
  return card.svc === 'ALL' ? pick(ANY_SERVICE, rand) : card.svc;
}

// The fourth digits that exception rows of this service claim for a prefix:
// "148 1" claims 1, "575 3-6" claims 3 to 6. A label for the plain prefix
// must not show one of them, or it would be a different question.
function claimedDigits(service, prefix) {
  const claimed = new Set();
  for (const row of CHART[service]?.exceptions ?? []) {
    const code = plain(row[1]);
    const one = QUALIFIED.exec(code);
    if (one && one[1] === prefix) claimed.add(Number(one[2]));
    // A literal row claims its own fourth digit and, read as a span, every
    // digit up to its last: a plain prefix stays clear of both readings.
    const literal = LITERAL.exec(code);
    if (literal && literal[1] === prefix) {
      claimed.add(Number(literal[2]));
      for (let digit = Number(literal[2]); digit <= Number(literal[3]); digit += 1) claimed.add(digit);
    }
  }
  return claimed;
}

function isExceptionRow(service, code) {
  return (CHART[service]?.exceptions ?? []).some((row) => plain(row[1]) === code);
}

// The three-digit prefixes a range card may show. A main row gives up the
// prefixes an exception row speaks about, as on the Handler belt. A card
// that IS an exception row (TN 376-378) keeps its whole range.
function rangePrefixes(card, service) {
  const range = parseRange(chartCode(card));
  if (!range) return [];
  const own = isExceptionRow(service, chartCode(card));
  const shadowed = own ? new Set() : shadowedPrefixes(service);
  const prefixes = [];
  for (let prefix = range.from; prefix <= range.to; prefix += 1) {
    if (!shadowed.has(prefix)) prefixes.push(String(prefix).padStart(3, '0'));
  }
  return prefixes;
}

function freeDigit(service, prefix, rand) {
  const claimed = claimedDigits(service, prefix);
  const free = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9].filter((digit) => !claimed.has(digit));
  return free.length ? pick(free, rand) : null;
}

// What the routing line says for this card: the prefix, the fourth digit
// when the label shows one, and a suffix (1S, 2S) when the card has one; or
// the chart's own words when the code is not about a ZIP. null when the
// card cannot be a label: a range whose every prefix belongs to exceptions.
function routingParts(card, rand, svc = labelSvc(card, rand)) {
  const code = chartCode(card);
  let match;
  if ((match = SUFFIXED.exec(code))) return { prefix: match[1], digit: null, suffix: match[2] };
  if (!/^\d{3}/.test(code)) return { verbatim: code.toUpperCase() };
  // The service printed on the label, so a card for every service reads the
  // exception rows of the one it shows.
  const service = SERVICE_NAMES[svc];
  if (!service) return null;
  if ((match = QUALIFIED.exec(code))) return { prefix: match[1], digit: Number(match[2]), suffix: null };
  if ((match = LITERAL.exec(code))) return { prefix: match[1], digit: Number(match[2]), suffix: null, extension: match[3] };
  let prefix = null;
  if ((match = BARE.exec(code))) prefix = match[1];
  else {
    const prefixes = rangePrefixes(card, service);
    if (prefixes.length) prefix = pick(prefixes, rand);
  }
  if (prefix === null) return null;
  const digit = freeDigit(service, prefix, rand);
  return digit === null ? null : { prefix, digit, suffix: null };
}

// Whether a card can be shown as a label at all. Used to build the deck.
export function canLabel(card) {
  return routingParts(card, () => 0) !== null;
}

// The state printed on the label. A chart row for several states ("DC, MD")
// prints one of them; a row for every state prints none, because the app
// has no way to know which state a ZIP belongs to.
function labelState(card, rand) {
  const state = String(card.state).trim();
  if (state === 'All states' || state === '*' || state === 'Any state') return '';
  // MEX, CAN and PRI are the chart's column labels for MEXICO, CANADA and
  // PR, not states: the code already names the place.
  if (PLACES.has(chartCode(card).toUpperCase())) return '';
  return pick(state.split(',').map((part) => part.trim()).filter(Boolean), rand);
}

// One label for one card. Everything that decides the belt -- the service,
// the Early 1+ marking, the address state, the prefix, the fourth digit, the suffix -- comes from the
// card; the rest is decoration drawn with `rand`.
export function labelFor(source, rand = Math.random) {
  const early = isEarly(source);
  // The Early row is about the service, not a code, so its label carries
  // any routing code at all.
  const card = early && !/^\d{3}/.test(chartCode(source))
    ? { ...source, code: String(100 + Math.floor(rand() * 900)) }
    : source;
  const svc = labelSvc(card, rand);
  const parts = routingParts(card, rand, svc);
  if (!parts) return null;
  const state = labelState(card, rand);
  const addressZip = ADDRESS_ZIP[card.addressState];
  const service = SERVICE_NAMES[svc].toUpperCase();
  const worded = parts.verbatim !== undefined;
  const extension = worded || parts.suffix ? null : parts.extension ?? digits(2, rand);
  const tail = parts.suffix ?? `${parts.digit}-${extension}`;
  // The address ends in a ZIP only when the code is about one; a place
  // (MEXICO) is named instead, and a rule (ENDS 2S, WORLD) leaves it bare.
  const zip = addressZip ? `${addressZip}${digits(2, rand)}`
    : worded ? (PLACES.has(parts.verbatim) ? parts.verbatim : '')
    : parts.suffix ? `${parts.prefix}${digits(2, rand)}`
      : `${parts.prefix}${parts.digit}${parts.extension ?? digits(1, rand)}`;
  return {
    state,
    prefix: worded ? null : parts.prefix,
    digit: worded ? null : parts.digit,
    suffix: worded ? null : parts.suffix,
    extension,
    routing: worded ? parts.verbatim : [state, parts.prefix, tail].filter(Boolean).join(' '),
    service: early ? `${service} EARLY` : card.destinationModifier ? `${service} ${card.destinationModifier}` : service,
    mark: early ? '1+' : svc === 'GRD' ? 'GND' : svc,
    name: pick(NAMES, rand),
    street: `${100 + Math.floor(rand() * 900)} ${pick(STREETS, rand)}`,
    // The address names its own state when the rule is about the address.
    city: ['ANYTOWN', addressZip ? card.addressState : state, zip].filter(Boolean).join(' '),
    // Always over the small sort's 8 lb, so a label never says GREY while
    // its ZIP says another belt (#623).
    weight: `${12 + Math.floor(rand() * 29)} LBS`,
    tracking: `PRACTICE ${digits(4, rand)} ${digits(4, rand)}`,
  };
}

// A Ranked or Versus question, as the server sends it, read as a card. The
// server sends the service, the state, the mode and one code (it has already
// drawn a single prefix from a range), and none of that reveals the belt.
export function questionCard(q) {
  const marked = q.mode === '+1' || q.mode === 'EAM';
  const address = /^address:([A-Z]{2})$/.exec(q.mode ?? '');
  return {
    svc: q.service,
    state: q.region_label || '*',
    code: q.named_destination || q.routing_code || '',
    ...(marked ? { destinationModifier: q.mode } : {}),
    ...(address ? { addressState: address[1] } : {}),
  };
}

// The label for one served question. `seed` names the attempt (or the match)
// and the question, so the same question draws the same label every time.
export function labelForQuestion(q, seed) {
  return labelFor(questionCard(q), seededRand(seed));
}

// A repeatable draw for one question. Ranked and Versus build the label on
// the phone from what the server sends; seeding it with the attempt (or the
// match) and the question number gives the same label again after a
// reconnect, and the same label to both players of a duel.
export function seededRand(seed) {
  let state = 2166136261;
  for (const char of String(seed)) {
    state ^= char.codePointAt(0);
    state = Math.imul(state, 16777619);
  }
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296;
  };
}

// #633: What decided the belt, for the highlighter on an answered label: the
// service, and how much of the routing line the chart row speaks about. A
// row for every service leaves the service alone; Early is all service; a
// rule about the address marks the city line too. Nothing here is shown
// before the answer.
export function decidingParts(q) {
  const code = plain(q.named_destination || q.routing_code || '');
  if (q.mode === 'EAM' || code.toUpperCase() === EARLY_ROW) return { route: '', service: true, mark: true, city: false };
  // A 1S / 2S code goes to its belt on all four services, whatever its ZIP
  // range: only the suffix decides, so only the suffix is marked.
  if (SUFFIXED.test(code) || /^suffix:/.test(q.mode ?? '')) return { route: 'suffix', service: false, mark: false, city: false };
  const route = QUALIFIED.test(code) ? 'digit' : /^\d{3}(-\d{3})?$/.test(code) ? 'prefix' : 'all';
  return { route, service: q.service !== 'ALL', mark: false, city: /^address:/.test(q.mode ?? '') };
}

const pen = (html) => `<mark class="s2-hl">${html}</mark>`;

// The label as markup. English on purpose, in both languages of the app: a
// label at work is printed in English, and reading it is the exercise.
// #633: `hl` (from decidingParts) runs the highlighter over what decided the
// belt. The marks take no room, so a marked label is the same size.
export function labelMarkup(label, esc, hl = null) {
  let routing = esc(label.routing);
  if (hl?.route === 'suffix' && label.suffix && label.routing.endsWith(label.suffix)) {
    routing = esc(label.routing.slice(0, -label.suffix.length)) + pen(esc(label.suffix));
  } else if (hl?.route) {
    // the state and the prefix, with the fourth digit when the row names it
    const head = label.prefix === null || hl.route === 'all' ? label.routing
      : [label.state, label.prefix].filter(Boolean).join(' ') + (hl.route === 'digit' && label.digit !== null ? ` ${label.digit}` : '');
    routing = label.routing.startsWith(head) ? pen(esc(head)) + esc(label.routing.slice(head.length)) : pen(routing);
  }
  const service = hl?.service ? pen(esc(label.service)) : esc(label.service);
  return `
    <div class="sl" role="group" aria-label="${esc(`${label.service}, ${label.routing}`)}">
      <div class="sl-top">
        <span>SORT QUIZ PRACTICE<br>100 EXAMPLE WAY<br>ANYTOWN</span>
        <span class="sl-top-right"><b>${esc(label.weight)}&nbsp;&nbsp;1 OF 1</b></span>
      </div>
      <div class="sl-ship">
        <small>SHIP TO:</small>
        <p>${esc(label.name)}<br>${esc(label.street)}</p>
        <p class="sl-city">${hl?.city ? pen(esc(label.city)) : esc(label.city)}</p>
      </div>
      <div class="sl-route">
        <span class="sl-maxi" aria-hidden="true"><i></i></span>
        <span class="sl-code"><strong>${routing}</strong><i class="sl-bars" aria-hidden="true"></i></span>
      </div>
      <div class="sl-svc">
        <span><strong>${service}</strong><small>TRACKING #: ${esc(label.tracking)}</small></span>
        <b>${hl?.mark ? pen(esc(label.mark)) : esc(label.mark)}</b>
      </div>
      <div class="sl-big" aria-hidden="true"><i class="sl-bars"></i></div>
      <div class="sl-foot"><span>BILLING: P/P</span><span>NOT A REAL LABEL</span></div>
    </div>`;
}
