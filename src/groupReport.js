// The owner's group report (#610): how the whole group is doing in Quiz
// Cup, drawn for a phone and for a printed page.
//
// Pure markup from what GET /ranked/owner/group-report sends. That body is
// sums only -- no name, tag or account id -- so nothing here can show one
// person, and nothing here tries to. A week the server sent without a
// percentage (fewer than `min_players` people played) is drawn as a gap.
import { beltList, rowName } from './chartProgress.js';

// The charts share one frame, in SVG user units. Text is set in the same
// units, so it scales with the chart and stays legible at 320px wide.
const W = 320;
const H = 136;
// Room over the plot for the number on the tallest bar, or on a week at 100%.
const TOP = 22;
const BOTTOM = 22;
const PLOT = H - TOP - BOTTOM;

// "2026-12-07" names a day, not a moment: read it as UTC and print it as
// UTC, or a browser west of Greenwich would show the Sunday before.
export function weekLabel(weekStart, locale) {
  const when = new Date(`${weekStart}T00:00:00Z`);
  if (Number.isNaN(when.getTime())) return '';
  return when.toLocaleDateString(locale, { month: 'short', day: 'numeric', timeZone: 'UTC' });
}

function longDay(weekStart, locale, addDays = 0) {
  const when = new Date(`${weekStart}T00:00:00Z`);
  if (Number.isNaN(when.getTime())) return '';
  when.setUTCDate(when.getUTCDate() + addDays);
  return when.toLocaleDateString(locale, { year: 'numeric', month: 'short', day: 'numeric', timeZone: 'UTC' });
}

function slot(count) {
  return W / Math.max(count, 1);
}

function weekAxis(weeks, locale, esc) {
  const step = slot(weeks.length);
  return weeks.map((week, index) => `<text class="gr-axis" x="${(index + 0.5) * step}" y="${H - 6}" text-anchor="middle">${esc(weekLabel(week.week_start, locale))}</text>`).join('');
}

// One bar per week, each with its number on top. The tallest bar fills the
// plot; a week of zero keeps its place as a thin baseline mark.
export function barChart(weeks, key, { esc, locale, label }) {
  const step = slot(weeks.length);
  const top = Math.max(1, ...weeks.map((week) => week[key] ?? 0));
  const bars = weeks.map((week, index) => {
    const value = week[key] ?? 0;
    const height = value === 0 ? 1 : Math.max(2, Math.round((value / top) * PLOT));
    const x = index * step + step * 0.2;
    const y = TOP + PLOT - height;
    return `<rect class="gr-bar${value === 0 ? ' is-empty' : ''}" x="${x}" y="${y}" width="${step * 0.6}" height="${height}" rx="2"/>`
      + `<text class="gr-value" x="${(index + 0.5) * step}" y="${y - 4}" text-anchor="middle">${value}</text>`;
  }).join('');
  return `<svg class="gr-chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(label)}">${bars}${weekAxis(weeks, locale, esc)}</svg>`;
}

// The share of correct answers, week by week, on a fixed 0-100 scale so two
// reports can be laid side by side. Only neighbouring weeks are joined: a
// week with no percentage breaks the line instead of being bridged.
export function lineChart(weeks, { esc, locale, label }) {
  const step = slot(weeks.length);
  const point = (week, index) => ({
    x: (index + 0.5) * step,
    y: TOP + PLOT - (week.accuracy / 100) * PLOT,
    value: week.accuracy,
  });
  const grid = [0, 50, 100].map((mark) => {
    const y = TOP + PLOT - (mark / 100) * PLOT;
    return `<line class="gr-grid" x1="0" x2="${W}" y1="${y}" y2="${y}"/>`;
  }).join('');
  let lines = '';
  let dots = '';
  weeks.forEach((week, index) => {
    if (week.accuracy === null || week.accuracy === undefined) return;
    const here = point(week, index);
    const before = weeks[index - 1];
    if (before && before.accuracy !== null && before.accuracy !== undefined) {
      const from = point(before, index - 1);
      lines += `<line class="gr-line" x1="${from.x}" y1="${from.y}" x2="${here.x}" y2="${here.y}"/>`;
    }
    const labelY = here.y - 7;
    dots += `<circle class="gr-dot" cx="${here.x}" cy="${here.y}" r="3.5"/>`
      + `<text class="gr-value" x="${here.x}" y="${labelY}" text-anchor="middle">${here.value}%</text>`;
  });
  return `<svg class="gr-chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(label)}">${grid}${lines}${dots}${weekAxis(weeks, locale, esc)}</svg>`;
}

export function groupReportMarkup(body, { t, esc, language }) {
  const weeks = body.weeks ?? [];
  const locale = language.locale;
  const missed = body.missed_rows ?? [];
  const percent = (value) => (value === null || value === undefined ? '—' : `${value}%`);
  const period = weeks.length
    ? t('{from} to {to}', {
      from: longDay(weeks[0].week_start, locale),
      to: longDay(weeks[weeks.length - 1].week_start, locale, 6),
    })
    : '';
  const head = `
    <div class="gr-print-head">
      <strong>${esc(t('Sort Quiz · Group report'))}</strong>
      <span>${esc(period)}</span>
      <span>${esc(t('Made on {date}', { date: language.date(body.generated_at) }))}</span>
    </div>
    <p class="lab-intro">${esc(t('Quiz Cup, the last {weeks} weeks. Group totals only: no names.', { weeks: body.weeks_covered }))}</p>
    <dl class="gr-tiles">
      <div><dt>${esc(t('Accounts'))}</dt><dd>${body.accounts}</dd></div>
      <div><dt>${esc(t('Played'))}</dt><dd>${body.players}</dd></div>
      <div><dt>${esc(t('Quizzes'))}</dt><dd>${body.quizzes}</dd></div>
      <div><dt>${esc(t('Accuracy'))}</dt><dd>${percent(body.accuracy)}</dd></div>
    </dl>`;
  if (!body.quizzes) {
    return `<div class="gr-report">${head}<p class="lab-intro">${esc(t('No Quiz Cup games in the last {weeks} weeks.', { weeks: body.weeks_covered }))}</p></div>`;
  }
  const chart = { esc, locale };
  const table = `
    <table class="gr-table">
      <thead><tr><th scope="col">${esc(t('Week of'))}</th><th scope="col">${esc(t('Played'))}</th><th scope="col">${esc(t('Quizzes'))}</th><th scope="col">${esc(t('Accuracy'))}</th></tr></thead>
      <tbody>${weeks.map((week) => `<tr><th scope="row">${esc(weekLabel(week.week_start, locale))}</th><td>${week.players}</td><td>${week.quizzes}</td><td>${percent(week.accuracy)}</td></tr>`).join('')}</tbody>
    </table>`;
  const rows = missed.length === 0
    ? `<p class="lab-intro">${esc(t('No chart row stands out yet. A row is listed after {answers} answers from at least {players} people.', { answers: body.min_row_answers, players: body.min_players }))}</p>`
    : `<ol class="gr-missed">${missed.map((row) => `
        <li>
          <span class="gr-row-name"><b>${esc(rowName(row, t, language))}</b><small>${esc(beltList(row))}</small></span>
          <span class="gr-meter" aria-hidden="true"><i style="width:${row.miss_rate}%"></i></span>
          <span class="gr-row-n"><b>${row.miss_rate}%</b><small>${esc(t('{missed} of {seen}', { missed: row.missed, seen: row.seen }))}</small></span>
        </li>`).join('')}</ol>`;
  return `<div class="gr-report">${head}
    <section class="gr-block gr-half">
      <h2>${esc(t('People who played, by week'))}</h2>
      ${barChart(weeks, 'players', { ...chart, label: t('People who played, by week') })}
    </section>
    <section class="gr-block gr-half">
      <h2>${esc(t('Quizzes finished, by week'))}</h2>
      ${barChart(weeks, 'quizzes', { ...chart, label: t('Quizzes finished, by week') })}
    </section>
    <section class="gr-block">
      <h2>${esc(t('Correct answers, by week'))}</h2>
      ${lineChart(weeks, { ...chart, label: t('Correct answers, by week') })}
      <p class="gr-note">${esc(t('A week with fewer than {players} players shows no percentage, so the number never points at one person.', { players: body.min_players }))}</p>
    </section>
    <section class="gr-block">
      <h2>${esc(t('Week by week'))}</h2>
      ${table}
    </section>
    <section class="gr-block">
      <h2>${esc(t('Where the group misses'))}</h2>
      <p class="gr-note">${esc(t('The chart rows answered wrong most often: the share missed, and how many answers that is.'))}</p>
      ${rows}
    </section>
  </div>`;
}
