// The one question a signed-in player may be asked on Home, and the sum of
// the answers as the owner reads it. The server decides which question is
// due (GET /api/feedback/prompt) and keeps the answer; this module only
// draws. Each question is asked once: an answer or a "no thanks" is what
// stops it from coming back, so every button here ends in a request.
//
// Two questions:
//   recommend   0 to 10, with an optional comment. It says, in so many
//               words, that it is about the app and not the label system:
//               people would otherwise grade the system they are learning.
//   ready_*     1 to 5, how ready the player feels to sort. Asked of a new
//               account and again weeks later, the before and the after.

const QUESTIONS = {
  recommend: {
    title: 'Quick question about this app',
    ask: 'How likely are you to recommend Sort Quiz to a new employee?',
    low: 'Not likely',
    high: 'Very likely',
    note: 'This is about the app, not about the label system.',
    from: 0,
    to: 10,
    comment: true,
    path: '/feedback/recommend',
  },
  ready_first: {
    title: 'One question before you start',
    ask: 'How ready do you feel to sort today?',
    low: 'Not ready',
    high: 'Fully ready',
    note: 'We ask again in a few weeks, to see if the app helps.',
    from: 1,
    to: 5,
    comment: false,
    path: '/feedback/readiness',
    stage: 'first',
  },
  ready_later: {
    title: 'A few weeks in',
    ask: 'How ready do you feel to sort today?',
    low: 'Not ready',
    high: 'Fully ready',
    note: 'You answered this when you started. This is the second and last time.',
    from: 1,
    to: 5,
    comment: false,
    path: '/feedback/readiness',
    stage: 'later',
  },
};

export const COMMENT_MAX = 500;

export function feedbackCardMarkup(ask, { t, esc }) {
  const question = QUESTIONS[ask];
  if (!question) return '';
  const marks = [];
  for (let mark = question.from; mark <= question.to; mark += 1) {
    marks.push(`<button type="button" class="fb-mark" data-mark="${mark}" aria-pressed="false">${mark}</button>`);
  }
  return `
        <div class="fb-card fb-${question.to === 10 ? 'eleven' : 'five'}">
          <b class="fb-title">${esc(t(question.title))}</b>
          <p class="fb-ask" id="fb-ask">${esc(t(question.ask))}</p>
          <div class="fb-scale" role="group" aria-labelledby="fb-ask">${marks.join('')}</div>
          <div class="fb-ends"><span>${esc(t(question.low))}</span><span>${esc(t(question.high))}</span></div>
          <p class="fb-note">${esc(t(question.note))}</p>
          ${question.comment ? `<textarea class="fb-comment" maxlength="${COMMENT_MAX}" rows="2" aria-label="${esc(t('Anything else? (optional)'))}" placeholder="${esc(t('Anything else? (optional)'))}"></textarea>` : ''}
          <p class="fb-said warn" role="status" hidden></p>
          <div class="fb-actions">
            <button type="button" class="primary fb-send" disabled>${esc(t('Send'))}</button>
            <button type="button" class="ghost fb-skip">${esc(t('No thanks'))}</button>
          </div>
        </div>`;
}

// Wires the card inside `section` and unhides it. Sending or skipping
// stores the answer; the section then says thanks, or simply closes.
export function wireFeedbackCard(section, ask, { t, esc, apiSend }) {
  const question = QUESTIONS[ask];
  if (!question || !section) return;
  section.innerHTML = feedbackCardMarkup(ask, { t, esc });
  section.hidden = false;
  const send = section.querySelector('.fb-send');
  const skip = section.querySelector('.fb-skip');
  const said = section.querySelector('.fb-said');
  let picked = null;
  section.querySelectorAll('.fb-mark').forEach((button) => {
    button.addEventListener('click', () => {
      picked = Number(button.dataset.mark);
      section.querySelectorAll('.fb-mark').forEach((other) => {
        other.setAttribute('aria-pressed', String(other === button));
      });
      send.disabled = false;
    });
  });
  const post = async (score) => {
    send.disabled = true;
    skip.disabled = true;
    const body = { score };
    if (question.stage) body.stage = question.stage;
    if (question.comment && score !== null) body.comment = section.querySelector('.fb-comment').value;
    const result = await apiSend('POST', question.path, body);
    if (!result.ok) {
      said.hidden = false;
      said.textContent = result.reason || t('That did not work. Nothing has been changed.');
      send.disabled = picked === null;
      skip.disabled = false;
      return;
    }
    if (score === null) {
      section.hidden = true;
      section.innerHTML = '';
      return;
    }
    section.innerHTML = `<div class="fb-card"><b class="fb-title">${esc(t('Thank you!'))}</b><p class="fb-note">${esc(t('Your answer was saved.'))}</p></div>`;
  };
  send.addEventListener('click', () => { if (picked !== null) post(picked); });
  skip.addEventListener('click', () => post(null));
}

// What the owner reads: the score, who answered, the comments (no names),
// and the readiness before and after.
export function feedbackSummaryMarkup(body, { t, esc, language }) {
  const { recommend, comments, readiness } = body;
  const share = (count) => (recommend.answers ? `${(100 * count) / recommend.answers}%` : '0');
  const signed = (value) => (value > 0 ? `+${value}` : String(value));
  const score = recommend.answers === 0
    ? `<p class="lab-intro">${esc(t('No answers yet. A player is asked after two rounds.'))}</p>`
    : `
        <div class="fb-stats">
          <div class="fb-stat"><small>NPS</small><b>${esc(signed(recommend.nps))}</b><span>${esc(t('{count} answers', { count: recommend.answers }))}</span></div>
          <div class="fb-stat"><small>${esc(t('Average'))}</small><b>${esc(String(recommend.average))}</b><span>${esc(t('out of 10'))}</span></div>
        </div>
        <div class="fb-stat">
          <small>${esc(t('Who answered'))}</small>
          <div class="fb-split" aria-hidden="true"><i class="fb-pro" style="width:${share(recommend.promoters)}"></i><i class="fb-mid" style="width:${share(recommend.passives)}"></i><i class="fb-det" style="width:${share(recommend.detractors)}"></i></div>
          <span>${esc(t('{promoters} gave 9 or 10 · {passives} gave 7 or 8 · {detractors} gave 6 or less', { promoters: recommend.promoters, passives: recommend.passives, detractors: recommend.detractors }))}</span>
          ${recommend.skipped ? `<span>${esc(t('{count} said no thanks', { count: recommend.skipped }))}</span>` : ''}
        </div>`;
  const said = comments.length === 0 ? '' : `
        <p class="lab-eyebrow">${esc(t('Comments'))}</p>
        ${comments.map((comment) => `
        <div class="fb-stat"><p class="fb-quote">${esc(comment.comment)}</p><span>${comment.score} · ${esc(language.date(comment.created_at))}</span></div>`).join('')}`;
  const bar = (value) => `height:${Math.max(28, Math.round((value / 5) * 100))}%`;
  const ready = readiness.pairs === 0
    ? `<p class="lab-intro">${esc(t('No before and after yet. A new account answers on its first days and again {days} days later.', { days: readiness.later_after_days }))}${readiness.first_answers ? ` ${esc(t('{count} first answers so far, average {average}.', { count: readiness.first_answers, average: readiness.first_average_all }))}` : ''}</p>`
    : `
        <div class="fb-stat">
          <small>${esc(t('Feels ready to sort (1 to 5)'))}</small>
          <div class="fb-bars" aria-hidden="true"><div class="fb-before" style="${bar(readiness.first_average)}">${esc(String(readiness.first_average))}</div><div class="fb-after" style="${bar(readiness.later_average)}">${esc(String(readiness.later_average))}</div></div>
          <div class="fb-ends"><span>${esc(t('First days'))}</span><span>${esc(t('After {days} days', { days: readiness.later_after_days }))}</span></div>
          <span>${esc(t('From {before} to {after}, among {count} people who answered both times.', { before: readiness.first_average, after: readiness.later_average, count: readiness.pairs }))}</span>
        </div>`;
  return `
        <p class="lab-intro">${esc(t('Answers carry no names.'))}</p>
        <p class="lab-eyebrow">${esc(t('Would recommend the app'))}</p>
        ${score}
        ${said}
        <p class="lab-eyebrow">${esc(t('Before and after'))}</p>
        ${ready}`;
}
