// Chart progress -- the parts with no DOM and no network. The server sends
// every chart row with the player's tally (GET /api/ranked/progress); these
// pick what the screens show first.

// A row's correct share as a whole percentage. A row with no answers is 0.
export function rowShare(row) {
  const seen = Number(row?.seen) || 0;
  return seen ? Math.round(((Number(row.correct) || 0) / seen) * 100) : 0;
}

// The rows the player should work on: rated rows that are not strong, the
// lowest share first. Between equal shares the row with more answers leads,
// because more answers make the same share a surer sign.
export function needsWork(rows, limit = 3) {
  return (rows ?? [])
    .filter((row) => row.status === 'weak' || row.status === 'learning')
    .sort((a, b) => rowShare(a) - rowShare(b) || b.seen - a.seen)
    .slice(0, limit);
}

// The rows the player knows best: strong rows, the most answered first.
export function known(rows, limit = 3) {
  return (rows ?? [])
    .filter((row) => row.status === 'strong')
    .sort((a, b) => b.seen - a.seen || rowShare(b) - rowShare(a))
    .slice(0, limit);
}

// "GOLD", "ORANGE" -> "Gold / Orange". Belt names are routing words and are
// not translated anywhere in the app.
export function beltList(row) {
  return (row?.belts ?? [])
    .map((belt) => belt.charAt(0) + belt.slice(1).toLowerCase())
    .join(' / ');
}

// A stable key for a row, for the page to tell rows apart.
export function rowKey(row) {
  return `${row.state}|${row.code}`;
}
