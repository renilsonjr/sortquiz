// What the top three of a season win (#621). The server says which, by
// season (launch.PRIZES): Season 1 the UPS hat, Season 2 a sweatshirt, which
// the owner has not made final. The words are English here and Spanish in
// i18n.js, like every other sentence.

export const PRIZES = {
  hat: { image: 'assets/prize-hat.svg', name: 'UPS hat', howTo: 'How to win a free hat', wentTo: 'The three UPS hats went to:' },
  sweatshirt: { image: 'assets/prize-sweatshirt.svg', name: 'Sweatshirt', howTo: 'How to win a free sweatshirt', wentTo: 'The three sweatshirts went to:' },
};

const KEPT = 'sortQuiz.prize.v1';

export function prizeOf(key) {
  return PRIZES[key] ?? PRIZES.hat;
}

// The last prize the server named, so the first paint of Home is already
// right; null when this phone has not been told yet.
export function keptPrize(storage = globalThis.localStorage) {
  try { return PRIZES[storage?.getItem(KEPT)] ? storage.getItem(KEPT) : null; } catch { return null; }
}

export function keepPrize(key, storage = globalThis.localStorage) {
  if (!PRIZES[key]) return;
  try { storage?.setItem(KEPT, key); } catch { /* the next read says it again */ }
}
