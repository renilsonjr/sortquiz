// Car check and Employee check, two tools on a supervisor's Home.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createLanguage } from '../src/i18n.js';
import {
  CAR_KEY, CAR_MAX_DIGITS, CAR_NOTE_MAX, cleanNumber, compareNumbers, sortNumbers, sortCars, readCarList, tenure, sortPeople,
  TRAINING_DAYS, cleanDay, sortHires,
} from '../src/supervisorChecks.js';

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');
const checks = read('../src/supervisorChecks.js');
const screens = read('../src/supervisorScreens.js');
const app = read('../src/app.js');
const page = read('../index.html');

test('Car check orders by value, lowest first or highest first', () => {
  const list = ['418', '102', '377', '56', '290', '134'];
  assert.deepEqual(sortNumbers(list, 'up'), ['56', '102', '134', '290', '377', '418']);
  assert.deepEqual(sortNumbers(list, 'down'), ['418', '377', '290', '134', '102', '56']);
  // the list given is not changed
  assert.equal(list[0], '418');
});

test('Car check keeps a number as it was typed', () => {
  // 9 comes before 10: by value, not by the first character
  assert.deepEqual(sortNumbers(['10', '9', '100'], 'up'), ['9', '10', '100']);
  // leading zeros are kept on the sheet and ignored for the order
  assert.deepEqual(sortNumbers(['0100', '007', '12'], 'up'), ['007', '12', '0100']);
  // longer than a Number holds exactly
  assert.ok(compareNumbers('900000000001', '900000000002') < 0);
  assert.equal(compareNumbers('42', '42'), 0);
  assert.equal(cleanNumber(' 4a1-8 '), '418');
  assert.equal(cleanNumber('1'.repeat(40)).length, CAR_MAX_DIGITS);
});

test('every car has a note, and the note follows its number', () => {
  const store = (value) => ({ getItem: (key) => (key === CAR_KEY ? value : null) });
  const saved = JSON.stringify([{ number: '418', note: '6 boxes, 2 smalls' }, { number: '', note: 'no number' }, { number: '56', note: 7 }, { number: '102', note: 'x'.repeat(300) }]);
  const list = readCarList(store(saved));
  assert.deepEqual(list.map((car) => car.number), ['418', '56', '102']);
  assert.equal(list[0].note, '6 boxes, 2 smalls');
  assert.equal(list[1].note, '');
  assert.equal(list[2].note.length, CAR_NOTE_MAX);
  assert.deepEqual(sortCars(list, 'up').map((car) => [car.number, car.note.slice(0, 7)]), [['56', ''], ['102', 'xxxxxxx'], ['418', '6 boxes']]);
  assert.equal(sortCars(list, 'down')[0].note, '6 boxes, 2 smalls');
  assert.equal(list[0].number, '418', 'the list given is not changed');
  const car = checks.slice(checks.indexOf('function showCarCheck'), checks.indexOf('// -- Employee check'));
  // typed text is escaped, saved as it is typed, and never sent anywhere
  assert.match(car, /value="\$\{esc\(car\.note\)\}" data-note="\$\{index\}"/);
  assert.match(car, /list\[Number\(noted\)\]\.note = event\.target\.value\.slice\(0, CAR_NOTE_MAX\);\s*saveCarList\(kept\(\)\);/);
  const es = createLanguage(null);
  es.set('es');
  assert.equal(es.text('Each car has a line for a note.'), 'Cada carro tiene una línea para una nota.');
});

test('Car check stays on the phone, and a broken store is an empty list', () => {
  const store = (value) => ({ getItem: (key) => (key === CAR_KEY ? value : null) });
  // a list saved before notes existed is plain numbers
  assert.deepEqual(readCarList(store('["418","x","10 2"]')), [{ number: '418', note: '' }, { number: '102', note: '' }]);
  assert.deepEqual(readCarList(store('not json')), []);
  assert.deepEqual(readCarList(store('{"a":1}')), []);
  assert.deepEqual(readCarList(null), []);
  // nothing about cars goes to the server
  const car = checks.slice(checks.indexOf('function showCarCheck'), checks.indexOf('// -- Employee check'));
  assert.doesNotMatch(car, /api\(|apiSend\(/);
  assert.ok(car.includes("t('This list stays on this phone.')"));
});

test('Employee check sends every change to the server', () => {
  assert.match(checks, /api\('\/supervisor\/employees'\)/);
  assert.match(checks, /apiSend\('POST', '\/supervisor\/employees', \{ name \}\)/);
  assert.match(checks, /apiSend\('PUT', `\/supervisor\/employees\/\$\{person\.id\}`, change\)/);
  assert.match(checks, /apiSend\('DELETE', `\/supervisor\/employees\/\$\{person\.id\}`\)/);
  assert.match(checks, /apiSend\('POST', '\/supervisor\/employees\/new-day'\)/);
  // arriving fills the time in only when none is written
  assert.match(checks, /name === 'present' && event\.target\.checked && !person\.time_in\) change\.time_in = timeNow\(\)/);
  // names are never kept on the phone
  const emp = checks.slice(checks.indexOf('// -- Employee check'));
  assert.doesNotMatch(emp, /storage|localStorage/);
});

test('Employee check asks before removing a name or starting a new day', () => {
  assert.match(checks, /function confirmRemoveEmployee\(person\)/);
  assert.match(checks, /function confirmNewDay\(\)/);
  assert.match(checks, /confirmClearCars\(\)/);
  assert.match(checks, /function confirmRemoveDay\(day\)/);
  assert.match(checks, /function confirmRemoveHire\(person\)/);
  assert.equal(checks.match(/id="ck-keep" class="primary"/g).length, 5);
});

test('what a person typed is drawn as text, and the limits match the server', () => {
  for (const raw of ['${person.name}', '${person.note}', '${number}"']) {
    assert.ok(!checks.includes(`value="${raw}`), `unescaped ${raw}`);
  }
  assert.match(checks, /value="\$\{esc\(person\.name\)\}"/);
  assert.match(checks, /value="\$\{esc\(person\.note\)\}"/);
  const rule = read('../backend/auth/employee_check.py');
  assert.match(rule, /^NAME_MAX = 40$/m);
  assert.match(rule, /^NOTE_MAX = 120$/m);
  assert.match(checks, /data-field="name" maxlength="40"/);
  assert.match(checks, /data-field="note" maxlength="120"/);
});

test('both tools open from the supervisor Home and go back to it', () => {
  assert.match(screens, /import \{ createSupervisorChecks \} from '\.\/supervisorChecks\.js'/);
  assert.match(screens, /#sv-go-cars'\)\.addEventListener\('click', \(\) => checks\.showCarCheck\(\)\)/);
  assert.match(screens, /#sv-go-employees'\)\.addEventListener\('click', \(\) => checks\.showEmployeeCheck\(\)\)/);
  assert.match(checks, /#ck-back'\)\.addEventListener\('click', showHome\)/);
  assert.match(app, /storage: typeof localStorage === 'undefined' \? null : localStorage/);
  // fetched with the supervisor screens, only for staff (boot-preload.test.mjs)
  assert.doesNotMatch(page, /<link rel="modulepreload" href="src\/supervisorChecks\.js">/);
});

test('the sheet styles sit before the Handler block, and the wide layout puts the note on the line', () => {
  const at = page.indexOf('.ck-sheet {');
  assert.ok(at > 0 && at < page.indexOf('Handler, the conveyor mini-game (#395)'));
  assert.match(page, /\.ck-emp \.ck-top, \.ck-emp \.ck-note \{ display: contents; \}/);
  assert.match(page, /\.ck-bar button\[aria-pressed="true"\] \{ border-color: var\(--gold-ring\); color: var\(--gold-ring\); \}/);
});

test('the two tools speak Spanish', () => {
  const es = createLanguage(null);
  es.set('es');
  assert.equal(es.text('Car check'), 'Control de carros');
  assert.equal(es.text('Time cards'), 'Tarjetas de tiempo');
  assert.equal(es.text('{here} of {all} here', { here: 3, all: 5 }), '3 de 5 aquí');
  assert.equal(es.text('Lowest first'), 'Menor primero');
});

test('a closed day is read in History for 30 days, and never changed there', () => {
  const history = checks.slice(checks.indexOf('// -- Employee check: the days that were closed'), checks.indexOf('// -- New hires'));
  assert.match(history, /api\('\/supervisor\/employees\/history'\)/);
  assert.match(history, /apiSend\('DELETE', `\/supervisor\/employees\/history\/\$\{day\.id\}`\)/);
  // read only: the one write is removing a day
  assert.equal(history.match(/apiSend\(/g).length, 1);
  assert.doesNotMatch(history, /<input/);
  assert.match(history, /<b>\$\{esc\(person\.name\)\}<\/b>/);
  assert.match(history, /\$\{esc\(person\.note\)\}/);
  // the screens say 30 and the server keeps 30
  assert.match(read('../backend/auth/employee_check.py'), /^HISTORY_DAYS = 30$/m);
  assert.ok(checks.includes("t('Today goes to History, where it stays for 30 days.')"));
  assert.match(checks, /#emp-history'\)\.addEventListener\('click', \(\) => showEmployeeHistory\(\)\)/);
  const es = createLanguage(null);
  es.set('es');
  assert.equal(es.text('History'), 'Historial');
});

test('Time cards says how long since a person started', () => {
  const today = new Date(2026, 11, 5);
  assert.deepEqual(tenure('2019-03-15', today), { years: 7, months: 8 });
  assert.deepEqual(tenure('2019-12-05', today), { years: 7, months: 0 });
  // the month only counts once its day has come
  assert.deepEqual(tenure('2019-12-06', today), { years: 6, months: 11 });
  assert.deepEqual(tenure('2026-11-20', today), { years: 0, months: 0 });
  for (const none of ['', null, undefined, '15/03/2019', '2027-01-01']) assert.equal(tenure(none, today), null);
});

test('Time cards sorts A to Z, by seniority and by time in', () => {
  const people = [
    { name: 'maria t', since: '2021-06-01', time_in: '17:10' },
    { name: 'Andre', since: '', time_in: '16:55' },
    { name: 'Zoe', since: '2015-02-10', time_in: '' },
    { name: 'andre b', since: '2021-06-01', time_in: '16:55' },
  ];
  const names = (order) => sortPeople(people, order).map((person) => person.name);
  assert.deepEqual(names('name'), ['Andre', 'andre b', 'maria t', 'Zoe']);
  // who started first is on top; a line with no date goes under the rest,
  // and two equal lines keep the order they were added in
  assert.deepEqual(names('seniority'), ['Zoe', 'maria t', 'andre b', 'Andre']);
  assert.deepEqual(names('time_in'), ['Andre', 'andre b', 'maria t', 'Zoe']);
  assert.deepEqual(names(''), ['maria t', 'Andre', 'Zoe', 'andre b']);
  assert.equal(people[0].name, 'maria t', 'the list given is not changed');
});

test('the Since field is sent like every other change, and the order is only a view', () => {
  const emp = checks.slice(checks.indexOf('// -- Employee check'));
  assert.match(emp, /type="date" data-field="since" min="1950-01-01" max="\$\{isoToday\(\)\}" value="\$\{esc\(person\.since \?\? ''\)\}"/);
  assert.match(emp, /sortPeople\(people, empOrder\)\.map\(employeeLine\)/);
  // sorting never talks to the server
  const sort = emp.slice(emp.indexOf("view.querySelector('.ck-sort').addEventListener"), emp.indexOf("view.querySelector('#ck-back')"));
  assert.doesNotMatch(sort, /api\(|apiSend\(/);
  for (const order of ['name', 'seniority', 'time_in']) assert.match(emp, new RegExp(`data-order="${order}" aria-pressed="false"`));
  const es = createLanguage(null);
  es.set('es');
  assert.equal(es.text('Seniority'), 'Antigüedad');
  assert.equal(es.text('{y} yr {m} mo', { y: 7, m: 8 }), '7 a 8 m');
});

test('New hires reads a training day as a whole number inside the pack', () => {
  assert.equal(TRAINING_DAYS, 30);
  assert.match(read('../backend/auth/new_hires.py'), /^TRAINING_DAYS = 30$/m);
  assert.equal(cleanDay('12'), 12);
  assert.equal(cleanDay(' 0 '), 0);
  assert.equal(cleanDay('30'), 30);
  for (const bad of ['31', '-1', '2.5', '', 'ten', null, undefined, '1e1']) assert.equal(cleanDay(bad), null, String(bad));
});

test('New hires sorts A to Z, by start date and by training day', () => {
  const list = [
    { id: 'a', name: 'maria', since: '2026-11-20', day: 12 },
    { id: 'b', name: 'Andre', since: '', day: 0 },
    { id: 'c', name: 'Zoe', since: '2026-10-01', day: 30 },
    { id: 'd', name: 'Ben', since: '2026-11-20', day: 0 },
  ];
  const ids = (order) => sortHires(list, order).map((person) => person.id).join('');
  assert.equal(ids('name'), 'bdac');
  // earliest start first, no date last, equal dates in the order added
  assert.equal(ids('since'), 'cadb');
  // fewest days first; day 0 is a value, not a blank
  assert.equal(ids('day'), 'bdac');
  assert.equal(ids(''), 'abcd');
  assert.equal(list.map((person) => person.id).join(''), 'abcd');
});

test('New hires opens from Home, saves every change, and asks before removing', () => {
  assert.match(screens, /tool\('sv-go-hires', 't-hires', ART\.hires, t\('New hires'\)/);
  assert.match(screens, /#sv-go-hires'\)\.addEventListener\('click', \(\) => checks\.showNewHires\(\)\)/);
  const hires = checks.slice(checks.indexOf('// -- New hires'));
  assert.match(hires, /api\('\/supervisor\/new-hires'\)/);
  assert.match(hires, /apiSend\('POST', '\/supervisor\/new-hires', \{ name \}\)/);
  assert.match(hires, /apiSend\('PUT', `\/supervisor\/new-hires\/\$\{person\.id\}`, \{ \[name\]: value \}\)/);
  assert.match(hires, /apiSend\('DELETE', `\/supervisor\/new-hires\/\$\{person\.id\}`\)/);
  // a day that is not one is never sent
  assert.match(hires, /value = cleanDay\(value\);\s+if \(value === null\) \{[\s\S]{0,260}?return;\s+\}\s+\}\s+const result = await \(saving = saving\.then\(\(\) => apiSend\('PUT'/);
  assert.match(hires, /type="number" inputmode="numeric" min="0" max="\$\{TRAINING_DAYS\}"/);
  assert.match(hires, /<progress max="\$\{TRAINING_DAYS\}" value="\$\{day\}"/);
  assert.match(hires, /value="\$\{esc\(person\.name\)\}"/);
  for (const order of ['name', 'since', 'day']) assert.ok(hires.includes(`data-order="${order}"`), order);
  assert.match(hires, /view\.querySelector\('#ck-back'\)\.addEventListener\('click', showHome\)/);
});

test('New hires has its styles before the Handler block, a wide layout, and Spanish', () => {
  const handler = page.indexOf('Handler, the conveyor mini-game (#395)');
  assert.ok(page.indexOf('.ck-hire .ck-note') > 0 && page.indexOf('.ck-hire .ck-note') < handler);
  assert.ok(page.indexOf('.t-hires') < handler);
  const wide = page.slice(page.lastIndexOf('@media (min-width: 900px)'));
  assert.match(wide, /\.ck-hire \.ck-top, \.ck-hire \.ck-note \{ display: contents; \}/);
  assert.match(wide, /\.oh-tools \{ grid-template-columns: repeat\(3, 1fr\); \}/);
  const es = createLanguage(null);
  es.set('es');
  assert.equal(es.text('New hires'), 'Nuevos empleados');
  assert.equal(es.text('{n} days left', { n: 18 }), 'Faltan 18 días');
  assert.equal(es.text('Training done'), 'Capacitación terminada');
  assert.equal(es.text('{done} of {all} finished training', { done: 1, all: 4 }), '1 de 4 terminaron la capacitación');
});

test('a time being picked is not drawn over, and each time has a button that clears it', () => {
  const emp = checks.slice(checks.indexOf('function showEmployeeCheck'), checks.indexOf('function confirmRemoveEmployee'));
  // the picker says "change" while it is still open; the row waits
  assert.match(checks, /const isPicker = \(input\) => input\?\.type === 'time' \|\| input\?\.type === 'date';/);
  assert.match(emp, /if \(isPicker\(input\) && input === document\.activeElement\) \{ touchUp\(line, person\); return; \}/);
  assert.match(emp, /rows\.addEventListener\('focusout'/);
  // changes go one after the other, so the last one made is the one kept
  assert.match(emp, /await \(saving = saving\.then\(\(\) => apiSend\('PUT', `\/supervisor\/employees\/\$\{person\.id\}`, change\)\)\)/);
  // a button per time, there only when a time is written, sending ''
  for (const name of ['time_in', 'time_out']) assert.match(checks, new RegExp(`timeCell\\(person, '${name}'`));
  assert.match(checks, /data-clear="\$\{name\}" aria-label="\$\{esc\(clearLabel\)\}"\$\{person\[name\] \? '' : ' hidden'\}/);
  assert.match(emp, /save\(line, person, \{ \[clear\.dataset\.clear\]: '' \}\)/);
  assert.match(page, /\.ck-clear\[hidden\] \{ display: none; \}/);
  // New hires waits the same way for its date
  const hires = checks.slice(checks.indexOf('function showNewHires'), checks.indexOf('function confirmRemoveHire'));
  assert.match(hires, /if \(isPicker\(event\.target\) && event\.target === document\.activeElement\) return;/);
  assert.match(hires, /rows\.addEventListener\('focusout'/);
  const es = createLanguage(null);
  es.set('es');
  assert.equal(es.text('Clear time in for {name}', { name: 'Ana' }), 'Borrar hora de entrada de Ana');
  assert.equal(es.text('Clear time out for {name}', { name: 'Ana' }), 'Borrar hora de salida de Ana');
});

test('the Sort chart is a tool on Home for a supervisor and the owner', () => {
  // one toolbox for both, so the tile needs no owner check
  assert.match(screens, /tool\('sv-go-chart', 't-chart', ART\.chart, t\('Sort chart'\)/);
  assert.match(screens, /#sv-go-chart'\)\.addEventListener\('click', \(\) => showSortChart\(showHome\)\)/);
  assert.match(app, /showSortChart: \(back\) => showStudy\(back\)/);
  // opened from Home it stays under Home and shows the way back; a player's
  // own way in (a click handler, so an event and not a function) does not
  const study = app.slice(app.indexOf('function showStudy(back)'), app.indexOf('// One test in the picker.'));
  assert.match(study, /const fromHome = typeof back === 'function';/);
  assert.match(study, /\$\{fromHome \? backLink\('chart-back'\) : ''\}/);
  assert.match(study, /`, fromHome \? 'home' : 'practice', fromHome \? \(\) => showStudy\(back\) : showStudy\);/);
  assert.match(page, /\.t-chart \{ --tint: #f08a7a; \}/);
  const es = createLanguage(null);
  es.set('es');
  assert.equal(es.text('Sort chart'), 'Tabla de sort');
});
