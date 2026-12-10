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

// The four groups every chart row falls into, in the order the screen shows
// them: best first, and the rows not yet rated last.
export const STATUSES = ['strong', 'learning', 'weak', 'new'];

// Every row, sorted into its group. Inside a group the rows are in the order
// that is useful there: the weakest first where there is work to do, the
// most answered first among the strong, and chart order for the rest.
export function groupRows(rows) {
  const groups = { strong: [], learning: [], weak: [], new: [] };
  for (const row of rows ?? []) (groups[row.status] ?? groups.new).push(row);
  const weakestFirst = (a, b) => rowShare(a) - rowShare(b) || b.seen - a.seen;
  groups.weak.sort(weakestFirst);
  groups.learning.sort(weakestFirst);
  groups.strong.sort((a, b) => b.seen - a.seen || rowShare(b) - rowShare(a));
  return groups;
}

// "GOLD", "ORANGE" -> "Gold / Orange". Belt names are routing words and are
// not translated anywhere in the app.
export function beltList(row) {
  return (row?.belts ?? [])
    .map((belt) => belt.charAt(0) + belt.slice(1).toLowerCase())
    .join(' / ');
}

// A row as the chart names it. "*" is the chart's own mark for every
// state, so those rows are named by their code alone.
export function rowName(row, t, language) {
  const code = row.code.startsWith('ends ')
    ? t('ends in {suffix}', { suffix: row.code.slice(5) })
    : row.code;
  if (row.state === '*') return code;
  // A rule about the address, not the routing code: "OH 452 · KY address".
  if (row.state.endsWith(' address')) {
    return `${code} · ${t('{state} address', { state: row.state.slice(0, -' address'.length) })}`;
  }
  return `${row.state} ${code}`;
}

// A stable key for a row, for the page to tell rows apart.
export function rowKey(row) {
  return `${row.state}|${row.code}`;
}
