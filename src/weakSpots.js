// Practice my weak spots -- a short Practice round built from the chart rows
// a player's Ranked answers say they struggle with. No DOM and no network:
// the rows come from GET /api/ranked/progress, the cards from the Practice
// decks the app already ships. Nothing here touches Ranked.
import { needsWork } from './chartProgress.js';

// How many cards a round has, and how many rows it starts from. Short on
// purpose: a round a player finishes is worth more than one they abandon.
export const WEAK_SPOTS_ROUND = 8;
export const WEAK_SPOTS_ROWS = 3;

// Nearly half the chart rows have a single Practice card (a row that reads
// the same on every service is asked once). Three such rows would make a
// three-question round, so the round reaches further down the list of weak
// rows until it is full; and below this many cards it is not offered at all,
// because a one-question round teaches nothing.
export const WEAK_SPOTS_MIN = 3;

// The chart writes "every state" as "*"; the Practice cards spell it out.
function sameState(rowState, cardState) {
  return (rowState === '*' ? 'All states' : rowState) === cardState;
}

// The Practice cards that ask about one chart row. A rule about the address
// ("KY address", "OH 452") is a row of its own on the server, so its cards
// are the ones carrying that address, and such a card never counts for the
// ZIP range its routing code falls in.
export function cardsForRow(row, cards) {
  const address = / address$/.test(row.state) ? row.state.slice(0, -' address'.length) : null;
  const seen = new Set();
  return (cards ?? []).filter((card) => {
    const fits = address
      ? card.addressState === address && `${card.state} ${card.code}` === row.code
      : !card.destinationModifier && !card.addressState && sameState(row.state, card.state) && card.code === row.code;
    // The same question lives in several decks under ids of its own (the
    // Basic and Hard levels both ask Ground rows), so a question is told
    // apart by what it asks, not by its id.
    const asks = `${card.svc}|${card.state}|${card.code}|${card.destinationModifier ?? ''}|${card.addressState ?? ''}`;
    if (!fits || seen.has(asks)) return false;
    seen.add(asks);
    return true;
  });
}

function shuffled(items, rand) {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

// The round: the weakest rows that have Practice cards, and cards dealt to
// them in turn so no row crowds the others out. Returns null when there is
// too little to practise -- no row needs work, or the ones that do have
// fewer than WEAK_SPOTS_MIN cards between them.
export function weakSpotRound(rows, cards, { size = WEAK_SPOTS_ROUND, rand = Math.random } = {}) {
  const targets = [];
  let available = 0;
  for (const row of needsWork(rows, Infinity)) {
    if (targets.length >= WEAK_SPOTS_ROWS && available >= size) break;
    const pool = shuffled(cardsForRow(row, cards), rand);
    if (!pool.length) continue;
    targets.push({ row, pool });
    available += pool.length;
  }
  if (available < WEAK_SPOTS_MIN) return null;
  const picked = [];
  const used = new Set();
  for (let turn = 0; picked.length < size; turn++) {
    let dealt = false;
    for (const target of targets) {
      const card = target.pool[turn];
      if (!card || used.has(card.id) || picked.length >= size) continue;
      used.add(card.id);
      picked.push(card);
      dealt = true;
    }
    if (!dealt) break;
  }
  // Only the rows that got a card are named: with a full round, a row
  // reached last may have been dealt nothing.
  const dealt = new Set(picked);
  return {
    rows: targets.filter((target) => target.pool.some((card) => dealt.has(card))).map((target) => target.row),
    cards: picked,
  };
}
