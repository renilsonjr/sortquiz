// Two small tools on a supervisor's Home.
//
// Car check is a sheet of numbers the supervisor types and puts in order,
// each with a note of its own (what is inside that car, say). It names
// nobody, so it stays on the phone.
//
// Employee check is the list of who is here today: a tick, the time in,
// the time out and a note beside each name. It names people, so it is kept
// on the server under the supervisor's account (backend/auth/employee_check.py)
// and every change is sent as it is made. Starting a new day keeps the
// day that was closed in a history the supervisor can read for 30 days.
//
// New hires is the list of people in their 30-day training pack: a name,
// the date the person started and the day of the pack they have reached,
// which the supervisor types from the company's own training app. It names
// people too, so it is kept on the server (backend/auth/new_hires.py).

export const CAR_KEY = 'sortlab-car-check';
export const CAR_MAX_ROWS = 200;
export const CAR_MAX_DIGITS = 12;
export const CAR_NOTE_MAX = 120;

// Digits only, and not longer than a cell can show.
export const cleanNumber = (value) => String(value ?? '').replace(/\D/g, '').slice(0, CAR_MAX_DIGITS);

// Order by value without turning the text into a Number, so 007 stays 007
// on the sheet and a long number loses no digits.
export function compareNumbers(a, b) {
  const x = a.replace(/^0+(?=\d)/, '');
  const y = b.replace(/^0+(?=\d)/, '');
  if (x.length !== y.length) return x.length - y.length;
  return x < y ? -1 : x > y ? 1 : 0;
}

export function sortNumbers(list, direction) {
  const sorted = [...list].sort(compareNumbers);
  return direction === 'down' ? sorted.reverse() : sorted;
}

// A car and what was written about it. The note travels with its number
// when the sheet is put in order.
export function sortCars(list, direction) {
  const sorted = [...list].sort((a, b) => compareNumbers(a.number, b.number));
  return direction === 'down' ? sorted.reverse() : sorted;
}

const cleanNote = (value) => (typeof value === 'string' ? value : '').slice(0, CAR_NOTE_MAX);

// The stored sheet as rows of { number, note }. A list saved before notes
// existed is plain numbers, and is read as rows with an empty note.
export function readCarList(storage) {
  try {
    const found = JSON.parse(storage?.getItem(CAR_KEY) ?? '[]');
    if (!Array.isArray(found)) return [];
    return found
      .map((row) => (row && typeof row === 'object'
        ? { number: cleanNumber(row.number), note: cleanNote(row.note) }
        : { number: cleanNumber(row), note: '' }))
      .filter((row) => row.number)
      .slice(0, CAR_MAX_ROWS);
  } catch {
    return [];
  }
}

// How long since a person started, in whole years and months. A date that
// is missing, unreadable or still to come gives null.
export function tenure(since, today = new Date()) {
  const found = /^(\d{4})-(\d{2})-(\d{2})$/.exec(since ?? '');
  if (!found) return null;
  const [year, month, day] = [Number(found[1]), Number(found[2]), Number(found[3])];
  let months = (today.getFullYear() - year) * 12 + (today.getMonth() + 1 - month);
  if (today.getDate() < day) months -= 1;
  if (months < 0) return null;
  return { years: Math.floor(months / 12), months: months % 12 };
}

// Time cards in the order asked for. 'name' is A to Z, 'seniority' puts
// the person who started first on top, 'time_in' the person who arrived
// first. A line with nothing to sort by goes under the ones that have it,
// and equal lines keep the order they were added in. '' is that order.
export function sortPeople(list, order) {
  const key = { name: 'name', seniority: 'since', time_in: 'time_in' }[order];
  if (!key) return [...list];
  return list
    .map((person, index) => ({ person, index }))
    .sort((a, b) => {
      const x = a.person[key] ?? '';
      const y = b.person[key] ?? '';
      if (!x !== !y) return x ? -1 : 1;
      const by = key === 'name' ? x.localeCompare(y, undefined, { sensitivity: 'base' }) : (x < y ? -1 : x > y ? 1 : 0);
      return by || a.index - b.index;
    })
    .map((entry) => entry.person);
}

// The training pack every new hire goes through, in days.
export const TRAINING_DAYS = 30;

// What was typed as a training day: a whole number from 0 to the length of
// the pack, or null when it is not one.
export function cleanDay(value) {
  const text = String(value ?? '').trim();
  if (!/^\d{1,3}$/.test(text)) return null;
  const day = Number(text);
  return day <= TRAINING_DAYS ? day : null;
}

// New hires in the order asked for. 'name' is A to Z, 'since' puts the
// person who started first on top (a line with no date goes last), 'day'
// the person with the fewest training days done. Equal lines keep the
// order they were added in. '' is that order.
export function sortHires(list, order) {
  if (order === 'name' || order === 'since') return sortPeople(list, order === 'name' ? 'name' : 'seniority');
  if (order !== 'day') return [...list];
  return list
    .map((person, index) => ({ person, index }))
    .sort((a, b) => (a.person.day ?? 0) - (b.person.day ?? 0) || a.index - b.index)
    .map((entry) => entry.person);
}

export function createSupervisorChecks(deps) {
  const { labPage, t, esc, language, api, apiSend, backLink, stopQuizClock, storage, showHome } = deps;

  const saveCarList = (list) => {
    try { storage?.setItem(CAR_KEY, JSON.stringify(list)); } catch { /* private mode: the list lives while the page is open */ }
  };

  // -- Car check -------------------------------------------------------
  function showCarCheck() {
    stopQuizClock();
    let list = readCarList(storage);
    let order = '';
    const view = labPage(`
      <section class="lab-screen ck-car">
        ${backLink('ck-back')}
        <p class="lab-eyebrow">${esc(t('Supervisor'))}</p>
        <h1 class="lab-title tab-title">${esc(t('Car check'))}</h1>
        <p class="lab-intro tab-intro">${esc(t('Type the numbers as you see them. Then put them in order.'))} ${esc(t('Each car has a line for a note.'))}</p>
        <div class="ck-add">
          <label class="sr-only" for="car-new">${esc(t('Add a number'))}</label>
          <input id="car-new" type="text" inputmode="numeric" autocomplete="off" maxlength="${CAR_MAX_DIGITS}" placeholder="${esc(t('Add a number'))}">
          <button id="car-add" class="primary sv-post-btn" type="button">${esc(t('Add'))}</button>
        </div>
        <div class="ck-bar">
          <button id="car-up" class="ghost" type="button" aria-pressed="false"><span aria-hidden="true">↑</span> ${esc(t('Lowest first'))}</button>
          <button id="car-down" class="ghost" type="button" aria-pressed="false"><span aria-hidden="true">↓</span> ${esc(t('Highest first'))}</button>
          <span class="ck-count" id="car-count" role="status"></span>
        </div>
        <div class="ck-sheet">
          <div class="ck-sheet-head" aria-hidden="true"><span>#</span><span>${esc(t('Number'))}</span><span class="ck-wide">${esc(t('Note'))}</span><span class="ck-wide"></span></div>
          <div id="car-rows"></div>
        </div>
        <p class="sv-meta">${esc(t('This list stays on this phone.'))}</p>
        <div class="ck-bar ck-bar-end"><button id="car-clear" class="ghost owner-danger" type="button">${esc(t('Clear the list'))}</button></div>
      </section>
    `, 'home', showCarCheck);
    const rows = view.querySelector('#car-rows');
    const field = view.querySelector('#car-new');
    const paintOrder = () => {
      view.querySelector('#car-up').setAttribute('aria-pressed', String(order === 'up'));
      view.querySelector('#car-down').setAttribute('aria-pressed', String(order === 'down'));
    };
    const draw = () => {
      rows.innerHTML = list.length === 0
        ? `<p class="ck-empty">${esc(t('No numbers yet.'))}</p>`
        : list.map((car, index) => `
          <div class="ck-line">
            <div class="ck-top">
              <span class="ck-n">${index + 1}</span>
              <input class="ck-cell ck-num" type="text" inputmode="numeric" autocomplete="off" maxlength="${CAR_MAX_DIGITS}" value="${esc(car.number)}" data-index="${index}" aria-label="${esc(t('Number {n}', { n: index + 1 }))}">
            </div>
            <div class="ck-note">
              <span aria-hidden="true">✎</span>
              <input class="ck-cell" type="text" autocomplete="off" maxlength="${CAR_NOTE_MAX}" value="${esc(car.note)}" data-note="${index}" placeholder="${esc(t('Note'))}" aria-label="${esc(t('Note for {name}', { name: car.number }))}">
              <button class="ck-x" type="button" data-remove="${index}" aria-label="${esc(t('Remove {name}', { name: car.number }))}">×</button>
            </div>
          </div>`).join('');
      view.querySelector('#car-count').textContent = list.length === 1 ? t('1 number') : t('{n} numbers', { n: list.length });
      view.querySelector('#car-clear').hidden = list.length === 0;
      paintOrder();
    };
    const add = () => {
      const number = cleanNumber(field.value);
      field.value = '';
      field.focus();
      if (!number || list.length >= CAR_MAX_ROWS) return;
      list.push({ number, note: '' });
      order = '';
      saveCarList(list);
      draw();
    };
    const sort = (direction) => {
      list = sortCars(list, direction);
      order = direction;
      saveCarList(list);
      draw();
    };
    view.querySelector('#ck-back').addEventListener('click', showHome);
    view.querySelector('#car-add').addEventListener('click', add);
    field.addEventListener('keydown', (event) => { if (event.key === 'Enter') add(); });
    field.addEventListener('input', () => { field.value = cleanNumber(field.value); });
    view.querySelector('#car-up').addEventListener('click', () => sort('up'));
    view.querySelector('#car-down').addEventListener('click', () => sort('down'));
    view.querySelector('#car-clear').addEventListener('click', () => confirmClearCars());
    // a cell is fixed in place; the list is no longer known to be in order
    const kept = () => list.filter((car) => car.number);
    rows.addEventListener('input', (event) => {
      // a note is saved as it is typed, and changes nothing about the order
      const noted = event.target.dataset.note;
      if (noted !== undefined) {
        list[Number(noted)].note = event.target.value.slice(0, CAR_NOTE_MAX);
        saveCarList(kept());
        return;
      }
      const index = event.target.dataset.index;
      if (index === undefined) return;
      event.target.value = cleanNumber(event.target.value);
      list[Number(index)].number = event.target.value;
      order = '';
      paintOrder();
      saveCarList(kept());
    });
    // a number left empty is a row removed, and its note with it
    rows.addEventListener('change', (event) => {
      if (event.target.dataset.index === undefined || list.every((car) => car.number)) return;
      list = kept();
      saveCarList(list);
      draw();
    });
    rows.addEventListener('click', (event) => {
      const index = event.target.closest('[data-remove]')?.dataset.remove;
      if (index === undefined) return;
      list.splice(Number(index), 1);
      saveCarList(list);
      draw();
    });
    draw();
    return view;
  }

  function confirmClearCars() {
    const view = labPage(`
      <section class="lab-screen">
        <p class="lab-eyebrow">${esc(t('Car check'))}</p>
        <h1 class="lab-title">${esc(t('Clear the list?'))}</h1>
        <p class="lab-intro">${esc(t('Every number on it is removed, and its note with it.'))} ${esc(t('It cannot be brought back.'))}</p>
        <button id="ck-keep" class="primary" type="button">${esc(t('Keep it'))}</button>
        <button id="ck-go" class="ghost owner-danger" type="button">${esc(t('Clear the list'))}</button>
      </section>
    `, 'home', confirmClearCars);
    view.querySelector('#ck-keep').addEventListener('click', showCarCheck);
    view.querySelector('#ck-go').addEventListener('click', () => { saveCarList([]); showCarCheck(); });
    return view;
  }

  // -- Employee check ----------------------------------------------------
  // the order the list is shown in; kept while the page is open, so it is
  // still there after a name is removed or a new day starts
  let empOrder = '';
  const isoToday = () => {
    const now = new Date();
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  };
  // "7 yr 9 mo", said short because it sits in a narrow cell
  const tenureText = (since) => {
    const found = tenure(since);
    if (!found) return t('Since');
    if (found.years === 0) return found.months === 0 ? t('New') : t('{m} mo', { m: found.months });
    return found.months === 0 ? t('{y} yr', { y: found.years }) : t('{y} yr {m} mo', { y: found.years, m: found.months });
  };
  const isPicker = (input) => input?.type === 'time' || input?.type === 'date';
  const timeNow = () => {
    const now = new Date();
    return `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
  };

  // A time, and next to it a way to take it off: a phone's time picker has
  // no "clear" of its own, so without the button a time could never go.
  const timeCell = (person, name, label, clearLabel) => `<span class="ck-time"><input class="ck-cell" type="time" data-field="${name}" value="${esc(person[name])}" aria-label="${esc(label)}"><button class="ck-clear" type="button" data-clear="${name}" aria-label="${esc(clearLabel)}"${person[name] ? '' : ' hidden'}>×</button></span>`;

  function employeeLine(person) {
    return `
          <div class="ck-line${person.present ? ' ck-here' : ''}" data-row="${esc(person.id)}">
            <div class="ck-top">
              <label class="ck-tick"><input type="checkbox" data-field="present" ${person.present ? 'checked' : ''} aria-label="${esc(t('{name} is here', { name: person.name }))}"><i aria-hidden="true">✓</i></label>
              <input class="ck-cell ck-name" type="text" data-field="name" maxlength="40" autocomplete="off" value="${esc(person.name)}" aria-label="${esc(t('Name'))}">
              ${timeCell(person, 'time_in', t('Time in for {name}', { name: person.name }), t('Clear time in for {name}', { name: person.name }))}
              ${timeCell(person, 'time_out', t('Time out for {name}', { name: person.name }), t('Clear time out for {name}', { name: person.name }))}
            </div>
            <div class="ck-note">
              <label class="ck-since"><span>${esc(tenureText(person.since))}</span><input class="ck-cell" type="date" data-field="since" min="1950-01-01" max="${isoToday()}" value="${esc(person.since ?? '')}" aria-label="${esc(t('Start date for {name}', { name: person.name }))}"></label>
              <input class="ck-cell" type="text" data-field="note" maxlength="120" autocomplete="off" value="${esc(person.note)}" placeholder="${esc(t('Note'))}" aria-label="${esc(t('Note for {name}', { name: person.name }))}">
              <button class="ck-x" type="button" data-remove aria-label="${esc(t('Remove {name}', { name: person.name }))}">×</button>
            </div>
          </div>`;
  }

  function showEmployeeCheck({ said = '', bad = false } = {}) {
    stopQuizClock();
    const view = labPage(`
      <section class="lab-screen ck-emp">
        ${backLink('ck-back')}
        <p class="lab-eyebrow">${esc(t('Supervisor'))}</p>
        <h1 class="lab-title tab-title">${esc(t('Time cards'))}</h1>
        <p class="lab-intro tab-intro">${esc(t('Tick each person as they arrive.'))} ${esc(t('Add the date each person started to see who has been here longest.'))}</p>
        ${said ? `<div class="board-notice${bad ? ' board-notice-bad' : ''}" role="status"><p>${esc(said)}</p></div>` : ''}
        <div class="ck-add">
          <label class="sr-only" for="emp-new">${esc(t('Add a name'))}</label>
          <input id="emp-new" type="text" autocomplete="off" maxlength="40" placeholder="${esc(t('Add a name'))}">
          <button id="emp-add" class="primary sv-post-btn" type="button">${esc(t('Add'))}</button>
        </div>
        <div class="ck-bar">
          <span class="ck-count ck-count-first" id="emp-count" role="status"></span>
          <button id="emp-history" class="ghost" type="button">${esc(t('History'))}</button>
          <button id="emp-new-day" class="ghost" type="button" hidden>${esc(t('New day'))}</button>
        </div>
        <div class="ck-bar ck-sort" role="group" aria-label="${esc(t('Sort by'))}">
          <span class="ck-sort-label" aria-hidden="true">${esc(t('Sort by'))}</span>
          <button class="ghost" type="button" data-order="name" aria-pressed="false">${esc(t('A to Z'))}</button>
          <button class="ghost" type="button" data-order="seniority" aria-pressed="false">${esc(t('Seniority'))}</button>
          <button class="ghost" type="button" data-order="time_in" aria-pressed="false">${esc(t('Time in'))}</button>
        </div>
        <p class="notice" id="emp-said" role="status" hidden></p>
        <div class="ck-sheet">
          <div class="ck-sheet-head" aria-hidden="true"><span></span><span>${esc(t('Name'))}</span><span>${esc(t('In'))}</span><span>${esc(t('Out'))}</span><span class="ck-wide">${esc(t('Since'))}</span><span class="ck-wide">${esc(t('Note'))}</span><span class="ck-wide"></span></div>
          <div id="emp-rows"><p class="ck-empty" role="status">${esc(t('Loading…'))}</p></div>
        </div>
        <p class="sv-meta" id="emp-kept"></p>
      </section>
    `, 'home', () => showEmployeeCheck());
    const rows = view.querySelector('#emp-rows');
    const field = view.querySelector('#emp-new');
    const note = view.querySelector('#emp-said');
    let people = [];
    const tell = (text) => { note.hidden = !text; note.textContent = text; };
    const refused = (result) => `${result.reason || t('That did not work.')} ${t('Nothing was changed.')}`;
    const count = () => {
      view.querySelector('#emp-count').textContent = people.length === 0
        ? ''
        : t('{here} of {all} here', { here: people.filter((person) => person.present).length, all: people.length });
      view.querySelector('#emp-new-day').hidden = people.length === 0;
    };
    const draw = () => {
      rows.innerHTML = people.length === 0
        ? `<p class="ck-empty">${esc(t('No names yet. Add the first one above.'))}</p>`
        : sortPeople(people, empOrder).map(employeeLine).join('');
      view.querySelectorAll('[data-order]').forEach((button) => {
        button.setAttribute('aria-pressed', String(button.dataset.order === empOrder));
      });
      view.querySelector('.ck-sort').hidden = people.length < 2;
      count();
    };
    // pressing the order that is on puts the list back as it was added
    view.querySelector('.ck-sort').addEventListener('click', (event) => {
      const order = event.target.closest('[data-order]')?.dataset.order;
      if (!order) return;
      empOrder = empOrder === order ? '' : order;
      draw();
    });

    view.querySelector('#ck-back').addEventListener('click', showHome);
    (async () => {
      const body = await api('/supervisor/employees');
      if (!rows.isConnected) return;
      if (!body) {
        rows.innerHTML = `<p class="ck-empty" role="status">${esc(t('Could not load the list. Try again in a moment.'))}</p>`;
        return;
      }
      people = body.employees ?? [];
      view.querySelector('#emp-kept').textContent = t('Saved to your account. Only you see this list. A name you do not use for {days} days is removed.', { days: body.kept_days ?? 90 });
      draw();
    })();

    const add = async () => {
      const name = field.value.trim();
      if (!name) { field.focus(); return; }
      view.querySelector('#emp-add').disabled = true;
      const result = await apiSend('POST', '/supervisor/employees', { name });
      view.querySelector('#emp-add').disabled = false;
      if (!result.ok || !result.data) { tell(refused(result)); return; }
      tell('');
      field.value = '';
      people.push(result.data);
      draw();
      field.focus();
    };
    view.querySelector('#emp-add').addEventListener('click', add);
    field.addEventListener('keydown', (event) => { if (event.key === 'Enter') add(); });
    view.querySelector('#emp-new-day').addEventListener('click', () => confirmNewDay());
    view.querySelector('#emp-history').addEventListener('click', () => showEmployeeHistory());

    // Every change goes to the server as it is made, one at a time so they
    // arrive in the order they were made. If the server says no, the row
    // goes back to what the server last agreed to.
    let saving = Promise.resolve();
    const sortedBy = () => ({ name: 'name', seniority: 'since', time_in: 'time_in' }[empOrder]);
    // What a row shows besides its fields, set without drawing it again.
    const touchUp = (line, person) => {
      line.classList.toggle('ck-here', Boolean(person.present));
      line.querySelector('.ck-since > span').textContent = tenureText(person.since);
      line.querySelectorAll('[data-clear]').forEach((button) => { button.hidden = !person[button.dataset.clear]; });
      count();
    };
    const save = async (line, person, change, input = null) => {
      const result = await (saving = saving.then(() => apiSend('PUT', `/supervisor/employees/${person.id}`, change)));
      if (!rows.isConnected) return;
      if (result.ok && result.data) {
        Object.assign(person, result.data);
        tell('');
      } else {
        tell(refused(result));
      }
      if (!line.isConnected) return;
      // A time or a date says "change" at every turn of the wheel on a
      // phone, and at every digit on a computer, with its picker still
      // open. Drawing the row again would close it under the finger, so
      // the row is drawn when the field is left (see focusout below).
      if (isPicker(input) && input === document.activeElement) { touchUp(line, person); return; }
      // A change to what the list is sorted by moves the row, so the whole
      // list is drawn again. Otherwise only this row is, so a field being
      // typed in another row keeps its cursor.
      if (sortedBy() in change && !rows.contains(document.activeElement)) { draw(); return; }
      if (line.contains(document.activeElement)) { touchUp(line, person); return; }
      line.outerHTML = employeeLine(person);
      count();
    };
    rows.addEventListener('change', (event) => {
      const line = event.target.closest('[data-row]');
      const name = event.target.dataset.field;
      if (!line || !name) return;
      const person = people.find((entry) => entry.id === line.dataset.row);
      if (!person) return;
      const change = { [name]: name === 'present' ? event.target.checked : event.target.value };
      // arriving fills the time in, unless one is already written
      if (name === 'present' && event.target.checked && !person.time_in) change.time_in = timeNow();
      save(line, person, change, event.target);
    });
    // Leaving a time or a date: once what it sent is answered, the row is
    // drawn with what the server kept, in its place in the order.
    rows.addEventListener('focusout', (event) => {
      const input = event.target;
      const line = input.closest?.('[data-row]');
      if (!isPicker(input) || !line) return;
      const person = people.find((entry) => entry.id === line.dataset.row);
      if (!person) return;
      saving.then(() => {
        if (!line.isConnected) return;
        if (sortedBy() === input.dataset.field && !rows.contains(document.activeElement)) { draw(); return; }
        if (line.contains(document.activeElement)) { touchUp(line, person); return; }
        line.outerHTML = employeeLine(person);
        count();
      });
    });
    rows.addEventListener('click', (event) => {
      const clear = event.target.closest('[data-clear]');
      if (clear) {
        const line = clear.closest('[data-row]');
        const person = people.find((entry) => entry.id === line?.dataset.row);
        if (person) save(line, person, { [clear.dataset.clear]: '' });
        return;
      }
      if (!event.target.closest('[data-remove]')) return;
      const person = people.find((entry) => entry.id === event.target.closest('[data-row]')?.dataset.row);
      if (person) confirmRemoveEmployee(person);
    });
    return view;
  }

  function confirmRemoveEmployee(person) {
    const view = labPage(`
      <section class="lab-screen">
        <p class="lab-eyebrow">${esc(t('Time cards'))}</p>
        <h1 class="lab-title">${esc(t('Remove {name} from the list?', { name: person.name }))}</h1>
        <p class="lab-intro">${esc(t('The name, the times and the note are removed.'))} ${esc(t('It cannot be brought back.'))}</p>
        <button id="ck-keep" class="primary" type="button">${esc(t('Keep it'))}</button>
        <button id="ck-go" class="ghost owner-danger" type="button">${esc(t('Remove'))}</button>
      </section>
    `, 'home', () => confirmRemoveEmployee(person));
    view.querySelector('#ck-keep').addEventListener('click', () => showEmployeeCheck());
    view.querySelector('#ck-go').addEventListener('click', async (event) => {
      event.currentTarget.disabled = true;
      const sent = await apiSend('DELETE', `/supervisor/employees/${person.id}`);
      showEmployeeCheck(sent.ok
        ? { said: t('{name} was removed from the list.', { name: person.name }) }
        : { said: `${sent.reason || t('That did not work.')} ${t('Nothing was changed.')}`, bad: true });
    });
    return view;
  }

  function confirmNewDay() {
    const view = labPage(`
      <section class="lab-screen">
        <p class="lab-eyebrow">${esc(t('Time cards'))}</p>
        <h1 class="lab-title">${esc(t('Start a new day?'))}</h1>
        <p class="lab-intro">${esc(t('The names stay. Every tick, time and note is cleared.'))} ${esc(t('Today goes to History, where it stays for 30 days.'))}</p>
        <button id="ck-keep" class="primary" type="button">${esc(t('Keep it'))}</button>
        <button id="ck-go" class="ghost owner-danger" type="button">${esc(t('New day'))}</button>
      </section>
    `, 'home', confirmNewDay);
    view.querySelector('#ck-keep').addEventListener('click', () => showEmployeeCheck());
    view.querySelector('#ck-go').addEventListener('click', async (event) => {
      event.currentTarget.disabled = true;
      const sent = await apiSend('POST', '/supervisor/employees/new-day');
      showEmployeeCheck(sent.ok
        ? { said: t('New day. The names are ready to tick. The day before is in History.') }
        : { said: `${sent.reason || t('That did not work.')} ${t('Nothing was changed.')}`, bad: true });
    });
    return view;
  }

  // -- Employee check: the days that were closed ------------------------
  // Read only. A day is what the list looked like when New day was
  // pressed; the server removes it 30 days later.
  const clockTime = (value) => {
    if (!value) return '';
    const [hours, minutes] = value.split(':').map(Number);
    return new Date(2000, 0, 1, hours, minutes).toLocaleTimeString(language.locale, { hour: 'numeric', minute: '2-digit' });
  };

  function dayCard(day) {
    return `
        <article class="sv-card ck-day" data-day="${esc(day.id)}">
          <div class="ck-day-head">
            <span class="who"><b>${esc(language.dateTime(day.closed_at))}</b><small>${esc(t('{here} of {all} here', { here: day.here, all: day.total }))}</small></span>
            <button class="ghost ck-day-remove" type="button">${esc(t('Remove'))}</button>
          </div>
          <ul class="ck-day-list">${(day.people ?? []).map((person) => `
            <li class="${person.present ? 'ck-was-here' : ''}">
              <span class="ck-day-mark" aria-hidden="true">${person.present ? '✓' : '–'}</span>
              <span class="who"><b>${esc(person.name)}</b><small>${esc([
                person.present ? t('Here') : t('Not ticked'),
                person.time_in ? t('In {time}', { time: clockTime(person.time_in) }) : '',
                person.time_out ? t('Out {time}', { time: clockTime(person.time_out) }) : '',
              ].filter(Boolean).join(' · '))}</small>${person.note ? `<span class="sv-body">${esc(person.note)}</span>` : ''}</span>
            </li>`).join('')}</ul>
        </article>`;
  }

  function showEmployeeHistory({ said = '', bad = false } = {}) {
    stopQuizClock();
    const view = labPage(`
      <section class="lab-screen">
        ${backLink('ck-back')}
        <p class="lab-eyebrow">${esc(t('Time cards'))}</p>
        <h1 class="lab-title tab-title">${esc(t('History'))}</h1>
        <p class="lab-intro tab-intro">${esc(t('Each day you closed with New day. A day is removed 30 days after it was closed. Only you see these.'))}</p>
        ${said ? `<div class="board-notice${bad ? ' board-notice-bad' : ''}" role="status"><p>${esc(said)}</p></div>` : ''}
        <div id="emp-days" class="sv-stack"><p class="lab-intro" role="status">${esc(t('Loading…'))}</p></div>
      </section>
    `, 'home', () => showEmployeeHistory());
    view.querySelector('#ck-back').addEventListener('click', () => showEmployeeCheck());
    const box = view.querySelector('#emp-days');
    let days = [];
    (async () => {
      const body = await api('/supervisor/employees/history');
      if (!box.isConnected) return;
      if (!body) {
        box.innerHTML = `<p class="lab-intro" role="status">${esc(t('Could not load the history. Try again in a moment.'))}</p>`;
        return;
      }
      days = body.days ?? [];
      box.innerHTML = days.length === 0
        ? `<p class="lab-intro">${esc(t('No days yet. A day is kept here when you press New day.'))}</p>`
        : days.map(dayCard).join('');
    })();
    box.addEventListener('click', (event) => {
      if (!event.target.closest('.ck-day-remove')) return;
      const day = days.find((entry) => entry.id === event.target.closest('[data-day]')?.dataset.day);
      if (day) confirmRemoveDay(day);
    });
    return view;
  }

  function confirmRemoveDay(day) {
    const view = labPage(`
      <section class="lab-screen">
        <p class="lab-eyebrow">${esc(t('History'))}</p>
        <h1 class="lab-title">${esc(t('Remove this day?'))}</h1>
        <p class="lab-intro">${esc(language.dateTime(day.closed_at))} · ${esc(t('{here} of {all} here', { here: day.here, all: day.total }))}. ${esc(t('It cannot be brought back.'))}</p>
        <button id="ck-keep" class="primary" type="button">${esc(t('Keep it'))}</button>
        <button id="ck-go" class="ghost owner-danger" type="button">${esc(t('Remove'))}</button>
      </section>
    `, 'home', () => confirmRemoveDay(day));
    view.querySelector('#ck-keep').addEventListener('click', () => showEmployeeHistory());
    view.querySelector('#ck-go').addEventListener('click', async (event) => {
      event.currentTarget.disabled = true;
      const sent = await apiSend('DELETE', `/supervisor/employees/history/${day.id}`);
      showEmployeeHistory(sent.ok
        ? { said: t('Day removed.') }
        : { said: `${sent.reason || t('That did not work.')} ${t('Nothing was changed.')}`, bad: true });
    });
    return view;
  }

  // -- New hires ---------------------------------------------------------
  let hireOrder = '';
  const daysLeftText = (day) => {
    if (day >= TRAINING_DAYS) return t('Training done');
    if (day <= 0) return t('Not started');
    const left = TRAINING_DAYS - day;
    return left === 1 ? t('1 day left') : t('{n} days left', { n: left });
  };

  function hireLine(person) {
    const day = person.day ?? 0;
    return `
          <div class="ck-line${day >= TRAINING_DAYS ? ' ck-done' : ''}" data-row="${esc(person.id)}">
            <div class="ck-top">
              <input class="ck-cell ck-name" type="text" data-field="name" maxlength="40" autocomplete="off" value="${esc(person.name)}" aria-label="${esc(t('Name'))}">
              <label class="ck-day"><input class="ck-cell" type="number" inputmode="numeric" min="0" max="${TRAINING_DAYS}" step="1" data-field="day" value="${day}" aria-label="${esc(t('Training day for {name}, out of {total}', { name: person.name, total: TRAINING_DAYS }))}"><span aria-hidden="true">/ ${TRAINING_DAYS}</span></label>
            </div>
            <div class="ck-note">
              <label class="ck-since"><span>${esc(t('Started'))}</span><input class="ck-cell" type="date" data-field="since" min="1950-01-01" max="${isoToday()}" value="${esc(person.since ?? '')}" aria-label="${esc(t('Start date for {name}', { name: person.name }))}"></label>
              <span class="ck-prog"><progress max="${TRAINING_DAYS}" value="${day}" aria-label="${esc(t('Training pack progress for {name}', { name: person.name }))}"></progress><small>${esc(daysLeftText(day))}</small></span>
              <button class="ck-x" type="button" data-remove aria-label="${esc(t('Remove {name}', { name: person.name }))}">×</button>
            </div>
          </div>`;
  }

  function showNewHires({ said = '', bad = false } = {}) {
    stopQuizClock();
    const view = labPage(`
      <section class="lab-screen ck-hire">
        ${backLink('ck-back')}
        <p class="lab-eyebrow">${esc(t('Supervisor'))}</p>
        <h1 class="lab-title tab-title">${esc(t('New hires'))}</h1>
        <p class="lab-intro tab-intro">${esc(t('Write the day of the {total}-day training pack each person has reached.', { total: TRAINING_DAYS }))}</p>
        ${said ? `<div class="board-notice${bad ? ' board-notice-bad' : ''}" role="status"><p>${esc(said)}</p></div>` : ''}
        <div class="ck-add">
          <label class="sr-only" for="hire-new">${esc(t('Add a name'))}</label>
          <input id="hire-new" type="text" autocomplete="off" maxlength="40" placeholder="${esc(t('Add a name'))}">
          <button id="hire-add" class="primary sv-post-btn" type="button">${esc(t('Add'))}</button>
        </div>
        <div class="ck-bar">
          <span class="ck-count ck-count-first" id="hire-count" role="status"></span>
        </div>
        <div class="ck-bar ck-sort" role="group" aria-label="${esc(t('Sort by'))}">
          <span class="ck-sort-label" aria-hidden="true">${esc(t('Sort by'))}</span>
          <button class="ghost" type="button" data-order="name" aria-pressed="false">${esc(t('A to Z'))}</button>
          <button class="ghost" type="button" data-order="since" aria-pressed="false">${esc(t('Start date'))}</button>
          <button class="ghost" type="button" data-order="day" aria-pressed="false">${esc(t('Training'))}</button>
        </div>
        <p class="notice" id="hire-said" role="status" hidden></p>
        <div class="ck-sheet">
          <div class="ck-sheet-head" aria-hidden="true"><span>${esc(t('Name'))}</span><span>${esc(t('Day'))}</span><span class="ck-wide">${esc(t('Started'))}</span><span class="ck-wide">${esc(t('Progress'))}</span><span class="ck-wide"></span></div>
          <div id="hire-rows"><p class="ck-empty" role="status">${esc(t('Loading…'))}</p></div>
        </div>
        <p class="sv-meta" id="hire-kept"></p>
      </section>
    `, 'home', () => showNewHires());
    const rows = view.querySelector('#hire-rows');
    const field = view.querySelector('#hire-new');
    const note = view.querySelector('#hire-said');
    let people = [];
    const tell = (text) => { note.hidden = !text; note.textContent = text; };
    const refused = (result) => `${result.reason || t('That did not work.')} ${t('Nothing was changed.')}`;
    const count = () => {
      view.querySelector('#hire-count').textContent = people.length === 0
        ? ''
        : t('{done} of {all} finished training', { done: people.filter((person) => person.day >= TRAINING_DAYS).length, all: people.length });
    };
    const draw = () => {
      rows.innerHTML = people.length === 0
        ? `<p class="ck-empty">${esc(t('No names yet. Add the first one above.'))}</p>`
        : sortHires(people, hireOrder).map(hireLine).join('');
      view.querySelectorAll('[data-order]').forEach((button) => {
        button.setAttribute('aria-pressed', String(button.dataset.order === hireOrder));
      });
      view.querySelector('.ck-sort').hidden = people.length < 2;
      count();
    };
    // pressing the order that is on puts the list back as it was added
    view.querySelector('.ck-sort').addEventListener('click', (event) => {
      const order = event.target.closest('[data-order]')?.dataset.order;
      if (!order) return;
      hireOrder = hireOrder === order ? '' : order;
      draw();
    });

    view.querySelector('#ck-back').addEventListener('click', showHome);
    (async () => {
      const body = await api('/supervisor/new-hires');
      if (!rows.isConnected) return;
      if (!body) {
        rows.innerHTML = `<p class="ck-empty" role="status">${esc(t('Could not load the list. Try again in a moment.'))}</p>`;
        return;
      }
      people = body.hires ?? [];
      view.querySelector('#hire-kept').textContent = t('Saved to your account. Only you see this list. A name you do not use for {days} days is removed.', { days: body.kept_days ?? 90 });
      draw();
    })();

    const add = async () => {
      const name = field.value.trim();
      if (!name) { field.focus(); return; }
      view.querySelector('#hire-add').disabled = true;
      const result = await apiSend('POST', '/supervisor/new-hires', { name });
      view.querySelector('#hire-add').disabled = false;
      if (!result.ok || !result.data) { tell(refused(result)); return; }
      tell('');
      field.value = '';
      people.push(result.data);
      draw();
      field.focus();
    };
    view.querySelector('#hire-add').addEventListener('click', add);
    field.addEventListener('keydown', (event) => { if (event.key === 'Enter') add(); });

    // Every change goes to the server as it is made. If the server says
    // no, the row goes back to what the server last agreed to.
    let saving = Promise.resolve();
    rows.addEventListener('change', async (event) => {
      const line = event.target.closest('[data-row]');
      const name = event.target.dataset.field;
      if (!line || !name) return;
      const person = people.find((entry) => entry.id === line.dataset.row);
      if (!person) return;
      let value = event.target.value;
      if (name === 'day') {
        value = cleanDay(value);
        if (value === null) {
          tell(`${t('Type a day from 0 to {total}.', { total: TRAINING_DAYS })} ${t('Nothing was changed.')}`);
          line.outerHTML = hireLine(person);
          return;
        }
      }
      const result = await (saving = saving.then(() => apiSend('PUT', `/supervisor/new-hires/${person.id}`, { [name]: value })));
      if (!rows.isConnected) return;
      if (result.ok && result.data) {
        Object.assign(person, result.data);
        tell('');
      } else {
        tell(refused(result));
      }
      if (!line.isConnected) return;
      // a date being picked is left alone until the field is left
      if (isPicker(event.target) && event.target === document.activeElement) return;
      // a change to what the list is sorted by moves the row
      if (hireOrder === name) { draw(); return; }
      line.outerHTML = hireLine(person);
      count();
    });
    rows.addEventListener('focusout', (event) => {
      const input = event.target;
      const line = input.closest?.('[data-row]');
      if (!isPicker(input) || !line) return;
      const person = people.find((entry) => entry.id === line.dataset.row);
      if (!person) return;
      saving.then(() => {
        if (!line.isConnected || line.contains(document.activeElement)) return;
        if (hireOrder === input.dataset.field && !rows.contains(document.activeElement)) { draw(); return; }
        line.outerHTML = hireLine(person);
        count();
      });
    });
    rows.addEventListener('click', (event) => {
      if (!event.target.closest('[data-remove]')) return;
      const person = people.find((entry) => entry.id === event.target.closest('[data-row]')?.dataset.row);
      if (person) confirmRemoveHire(person);
    });
    return view;
  }

  function confirmRemoveHire(person) {
    const view = labPage(`
      <section class="lab-screen">
        <p class="lab-eyebrow">${esc(t('New hires'))}</p>
        <h1 class="lab-title">${esc(t('Remove {name} from the list?', { name: person.name }))}</h1>
        <p class="lab-intro">${esc(t('The name, the start date and the training day are removed.'))} ${esc(t('It cannot be brought back.'))}</p>
        <button id="ck-keep" class="primary" type="button">${esc(t('Keep it'))}</button>
        <button id="ck-go" class="ghost owner-danger" type="button">${esc(t('Remove'))}</button>
      </section>
    `, 'home', () => confirmRemoveHire(person));
    view.querySelector('#ck-keep').addEventListener('click', () => showNewHires());
    view.querySelector('#ck-go').addEventListener('click', async (event) => {
      event.currentTarget.disabled = true;
      const sent = await apiSend('DELETE', `/supervisor/new-hires/${person.id}`);
      showNewHires(sent.ok
        ? { said: t('{name} was removed from the list.', { name: person.name }) }
        : { said: `${sent.reason || t('That did not work.')} ${t('Nothing was changed.')}`, bad: true });
    });
    return view;
  }

  return { showCarCheck, showEmployeeCheck, showNewHires };
}
