// Challengers in the top 3 have to keep playing (#640): three days in a row without a
// completed Quiz Cup quiz cost 150 points. The server counts the days and
// takes the points (backend/ranked/top3.py); this only puts it in words.
// No network and no state here: the screens hand over what they read.

import { longDate } from './seasonNotice.js';

// A loss is written at midnight, as the third day ends. It is told as that
// day, not as the one that had just begun.
const dayOf = (lostAt, locale) => longDate(new Date(lostAt).getTime() - 1, locale);

// What Home's bubble says, or null to say nothing. `body` is
// GET /api/ranked/top3. A loss comes before a warning: it already happened.
export function top3BubbleCopy(body, { t, language }) {
  if (body?.loss) {
    const { points_before: before, points_after: after } = body.loss;
    return {
      kind: 'loss',
      title: t('You lost {n} points', { n: language.number(before - after) }),
      text: t('You were a Challenger in the top 3 and went 3 days without completing a quiz. Your balance went from {before} to {after}.', {
        before: language.number(before), after: language.number(after),
      }),
    };
  }
  if (body?.warning) {
    const n = language.number(body.warning.points);
    return {
      kind: 'warning',
      title: t('Play today or lose {n} points', { n }),
      text: t('You are a Challenger in the top 3, and this is day 3 without a quiz. Complete one Quiz Cup quiz before midnight Eastern to keep your points.'),
    };
  }
  return null;
}

// The rule under the podium, and who it has just cost points. `rule` is the
// leaderboard's `top3`, null in a season without the rule.
export function top3RuleMarkup(rule, { t, esc, language }) {
  if (!rule) return '';
  const lines = rule.losses.map((loss) => `<li>${esc(t('{name} lost {n} points on {date}', {
    name: loss.username, n: language.number(loss.points), date: dayOf(loss.lost_at, language.locale),
  }))}</li>`).join('');
  return `
    <div class="top3-rule">
      <p>${esc(t('For a Challenger in the top 3, {days} days without completing a quiz cost {n} points.', { days: rule.days, n: rule.loss }))}</p>
      ${lines ? `<ul>${lines}</ul>` : ''}
    </div>`;
}

// The losses of one phase, as rows for the private history list.
export function top3HistoryRows(body, phase) {
  return (body?.losses ?? [])
    .filter((loss) => loss.phase === phase)
    .map((loss) => ({ top3: true, adjustment: loss.points_after - loss.points_before, settled_at: loss.lost_at }));
}

export { dayOf as top3LossDay };
