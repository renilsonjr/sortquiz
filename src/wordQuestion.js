// Questions answered in words (#618): the bonus in the middle of a quiz
// (#619) and the five of a promotion (#620). The server holds the questions
// (ranked_bank/dok.py); this file only draws them.

const STAR = '<span aria-hidden="true">★</span>';
const GIFT = '<svg class="wq-gift" viewBox="0 0 150 140" aria-hidden="true"><g class="wq-up"><path d="m75 10 9 20 22 2-17 14 6 22-20-12-20 12 6-22-17-14 22-2Z" fill="#fff8e4"/></g><path d="M28 74h94v62H28Z" fill="#a8732f"/><path d="M66 74h18v62H66Z" fill="#fff8e4"/><g class="wq-lid"><path d="M22 58h106v18H22Z" fill="#8a5a1e"/><path d="M66 58h18v18H66Z" fill="#fff8e4"/></g></svg>';
const GIFT_ON_BELT = '<svg viewBox="0 0 132 98"><rect x="30" y="30" width="72" height="68" rx="4" fill="#f4bd38"/><rect x="59" y="30" width="14" height="68" fill="#b47d15"/><path d="M66 30C40 6 34 28 66 30 98 28 92 6 66 30Z" fill="#b47d15"/></svg>';

export const BONUS_POINTS = 20;
// Long enough to read, short enough not to wait for. The question has not
// been sent yet, so no clock is running behind it.
export const BURST_MS = 2300;

export const isWords = (q) => Array.isArray(q?.answers);

// The question and its four answers. Both languages come with it, so a
// player reads it in theirs.
export function wordQuestion(q, { bonus, stake = '', t, esc, code }) {
  const head = bonus ? `${STAR} ${esc(t('Bonus'))} · +${BONUS_POINTS} ${esc(t('points'))}` : esc(stake);
  return `<div class="wq-card${bonus ? ' bonus' : ''}"><p>${head}</p><h1 id="wq-ask">${esc(code === 'es' ? q.prompt_es : q.prompt_en)}</h1></div>
    <p class="lab-eyebrow rq-cue sr-only">${esc(t('Choose an answer'))}</p>
    <div class="wq-answers" role="group" aria-labelledby="wq-ask">
      ${q.answers.map((one, i) => `<button class="wq-ans" type="button" data-belt="${esc(one.id)}"><b aria-hidden="true">${'ABCD'[i]}</b><span>${esc(code === 'es' ? one.es : one.en)}</span></button>`).join('')}
    </div>`;
}

// #633: The same two pieces apart, for the Quiz Cup's frame: the card lies on
// the box on the conveyor, the answers go where the belts are. `stamp` is
// what a bonus was worth, stamped on the card once it is answered.
export function wordCard(q, { bonus, code, esc, stamp = '' }) {
  return `<div class="wq-card s2-card${bonus ? ' bonus' : ''}"><h1 id="wq-ask">${esc(code === 'es' ? q.prompt_es : q.prompt_en)}</h1>${stamp}</div>`;
}
export function wordAnswers(q, { code, esc }) {
  return `<div class="wq-answers s2-words" role="group" aria-labelledby="wq-ask">
      ${q.answers.map((one, i) => `<button class="wq-ans" type="button" data-belt="${esc(one.id)}"><b aria-hidden="true">${'ABCD'[i]}</b><span>${esc(code === 'es' ? one.es : one.en)}</span></button>`).join('')}
    </div>`;
}
// The announcement, on a gold-taped box on the same conveyor.
export function bonusCard({ t, esc }) {
  return `<div class="wq-card s2-card bonus s2-announce"><span>${STAR}</span><strong>${esc(t('BONUS POINTS'))}</strong><p>+${BONUS_POINTS} ${esc(t('points'))}. ${esc(t('Nothing to lose.'))}</p></div>`;
}

// "BONUS POINTS", over the whole screen. The caller sends the question when
// it is tapped or runs out.
export function bonusBurst({ t, esc }) {
  return `<button class="wq-burst" type="button">${GIFT}<strong>${esc(t('BONUS POINTS'))}</strong><span>+${BONUS_POINTS} ${esc(t('points'))}. ${esc(t('Nothing to lose.'))}</span><em>${esc(t('Tap to start'))}</em></button>`;
}

// The answer to the bonus, where a belt question shows its belt.
export function bonusScene(worth, { t, esc }) {
  return `<div class="ship-show"><div aria-hidden="true"><div class="ship-lane main wq-lane"><b>BONUS</b></div><div class="ship-thing">${GIFT_ON_BELT}</div></div>
      <span class="ship-stamp wq-stamp">${worth > 0 ? '+' : ''}${esc(worth)} ${esc(t('points'))}</span></div>`;
}

// What was asked and what the answer is, in words.
export function wordAnswer(q, response, { t, esc, code }) {
  return `<p class="wq-asked">${esc(code === 'es' ? q.prompt_es : q.prompt_en)}</p>
      <p class="ship-goes">${esc(t('The answer'))}: <b>${esc(response.correct_answer?.[code === 'es' ? 'es' : 'en'] ?? '')}</b></p>`;
}

export function wordChosen(q, chosen, code) {
  const one = q.answers.find((answer) => answer.id === chosen);
  return (code === 'es' ? one?.es : one?.en) ?? '';
}
