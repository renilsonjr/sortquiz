// The notice board, as it is read: on a supervisor's Home, on the owner's,
// and since 2026-12-05 on a player's, for the notices written for everyone.
// One drawing for all three, so the board looks the same to whoever reads
// it. No network here: the caller reads GET /api/supervisor/notices, which
// already returns only what that account may see.
//
// The text is escaped and its line breaks are kept by the stylesheet
// (.sv-body), so a list of hours stays a list.

const MEGAPHONE = '<svg class="ill" viewBox="0 0 36 36" aria-hidden="true"><path class="gold" d="M6 14h6l12-7v22l-12-7H6z"/><path class="ink" d="M11 22l2 8h4l-2-8M28 13a6 6 0 0 1 0 10"/></svg>';

// A pinned notice is a card with the megaphone; the others are a short
// list, one line each, that opens to the whole text. An empty board
// returns an empty string, for the caller to say so or to stay quiet.
export function noticeBoardMarkup(notices, { t, esc, language, fold = false }) {
  const posted = (notice) => esc(t('Posted {date}', { date: language.date(notice.created_at) }));
  const card = (notice) => `
        <article class="oh-note">${MEGAPHONE}
          <b>${esc(notice.title)}</b>
          ${notice.body ? `<p class="sv-body">${esc(notice.body)}</p>` : ''}
          <span class="sv-meta">${notice.pinned ? `${esc(t('Pinned'))} · ` : ''}${posted(notice)}</span>
        </article>`;
  const brief = (notice) => `
          <details class="oh-brief">
            <summary><i class="oh-dot" aria-hidden="true"></i><span><b>${esc(notice.title)}</b>${notice.body ? `<small class="oh-clip">${esc(notice.body)}</small>` : ''}</span></summary>
            ${notice.body ? `<p class="sv-body">${esc(notice.body)}</p>` : ''}
            <span class="sv-meta">${posted(notice)}</span>
          </details>`;
  const list = notices ?? [];
  // A player's Home has the Quiz Cup card to keep on the first screen, so it
  // draws one notice whole (the board's first: pinned, else the newest) and
  // folds every other one behind a single line. Nothing written for players
  // is left out, pinned or not.
  if (fold) {
    if (list.length === 0) return '';
    const [first, ...others] = list;
    return card(first) + (others.length ? `
        <details class="oh-more">
          <summary>${esc(t('More notices ({count})', { count: others.length }))}</summary>
          <div class="oh-briefs">${others.map(brief).join('')}</div>
        </details>` : '');
  }
  const pinned = list.filter((notice) => notice.pinned);
  const rest = list.filter((notice) => !notice.pinned);
  return pinned.map(card).join('')
    + (rest.length ? `<div class="oh-briefs">${rest.map(brief).join('')}</div>` : '');
}
