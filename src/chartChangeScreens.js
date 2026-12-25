// Temporary change, a tool in the toolbox (backend/ranked/chart_changes.py).
//
// A supervisor asks for a code to go to another belt for a few days and
// follows the answer here. The owner answers, ends a change, or makes one,
// which is live at once. The official chart is never edited.
import { BELTS } from './belts.js';
import { beltName, beltPaint } from './colorVision.js';
import { CHANGE_SERVICES, changeableRows, shortDay } from './chartChanges.js';
import { CHART, searchChart } from './study.js?v=chart-destination-20261108-r2';

const CHOICES = BELTS.filter((belt) => belt !== 'CHECK' && belt !== 'GREY');
const SHOWN_ROWS = 6;

// The rows that fit what was typed, searched the way the Sort chart is. A
// name and a number ("New Jersey, 078 9") are looked up apart, and a row has
// to fit both.
export function findRows(query) {
  const parts = (query.match(/\d[\d\s\u2013-]*|[^\d]+/g) ?? [])
    .map((part) => part.replace(/^[\s,]+|[\s,]+$/g, '')).filter(Boolean);
  if (!parts.length) return [];
  const fits = parts.map((part) => {
    const hits = new Set();
    for (const service of Object.keys(CHART)) {
      const found = searchChart(service, part);
      for (const [state, code] of [...found.main, ...found.exceptions]) hits.add(`${state}|${code}`);
    }
    return hits;
  });
  return changeableRows().filter((row) => fits.every((hits) => hits.has(`${row.state}|${row.code}`)));
}

// "2026-12-24" and two days: "2026-12-26".
export function addDays(iso, days) {
  const [year, month, day] = iso.split('-').map(Number);
  return new Date(Date.UTC(year, month - 1, day + days)).toISOString().slice(0, 10);
}

const officialBelts = (row, services) => [...new Set(services.map((svc) => row.belts[svc]).filter(Boolean))];

// What is missing before it can be sent; '' when nothing is. The server
// checks all of it again.
export function formProblem(form) {
  if (!form.row) return 'Choose the code.';
  if (!form.services.length) return 'Choose at least one service.';
  if (!form.belt) return 'Choose the new belt.';
  if (!form.first || !form.last) return 'Choose the first and last day.';
  if (form.last < form.first) return 'The last day is before the first day.';
  if (!form.reason.trim()) return 'Write the reason.';
  return '';
}

export function createChartChangeScreens(deps) {
  const {
    labPage, t, esc, language, api, apiSend, apiSendOwner, backLink, stopQuizClock,
    isOwner, showHome, refreshChart,
  } = deps;

  const PATH = '/supervisor/chart-changes';
  const OWNER_PATH = '/ranked/owner/chart-changes';

  const chip = (belt) => `<div class="lab-belt-chip" data-belt="${esc(belt)}" style="${esc(beltPaint(belt))}">${beltName(belt, esc)}</div>`;
  const place = (one) => `${language.state(one.state)} ${one.code}`;
  const official = (one) => {
    const row = changeableRows().find((each) => each.state === one.state && each.code === one.code);
    return row ? officialBelts(row, one.services) : [];
  };
  const both = (belts) => belts.join(` ${t('and')} `);
  const serviceText = (one) => (one.services.length === 4
    ? t('All services')
    : one.services.map((svc) => language.service(CHANGE_SERVICES[svc])).join(', '));
  const days = (one) => {
    const [first, last] = [one.first_day, one.last_day].map((day) => shortDay(day, language.locale));
    return one.first_day === one.last_day ? first : t('{first} to {last}', { first, last });
  };
  const move = (one) => {
    const from = official(one);
    return `<div class="tc-move" role="img" aria-label="${esc(t('{from} changes to {to}', { from: both(from), to: one.belt }))}">${from.map(chip).join('')}<span aria-hidden="true">→</span>${chip(one.belt)}</div>`;
  };
  const facts = (one, asker) => `<dl class="tc-facts">
      ${asker ? `<dt>${esc(t('Asked by'))}</dt><dd>${esc(one.mine ? t('You') : one.requested_by ?? t('Deleted account'))}</dd>` : ''}
      <dt>${esc(t('Service'))}</dt><dd>${esc(serviceText(one))}</dd>
      <dt>${esc(t('Days'))}</dt><dd>${esc(days(one))}</dd>
      <dt>${esc(t('Reason'))}</dt><dd>${esc(one.reason)}</dd></dl>`;

  const STATE = {
    waiting: () => t('Waiting'), approved: () => t('On now'), scheduled: () => t('Approved'),
    declined: () => t('Declined'), cancelled: () => t('Cancelled'), ended: () => t('Ended'),
    finished: () => t('Finished'), expired: () => t('Not answered in time'),
  };
  const tone = (status) => (status === 'waiting' ? 'wait' : status === 'approved' || status === 'scheduled' ? 'live' : 'no');
  const card = (one, { asker = false, acts = '' } = {}) => `<article class="sv-card">
      <div class="sv-notice-head"><b class="tc-code">${esc(place(one))}</b><span class="tc-state ${tone(one.status)}">${esc((STATE[one.status] ?? (() => one.status))())}</span></div>
      ${move(one)}${facts(one, asker)}${acts}</article>`;

  const waitingCard = (one) => `<article class="sv-card tc-need">
      <h3 class="tc-code">${esc(place(one))}</h3>${move(one)}${facts(one, true)}
      <div class="tc-acts"><button class="primary" type="button" data-tc="approve" data-id="${esc(one.id)}">${esc(t('Approve'))}</button><button class="ghost" type="button" data-tc="decline" data-id="${esc(one.id)}">${esc(t('Decline'))}</button></div></article>`;

  const notice = (said) => (said ? `<p class="notice${said.bad ? '' : ' tc-said'}" role="status">${esc(said.text)}</p>` : '');
  const refused = (sent) => ({ bad: true, text: sent.reason ? t(sent.reason) : `${t('That did not work.')} ${t('Nothing was changed.')}` });

  const waitingSection = (list, said) => `
      <div class="oh-sec-head"><h2>${esc(t('Waiting for you'))}${list.length ? ` <span class="tc-count">${list.length}</span>` : ''}</h2></div>
      ${notice(said)}
      ${list.length ? `<div class="sv-stack">${list.map(waitingCard).join('')}</div>` : `<p class="lab-intro">${esc(t('No requests right now.'))}</p>`}`;

  // One answer from the owner. Resolves to what to say about it.
  async function decide(one, action) {
    const sent = await apiSendOwner('POST', `${OWNER_PATH}/${one.id}/${action}`);
    if (!sent.ok) return refused(sent);
    await refreshChart();
    const code = place(one);
    if (action === 'approve') return { text: t('Approved: {code} goes to {belt}.', { code, belt: one.belt }) };
    if (action === 'decline') return { text: t('Declined. {code} stays the same.', { code }) };
    return { text: t('Ended. {code} is back to {belt}.', { code, belt: both(official(one)) }) };
  }

  const pressed = (event, list) => {
    const button = event.target.closest('button[data-tc]');
    const one = button && list.find((each) => each.id === button.dataset.id);
    return one ? { button, one, action: button.dataset.tc } : null;
  };

  // The owner's Home: requests, only when there are some.
  async function fillWaiting(box) {
    let list = [];
    let busy = false;
    const load = async (said) => {
      const body = await api(PATH);
      if (!box.isConnected) return;
      if (body) list = body.changes ?? [];
      const waiting = list.filter((one) => one.status === 'waiting');
      box.hidden = !waiting.length && !said;
      box.innerHTML = box.hidden ? '' : waitingSection(waiting, said);
    };
    box.addEventListener('click', async (event) => {
      const press = pressed(event, list);
      if (!press || busy) return;
      busy = true;
      press.button.disabled = true;
      const said = await decide(press.one, press.action);
      if (box.isConnected) await load(said);
      busy = false;
    });
    await load();
  }

  function showChanges(said = null) {
    stopQuizClock();
    const owner = isOwner();
    const view = labPage(`
      <section class="lab-screen screen-changes">
        ${backLink('tc-back')}
        <h1 class="lab-title tab-title">${esc(t('Temporary change'))}</h1>
        <p class="lab-intro">${esc(owner
          ? t('A code goes to another belt for a few days. Nothing changes without your approval.')
          : t('Ask for a code to go to another belt for a few days. The owner decides.'))}</p>
        <button id="tc-new" class="primary" type="button">${esc(owner ? t('New change') : t('New request'))}</button>
        <div id="tc-list"><p class="lab-intro" role="status">${esc(t('Loading…'))}</p></div>
      </section>
    `, 'home', () => showChanges());
    let list = [];
    let busy = false;
    const box = view.querySelector('#tc-list');

    const drawOwner = (message) => {
      const waiting = list.filter((one) => one.status === 'waiting');
      const on = list.filter((one) => one.status === 'approved' || one.status === 'scheduled');
      const past = list.filter((one) => !waiting.includes(one) && !on.includes(one));
      box.innerHTML = `
        <section class="oh-sec">${waitingSection(waiting, message)}</section>
        <section class="oh-sec">
          <div class="oh-sec-head"><h2>${esc(t('On now or coming up'))}</h2></div>
          ${on.length ? `<div class="sv-stack">${on.map((one) => card(one, {
            asker: true,
            acts: `<div class="sv-card-acts sup-acts"><button class="ghost owner-danger" type="button" data-tc="end" data-id="${esc(one.id)}">${esc(one.status === 'scheduled' ? t('Call it off') : t('End now'))}</button></div>`,
          })).join('')}</div>` : `<p class="lab-intro">${esc(t('None. The official chart applies.'))}</p>`}
        </section>
        ${past.length ? `<section class="oh-sec"><details class="tc-past"><summary>${esc(t('History'))} (${past.length})</summary><div class="sv-stack">${past.map((one) => card(one, { asker: true })).join('')}</div></details></section>` : ''}`;
    };
    const drawMine = (message) => {
      box.innerHTML = `${notice(message)}${list.length ? `<div class="sv-stack">${list.map((one) => card(one, {
        acts: one.status === 'waiting'
          ? `<div class="sv-card-acts sup-acts"><button class="ghost" type="button" data-tc="cancel" data-id="${esc(one.id)}">${esc(t('Cancel my request'))}</button></div>`
          : '',
      })).join('')}</div>` : `<p class="lab-intro">${esc(t('You have not asked for a change yet.'))}</p>`}`;
    };
    const load = async (message) => {
      const body = await api(PATH);
      if (!box.isConnected) return;
      if (!body) {
        box.innerHTML = `${notice(message)}<p class="lab-intro" role="status">${esc(t('Could not load the changes. Try again in a moment.'))}</p>`;
        return;
      }
      list = body.changes ?? [];
      (owner ? drawOwner : drawMine)(message);
    };
    box.addEventListener('click', async (event) => {
      const press = pressed(event, list);
      if (!press || busy) return;
      busy = true;
      press.button.disabled = true;
      let message;
      if (press.action === 'cancel') {
        const sent = await apiSend('POST', `${PATH}/${press.one.id}/cancel`);
        message = sent.ok ? { text: t('Request cancelled.') } : refused(sent);
      } else {
        message = await decide(press.one, press.action);
      }
      await load(message);
      busy = false;
    });
    view.querySelector('#tc-back').addEventListener('click', showHome);
    view.querySelector('#tc-new').addEventListener('click', () => showForm());
    load(said);
    return view;
  }

  // `form` is kept by the screen, so changing the language does not empty it.
  function showForm(form = { query: '', row: null, services: [], belt: null, first: '', last: '', reason: '', today: '' }) {
    stopQuizClock();
    const owner = isOwner();
    const view = labPage(`
      <section class="lab-screen screen-changes">
        ${backLink('tc-back')}
        <h1 class="lab-title tab-title">${esc(owner ? t('New change') : t('New request'))}</h1>
        <label class="tc-lab" for="tc-search">${esc(t('Which code?'))}</label>
        <input id="tc-search" class="lab-chart-search" type="search" autocomplete="off" placeholder="${esc(t('New Jersey, 078 9'))}" value="${esc(form.query)}">
        <div class="tc-pick" id="tc-rows" role="group" aria-label="${esc(t('Which code?'))}"></div>
        <div id="tc-rest"></div>
        <div class="tc-days">
          <label>${esc(t('First day'))}<input id="tc-first" type="date" value="${esc(form.first)}"></label>
          <label>${esc(t('Last day'))}<input id="tc-last" type="date" value="${esc(form.last)}"></label>
        </div>
        <p class="tc-help">${esc(t('After the last day, the official belt comes back by itself.'))}</p>
        <label class="tc-field">${esc(t('Reason'))}<input id="tc-reason" type="text" maxlength="120" autocomplete="off" placeholder="${esc(t('RED belt is down for repair'))}" value="${esc(form.reason)}"></label>
        <p class="notice" id="tc-error" role="alert" hidden></p>
        <button id="tc-send" class="primary" type="button">${esc(owner ? t('Publish now') : t('Send to the owner'))}</button>
        <p class="tc-help">${owner ? '' : `${esc(t('Nothing changes until the owner approves.'))} `}${esc(t('While a change is on, Quiz Cup and the Versus quiz leave this code out.'))}</p>
      </section>
    `, 'home', () => showForm(form));
    const find = (id) => view.querySelector(id);
    const error = (text) => {
      find('#tc-error').hidden = !text;
      find('#tc-error').textContent = text;
    };
    const same = (a, b) => Boolean(a && b && a.state === b.state && a.code === b.code);

    const drawRows = () => {
      const found = findRows(form.query);
      const shown = found.slice(0, SHOWN_ROWS);
      if (form.row && !shown.some((row) => same(row, form.row))) shown.unshift(form.row);
      find('#tc-rows').innerHTML = shown.map((row) => `<button class="tc-opt" type="button" data-state="${esc(row.state)}" data-code="${esc(row.code)}" aria-pressed="${same(row, form.row)}"><span><small>${esc(language.state(row.state))}</small><b>${esc(row.code)}</b></span></button>`).join('')
        + (form.query.trim() && !found.length ? `<p class="tc-help">${esc(t('No code found. Only codes already on the chart can change.'))}</p>` : '')
        + (found.length > SHOWN_ROWS ? `<p class="tc-help">${esc(t('{n} more. Type more to find yours.', { n: found.length - SHOWN_ROWS }))}</p>` : '');
    };
    const drawRest = () => {
      if (!form.row) {
        find('#tc-rest').innerHTML = '';
        return;
      }
      const now = officialBelts(form.row, form.services);
      find('#tc-rest').innerHTML = `
        <p class="tc-lab" id="tc-l-svc">${esc(t('Which services?'))}</p>
        <div class="lab-service-tabs" role="group" aria-labelledby="tc-l-svc">${Object.keys(form.row.belts).map((svc) => `<button type="button" data-svc="${svc}" aria-pressed="${form.services.includes(svc)}">${esc(language.service(CHANGE_SERVICES[svc]))}</button>`).join('')}</div>
        <p class="tc-lab" id="tc-l-belt">${esc(t('New belt'))}</p>
        <p class="tc-help">${now.length ? esc(t('The official belt is {belt}.', { belt: both(now) })) : ''}</p>
        <div class="tc-belts" role="group" aria-labelledby="tc-l-belt">${CHOICES.map((belt) => `<button type="button" data-to="${belt}" data-belt="${belt}" aria-pressed="${form.belt === belt}"${now.includes(belt) ? ' disabled' : ''} style="${esc(beltPaint(belt))}">${beltName(belt, esc)}</button>`).join('')}</div>`;
    };

    find('#tc-search').addEventListener('input', (event) => { form.query = event.target.value; drawRows(); });
    find('#tc-rows').addEventListener('click', (event) => {
      const button = event.target.closest('button[data-code]');
      if (!button) return;
      const { state, code } = button.dataset;
      form.row = changeableRows().find((row) => same(row, { state, code })) ?? null;
      form.services = form.row ? Object.keys(form.row.belts) : [];
      form.belt = null;
      error('');
      for (const each of find('#tc-rows').querySelectorAll('button[data-code]')) each.setAttribute('aria-pressed', String(each === button));
      drawRest();
    });
    find('#tc-rest').addEventListener('click', (event) => {
      const button = event.target.closest('button');
      if (!button || !form.row) return;
      const { svc, to } = button.dataset;
      if (svc) {
        form.services = Object.keys(form.row.belts).filter((one) => form.services.includes(one) !== (one === svc));
        if (officialBelts(form.row, form.services).includes(form.belt)) form.belt = null;
      } else {
        form.belt = to;
      }
      error('');
      drawRest();
      find(svc ? `[data-svc="${svc}"]` : `[data-to="${to}"]`)?.focus();
    });
    for (const [id, field] of [['#tc-first', 'first'], ['#tc-last', 'last'], ['#tc-reason', 'reason']]) {
      find(id).addEventListener('input', (event) => { form[field] = event.target.value; });
    }
    find('#tc-back').addEventListener('click', () => showChanges());
    find('#tc-send').addEventListener('click', async (event) => {
      const problem = formProblem(form);
      if (problem) {
        error(t(problem));
        return;
      }
      const button = event.currentTarget;
      button.disabled = true;
      const send = owner ? apiSendOwner : apiSend;
      const sent = await send('POST', owner ? OWNER_PATH : PATH, {
        services: form.services, state: form.row.state, code: form.row.code, belt: form.belt,
        first_day: form.first, last_day: form.last, reason: form.reason.trim(),
      });
      if (!sent.ok) {
        button.disabled = false;
        error(refused(sent).text);
        return;
      }
      if (owner) await refreshChart();
      showChanges({
        text: owner
          ? t('Published: {code} goes to {belt}.', { code: place(sent.data), belt: sent.data.belt })
          : t('Sent. You will see the answer here.'),
      });
    });

    // today is the building's day, so it is asked and not read off the phone
    const bounds = () => {
      for (const id of ['#tc-first', '#tc-last']) find(id).setAttribute('min', form.today);
    };
    if (form.today) bounds();
    else {
      api(PATH).then((body) => {
        if (!body?.today) return;
        form.today = body.today;
        form.first ||= body.today;
        form.last ||= addDays(body.today, 2);
        if (!view.isConnected) return;
        find('#tc-first').value = form.first;
        find('#tc-last').value = form.last;
        bounds();
      });
    }
    drawRows();
    drawRest();
    return view;
  }

  return { showChanges, showForm, fillWaiting };
}
