// Temporary chart changes, on the phone.
//
// The official chart is src/chart.js and never changes here. The server
// names the rows that go to another belt today (GET /api/chart-changes),
// and this file lays them over the chart for whoever draws it: the Sort
// chart, the Practice tests, Handler and Loader. Quiz Cup is not one of
// them: the server leaves those rows out of its draw.
//
// Without an answer from the server the official chart applies, and a
// change stops by itself at the end of its last day even if the phone is
// offline by then.
import { BELTS } from './belts.js';
import { CHART } from './chart.js?v=chart-destination-20261108-r2';
import { LEVEL_DECKS, selectLevelCards } from './levels.js?v=sort-change-20261116-r1';

export const CHANGE_SERVICES = {
  GND: 'Ground', NDA: 'Next Day Air', '2DA': '2 Day Air', '3DS': '3 Day Select',
};
const REFRESH_MS = 5 * 60 * 1000;

let changes = [];
let askedAt = -Infinity;

// The chart writes ranges with an en dash and the hand-written cards with a
// hyphen; they are the same code. "*" is spelled out on a card.
const plain = (code) => String(code).trim().replace(/\u2013/g, '-');
const cardState = (state) => (state === '*' ? 'All states' : state);
const serviceOf = (svc) => (svc === 'GRD' ? 'GND' : svc);

export function setChartChanges(list) {
  changes = (Array.isArray(list) ? list : []).filter((one) => Array.isArray(one?.services)
    && typeof one.state === 'string' && typeof one.code === 'string' && BELTS.includes(one.belt)
    && Number.isFinite(Date.parse(one.until)));
}

// Asks at most every few minutes unless told to. A failed read keeps what
// the phone already had.
export async function loadChartChanges(read, { force = false, now = Date.now() } = {}) {
  if (!force && now - askedAt < REFRESH_MS) return;
  askedAt = now;
  const body = await read('/chart-changes');
  if (Array.isArray(body?.changes)) setChartChanges(body.changes);
}

const live = (now = Date.now()) => changes.filter((one) => now < Date.parse(one.until));

// The fourth digits a code names: "078 9" names 9, "575 3-6" names 3 to 6.
// null when it names none, which is every digit of its prefixes.
function reach(code) {
  const match = /^(\d{3})(?:-(\d{3})| (\d)(?:-(\d))?)?$/.exec(plain(code));
  if (!match) return null;
  const [, from, to, digit, last] = match;
  return {
    from: Number(from), to: Number(to ?? from),
    digits: digit === undefined ? null : [Number(digit), Math.max(Number(digit), Number(last ?? digit))],
  };
}

function overlap(left, right) {
  const a = reach(left);
  const b = reach(right);
  if (!a || !b) return plain(left) === plain(right);
  if (a.from > b.to || b.from > a.to) return false;
  return !a.digits || !b.digits || (a.digits[0] <= b.digits[1] && b.digits[0] <= a.digits[1]);
}

function officialRow(service, state, code) {
  const section = CHART[service];
  return section && [...section.main, ...section.exceptions]
    .find((row) => row[0] === state && plain(row[1]) === plain(code));
}

// The changes of one service, each with the official belt of its row.
function changesOn(service, now) {
  return live(now)
    .filter((one) => one.services.some((svc) => CHANGE_SERVICES[svc] === service))
    .map((one) => ({ ...one, official: officialRow(service, one.state, one.code)?.[2] }))
    .filter((one) => one.official && one.official !== one.belt);
}

// A note can speak about another row ("376–378 is BLUE", "overrides
// BROWN"). Once that row has moved the note is wrong, so it is not shown.
function noteHolds(note, code, moved) {
  return !moved.some((one) => plain(note).includes(plain(one.code))
    || (overlap(code, one.code) && note.includes(one.official)));
}

// One service of the chart as it is today: { main, exceptions }, rows as in
// chart.js. A changed row has the new belt and, fifth, { official, lastDay }.
export function chartToday(service, now = Date.now()) {
  const section = CHART[service];
  const moved = section ? changesOn(service, now) : [];
  if (!moved.length) return section;
  const today = (row) => {
    const [state, code, belt, note] = row;
    const change = moved.find((one) => one.state === state && plain(one.code) === plain(code));
    if (change) return [state, code, change.belt, undefined, { official: belt, lastDay: change.last_day }];
    return note && !noteHolds(note, code, moved) ? [state, code, belt] : row;
  };
  return { main: section.main.map(today), exceptions: section.exceptions.map(today) };
}

// A card cut from the chart (levels.js), with today's belt.
function chartCard(card, now) {
  const service = CHANGE_SERVICES[card.svc];
  const section = chartToday(service, now);
  if (section === CHART[service]) return card;
  const row = [...section.main, ...section.exceptions]
    .find(([state, code]) => cardState(state) === card.state && code === card.code);
  if (!row) return card;
  const [state, code, belt, note, change] = row;
  const says = `On the Twilight ${service} chart, ${state} ${code} goes to ${belt}.`;
  if (!change) {
    // only its note may have changed
    return !note && card.tags.includes('exception') ? { ...card, why: says } : card;
  }
  return {
    ...card,
    belt,
    confusions: BELTS.filter((other) => other !== belt && other !== 'CHECK' && other !== 'GREY'),
    why: `Temporary change. ${says} The official belt is ${change.official}.`,
    temporary: change,
  };
}

const HARD_CARDS = LEVEL_DECKS.find((deck) => deck.id === 'level-hard').cards;

// A hand-written card says its belt in its own words, so a change it
// touches takes the card out. The chart's own card for that row, if there
// is one, takes its place.
function touching(card, now) {
  const svc = serviceOf(card.svc);
  // these are decided by something else than the row the code falls in
  if (card.destinationModifier || card.addressState || / [12]S$/.test(card.code)) return null;
  if (card.package && (card.package.kind !== 'box' || card.belt === 'GREY')) return null;
  return live(now).find((one) => (svc === 'ALL' || one.services.includes(svc))
    && (overlap(card.code, one.code) || plain(card.why ?? '').includes(plain(one.code)))) ?? null;
}

export function cardsToday(cards, now = Date.now()) {
  if (!live(now).length) return cards;
  const out = new Map();
  for (const card of cards) {
    if (String(card.id).startsWith('chart-')) {
      out.set(card.id, chartCard(card, now));
      continue;
    }
    const change = touching(card, now);
    if (!change) {
      out.set(card.id, card);
      continue;
    }
    if (card.package) continue;
    const svc = card.svc === 'ALL' ? change.services[0] : serviceOf(card.svc);
    const own = HARD_CARDS.find((one) => one.svc === svc && one.state === cardState(card.state)
      && plain(one.code) === plain(card.code));
    if (own) out.set(own.id, chartCard(own, now));
  }
  return [...out.values()];
}

// The cards of one Practice run. A deck a change left short still gives a
// run, a shorter one, or one from the chart when nothing of its own is left.
export function practiceCards(deck, rand = Math.random, now = Date.now()) {
  let cards = cardsToday(deck.cards, now);
  if (cards === deck.cards) return selectLevelCards(deck, rand);
  if (!cards.length) {
    const services = new Set(deck.cards.map((card) => serviceOf(card.svc)));
    cards = cardsToday(HARD_CARDS.filter((card) => services.has('ALL') || services.has(card.svc)), now);
  }
  const wanted = deck.questionCount ?? deck.practiceRunSize ?? deck.cards.length;
  const size = Math.min(wanted, cards.length);
  try {
    return selectLevelCards({ ...deck, cards, questionCount: size }, rand);
  } catch {
    // too many of one belt for the usual mix
    return [...cards].sort(() => rand() - 0.5).slice(0, size);
  }
}

// The last day as people say it, from "2026-12-28".
export function shortDay(iso, locale) {
  const [year, month, day] = String(iso).split('-').map(Number);
  return new Date(year, month - 1, day).toLocaleDateString(locale, { month: 'short', day: 'numeric' });
}

// The rows a change may move, once each, with the official belt of every
// service that has the row. The rules over the whole chart (1S, 2S, Next
// Day Air Early) and the NJ block that only says CHECK are not rows with a
// belt of their own to move.
export function changeableRows() {
  const found = new Map();
  for (const [svc, service] of Object.entries(CHANGE_SERVICES)) {
    for (const [state, code, belt] of [...CHART[service].main, ...CHART[service].exceptions]) {
      if (belt === 'CHECK' || state === 'Any state' || code === 'ALL 1DA EAM') continue;
      const key = `${state}|${code}`;
      if (!found.has(key)) found.set(key, { state, code, belts: {} });
      found.get(key).belts[svc] = belt;
    }
  }
  return [...found.values()];
}
