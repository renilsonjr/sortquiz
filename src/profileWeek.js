// The Profile's "Last 7 days" and "Milestones" -- the parts with no DOM and
// no network. Everything here is worked out from reads the app already
// makes: the account's own Ranked history, its stats, its chart progress,
// and this device's Practice log. Nothing new is stored anywhere.

const DAY_MS = 24 * 60 * 60 * 1000;

// Midnight at the start of a moment's day, in the device's own time zone:
// "today" on the profile is the day on the player's phone.
function dayStart(moment) {
  const day = new Date(moment);
  day.setHours(0, 0, 0, 0);
  return day.getTime();
}

// The last seven days, today included: how many Ranked quizzes were scored,
// how many Practice sessions this device finished, and which of the days had
// either. `history` is GET /api/ranked/history (settled_at as ISO text);
// `practices` is the Shift log (takenAt in milliseconds). Entries with a
// date that does not parse, or outside the window, are left out.
export function weekSummary(history, practices, now = Date.now()) {
  const today = dayStart(now);
  const first = today - 6 * DAY_MS;
  const days = Array.from({ length: 7 }, () => false);
  const slot = (moment) => {
    const start = dayStart(moment);
    if (Number.isNaN(start) || start < first || start > today) return -1;
    return Math.round((start - first) / DAY_MS);
  };
  let ranked = 0;
  for (const entry of history ?? []) {
    const index = slot(Date.parse(entry?.settled_at));
    if (index < 0) continue;
    ranked += 1;
    days[index] = true;
  }
  let practised = 0;
  for (const entry of practices ?? []) {
    const index = slot(Number(entry?.takenAt));
    if (index < 0) continue;
    practised += 1;
    days[index] = true;
  }
  return {
    ranked,
    practised,
    days,
    daysPlayed: days.filter(Boolean).length,
    // The moment each of the seven days starts, oldest first, for the
    // weekday letters under the dots.
    starts: days.map((_, index) => first + index * DAY_MS),
  };
}

// Four things a player reaches in order of effort, each decided from data
// the server already answers with. A read that failed leaves its milestone
// unearned rather than guessed.
export function milestones({ stats, entry, progress }) {
  const mastered = Number(progress?.mastered) || 0;
  const total = Number(progress?.total) || 0;
  const half = Math.ceil(total / 2);
  const list = [
    { key: 'first', label: 'First Quiz Cup quiz', earned: Boolean(stats?.best_ranked) },
    { key: 'chart', label: 'Half the chart', earned: total > 0 && mastered >= half },
    { key: 'bronze', label: 'Out of Iron', earned: Boolean(entry?.badge) && entry.badge !== 'Iron' },
    { key: 'top', label: 'Top 10', earned: stats?.place != null && stats.place <= 10 },
  ];
  const next = list.find((item) => !item.earned) ?? null;
  // Only the chart has a distance the page can state exactly.
  const toGo = next?.key === 'chart' && total > 0 ? half - mastered : null;
  return { list, next, toGo };
}
