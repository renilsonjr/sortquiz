// The bag chart (#615, #616): a yellow bag with a label sewn on it, and the
// belt it goes to. The rows are the owner's (2026-12-10) and every one is
// Hard. The Quiz Cup's own questions are on the server
// (ranked_bank/bag_chart.py); this file draws the bag and holds the cards of
// the Practice test. A test keeps the two lists the same.

import { STATE_NAMES, STATE_NAMES_ES } from './chart.js?v=chart-destination-20261108-r2';

// hub, sort, city, state, ZIP, belt
export const BAG_ROWS = [
  ['SPRINGFIELD', 'SUNRISE', 'W SPRINGFIELD', 'MA', '01100', 'GOLD'],
  ['CHELMSFORD', 'TWILIGHT', 'CHELMSFORD', 'MA', '01800', 'BLUE'],
  ['HARTFORD', 'NIGHT', 'HARTFORD', 'CT', '06100', 'GOLD'],
  ['MEADOWLANDS', 'NIGHT', 'SECAUCUS', 'NJ', '07000', 'BLUE'],
  ['EWR7 AMAZON RET', 'MORNING', 'AVENEL', 'NJ', '07001', 'BLUE'],
  ['MMU9 AMAZON RET', 'MORNING', 'TETERBORO', 'NJ', '07608', 'RED'],
  ['BAYONNE', 'NIGHT', 'BAYONNE', 'NJ', '07690', 'RED'],
  ['ALBANY', 'NIGHT', 'ALBANY', 'NY', '12200', 'GOLD'],
  ['BUFFALO HUB', 'NIGHT', 'BUFFALO', 'NY', '14200', 'ORANGE'],
  ['EAST ZONE REGIONAL HUB', 'SUNRISE', 'MIDDLETOWN', 'PA', '17203-0103', 'YELLOW'],
  ['EAST ZONE REGIONAL HUB', 'NIGHT', 'MIDDLETOWN', 'PA', '17203-0503', 'GREEN'],
  ['BETHLEHEM HUB', 'NIGHT', 'BETHLEHEM', 'PA', '18000', 'GREEN'],
  ['BURTONSVILLE', 'NIGHT', 'BURTONSVILLE', 'MD', '20700', 'YELLOW'],
  ['MEBANE HUB', 'TWILIGHT', 'MEBANE', 'NC', '27535', 'YELLOW'],
  ['FOREST PARK', 'NIGHT', 'FOREST PARK', 'GA', '30500', 'BLUE'],
  ['JACKSONVILLE', 'DAY', 'JACKSONVILLE', 'FL', '32200', 'PINK'],
  ['MONTGOMERY HUB', 'DAY', 'MONTGOMERY', 'AL', '36000', 'BLUE'],
  ['WHITES CREEK', 'TWILIGHT', 'WHITES CREEK', 'TN', '37100', 'BROWN'],
  ['JACKSON HUB', 'TWILIGHT', 'JACKSON', 'MS', '39200', 'BLUE'],
  ['LEXINGTON', 'NIGHT', 'LEXINGTON', 'KY', '40500', 'BROWN'],
  ['LEXINGTON-SOUTH', 'SUNRISE', 'LEXINGTON', 'KY', '40560', 'BROWN'],
  ['COLUMBUS', 'TWILIGHT', 'COLUMBUS', 'OH', '43200', 'ORANGE'],
  ['NORTH BALTIMORE HUB', 'TWILIGHT', 'NORTH BALTIMORE', 'OH', '43590', 'RED'],
  ['INDY 81ST', 'NIGHT', 'INDIANAPOLIS', 'IN', '46200', 'ORANGE'],
  ['CACH', 'DAY', 'HODGKINS', 'IL', '60500', 'ORANGE'],
  ['CACH', 'SUNRISE', 'HODGKINS', 'IL', '60500', 'BROWN'],
  ['JEFFERSON ST', 'SUNRISE', 'JEFFERSON ST', 'IL', '60600', 'YELLOW'],
  ['EARTH CITY', 'NIGHT', 'EARTH CITY', 'MO', '63000', 'BLUE'],
  ['LENEXA', 'TWILIGHT', 'LENEXA', 'KS', '66200', 'BLUE'],
  ['LITTLE ROCK', 'NIGHT', 'LITTLE ROCK', 'AR', '72200', 'BLUE'],
  ['DALLAS', 'NIGHT', 'DALLAS', 'TX', '75200', 'BLUE'],
  ['SWEETWATER HOUSTON', 'DAY', 'HOUSTON', 'TX', '77000', 'BLUE'],
  ['GOODYEAR HUB', 'NIGHT', 'GOODYEAR', 'AZ', '85600', 'BLUE'],
  ['ALBUQUERQUE', 'NIGHT', 'ALBUQUERQUE', 'NM', '87100', 'BLUE'],
  ['EMPIRE BUILDING', 'TWILIGHT', 'RIVERSIDE', 'CA', '91100', 'RED'],
  ['NORTH BAY HUB', 'DAY', 'RICHMOND', 'CA', '94800', 'BROWN'],
  ['SADDLE BROOK', 'NIGHT', 'SADDLE BROOK', 'NJ', '07500', 'BLUE'],
];

// The rows of the Sort chart's Bags tab that match what was typed. Every word
// has to be found: the hub, the sort, the city, the belt, the state (its two
// letters or its name in either language), or the start of the ZIP.
export function searchBags(input = '') {
  const plain = (value) => String(value).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase();
  const words = plain(input).split(/[\s,·]+/).filter(Boolean);
  return BAG_ROWS.filter(([hub, sort, city, state, zip, belt]) => {
    const names = plain([hub, sort, city, STATE_NAMES[state], STATE_NAMES_ES[state], belt].join(' '));
    return words.every((word) => {
      if (/^\d[\d-]*$/.test(word)) return zip.startsWith(word) || hub.includes(word);
      return STATE_NAMES[word] ? state === word : names.includes(word);
    });
  });
}

// What it is, in words. The same in both languages: it is what the label says.
export function hubBagTitle(bag) {
  return `${bag.hub} ${bag.sort} · ${bag.state} ${bag.zip}`;
}

// The bag, yellow like the real one: BAG across the top, a mesh pocket and
// a patch sewn on with the label. No carrier name, and it says it is not a
// real label, like the package label (src/label.js). Nothing on it but the
// hub, the sort and the address decides anything.
// #633: `hl`: once answered, the highlighter runs over the SORT TO lines and the ZIP.
export function hubBagMarkup(bag, esc, hl = false) {
  const pen = (text) => (hl ? `<mark class="s2-hl">${esc(text)}</mark>` : esc(text));
  const bin = 100 + [...bag.zip].reduce((sum, char) => sum + char.charCodeAt(0), 0);
  return `<div class="hub-bag" role="img" aria-label="${esc(`BAG. SORT TO ${bag.hub}, ${bag.sort}. ${bag.city}, ${bag.state} ${bag.zip}`)}">
    <div class="hub-bag-name">BAG</div>
    <div class="hub-bag-mesh"><div class="hub-bag-patch"><div class="hub-bag-label">
      <div class="hb-top"><div><span>SORT TO:</span><p class="hb-hub">${pen(bag.hub)}</p><p class="hb-sort">${pen(bag.sort)}</p></div><span class="hb-bin">BIN#: ${bin}<br>BAG SEQ#: 1<br>PIECES: 5</span></div>
      <p class="hb-city">${esc(bag.city)} <span>${pen(`${bag.state} ${bag.zip}`)}</span></p>
      <div class="hb-code"><i class="sl-bars"></i></div>
      <div class="hb-foot"><span>GROUND</span><small>NOT A REAL LABEL</small></div>
    </div></div></div>
  </div>`;
}

// --- Practice ---------------------------------------------------------------

const CARDS = BAG_ROWS.map(([hub, sort, city, state, zip, belt], i) => {
  const rivals = BAG_ROWS.filter((row) => row[0] === hub && row[5] !== belt);
  return {
    id: `bag-${i}`, svc: 'GND', state, code: zip, belt,
    package: { kind: 'hub_bag', hub, sort, city, state, zip },
    why: `Bag chart: ${hub} ${sort}, ${state} ${zip}, goes to ${belt}.${rivals.map((row) => ` The ${row[1]} sort goes to ${row[5]}.`).join('')}`,
    whyEs: `Tabla de bolsas: ${hub} ${sort}, ${state} ${zip}, va a ${belt}.${rivals.map((row) => ` El sort ${row[1]} va a ${row[5]}.`).join('')}`,
    confusions: rivals.map((row) => row[5]), tags: ['bag-chart'],
  };
});

export const BAG_DECK = {
  id: 'bag-chart', name: 'Bag chart', sort: 'Twilight',
  blurb: 'Read the hub, the sort and the ZIP on the bag',
  verified: true, questionCount: 10, cards: CARDS,
};

// Ten different bags. createRun shuffles.
export function selectBagCards(rand = Math.random) {
  const pool = [...CARDS];
  return Array.from({ length: BAG_DECK.questionCount }, () => pool.splice(Math.floor(rand() * pool.length), 1)[0]);
}
