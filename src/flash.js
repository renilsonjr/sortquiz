// Flash tests (#567): five questions, each drilling a missort the owner
// picked. A supervisor gives them from the Tests tab; they are not in the
// Practice tab and not in Ranked.
//
// Every card is a row of the chart, taken from the Hard level's cards (the
// full chart with its exceptions), so a Flash test can never say something
// the chart does not. A row that is no longer on the chart stops this file
// from loading instead of dealing a stale answer.
//
// The owner's list, 2026-12-04:
//   * one test with exactly TX 750, CA 900, NY 140, NJ 078 9 and IL 619 on
//     2 Day Air;
//   * the others are variations on the Texas ranges, California, some
//     2 Day Air (OH, MI) and, from New Jersey, only 078 9 and 079 9.
import { LEVEL_DECKS } from './levels.js?v=sort-change-20261116-r1';

const CHART_CARDS = LEVEL_DECKS.find((deck) => deck.id === 'level-hard').cards;

function row(svc, state, code) {
  const card = CHART_CARDS.find((entry) => entry.svc === svc && entry.state === state && entry.code === code);
  if (!card) throw new Error(`Flash test row is not on the chart: ${svc} ${state} ${code}`);
  return card;
}

const TX_GROUND = [row('GND', 'TX', '750–779'), row('GND', 'TX', '780–784'), row('GND', 'TX', '785–799')];
const TX_THREE_DAY = [
  row('3DS', 'TX', '750–768'), row('3DS', 'TX', '769 0'), row('3DS', 'TX', '770–779'),
  row('3DS', 'TX', '780–784'), row('3DS', 'TX', '785–799'),
];
const TEXAS = [...TX_GROUND, ...TX_THREE_DAY];
const CALIFORNIA = [row('GND', 'CA', '900–935'), row('GND', 'CA', '936–961')];
const TWO_DAY = [
  row('2DA', 'OH', '430–459'), row('2DA', 'MI', '480–497'),
  row('2DA', 'IL', '600–619'), row('2DA', 'IL', '620–629'),
];
const NJ_078_9 = row('GND', 'NJ', '078 9');
const NJ_079_9 = row('GND', 'NJ', '079 9');

// A test is five slots. Each slot is the rows one question may come from:
// a slot with one row always asks that row, a slot with several asks one of
// them, and no row is asked twice in a run.
export const FLASH_TESTS = [
  {
    id: 'flash-five', name: 'Flash 1', sort: 'Twilight',
    blurb: 'Five that get missorted: Texas, California, New York, New Jersey and 2 Day Illinois',
    slots: [
      [row('GND', 'TX', '750–779')],
      [row('GND', 'CA', '900–935')],
      [row('GND', 'NY', '140–147')],
      [NJ_078_9],
      [row('2DA', 'IL', '600–619')],
    ],
  },
  {
    id: 'flash-texas', name: 'Texas', sort: 'Twilight',
    blurb: 'Where Texas changes belt, on Ground and on 3 Day Select',
    slots: [TEXAS, TEXAS, TEXAS, TEXAS, TEXAS],
  },
  {
    id: 'flash-ca-2day', name: 'California and 2 Day', sort: 'Twilight',
    blurb: 'Both California ranges, and OH, MI and IL on 2 Day Air',
    slots: [[CALIFORNIA[0]], [CALIFORNIA[1]], TWO_DAY, TWO_DAY, TWO_DAY],
  },
  {
    id: 'flash-mixed', name: 'Flash mix', sort: 'Twilight',
    blurb: 'One Texas, one California, one 2 Day, and New Jersey 078 9 and 079 9',
    slots: [TEXAS, CALIFORNIA, TWO_DAY, [NJ_078_9], [NJ_079_9]],
  },
].map((test) => ({ ...test, verified: true, questionCount: test.slots.length, kind: 'flash' }));

export function flashById(id) {
  return FLASH_TESTS.find((test) => test.id === id) ?? null;
}

// Every row a test may ask, once each, in the order the slots name them.
// The Tests tab shows these so the supervisor sees what the test covers.
export function flashRows(test) {
  const seen = new Set();
  return test.slots.flat().filter((card) => !seen.has(card.id) && seen.add(card.id));
}

// The five cards of one run: one per slot, never the same row twice, in a
// new order each time.
export function selectFlashCards(test, rand = Math.random) {
  const used = new Set();
  const picked = [];
  // the slots with the fewest rows choose first, so a wide slot cannot take
  // the only row a narrow one has
  for (const slot of [...test.slots].sort((left, right) => left.length - right.length)) {
    const free = slot.filter((card) => !used.has(card.id));
    if (free.length === 0) throw new Error(`Not enough rows for ${test.id}`);
    const card = free[Math.floor(rand() * free.length)];
    used.add(card.id);
    picked.push(card);
  }
  for (let i = picked.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [picked[i], picked[j]] = [picked[j], picked[i]];
  }
  return picked;
}
