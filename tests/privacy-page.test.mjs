// The privacy page: one file per language, linked from the sign-in footer
// and from Settings, and true to what the app keeps.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { screensSource } from './helpers/screens-source.mjs';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const app = screensSource();
const auth = read('src/auth.js');
const i18n = read('src/i18n.js');
const pages = { en: read('assets/privacy/privacy-en.html'), es: read('assets/privacy/privacy-es.html') };

test('the sign-in footer and Settings link to it, in the reader\'s language', () => {
  assert.match(auth, /<a id="auth-privacy" class="auth-footer-link" href="\$\{privacyHref\(\)\}" target="_blank" rel="noopener">\$\{forgotText\('Privacy'\)\}<\/a>/);
  assert.match(auth, /assets\/privacy\/privacy-\$\{forgotText\('Privacy'\) === 'Privacy' \? 'en' : 'es'\}\.html/);
  assert.match(app, /<a id="profile-privacy" class="auth-footer-link" href="assets\/privacy\/privacy-\$\{language\.code === 'es' \? 'es' : 'en'\}\.html" target="_blank" rel="noopener">/);
});

test('the link text has Spanish in both tables', () => {
  assert.match(auth, /'Privacy': 'Privacidad',/);
  assert.match(i18n, /'Privacy': 'Privacidad',/);
});

test('each page is self-contained: no script, nothing from another site', () => {
  for (const [code, html] of Object.entries(pages)) {
    assert.match(html, new RegExp(`<html lang="${code}">`));
    assert.doesNotMatch(html, /<script|<link |src="https?:|url\(https?:/i, code);
  }
});

test('both pages say the same things', () => {
  for (const html of Object.values(pages)) {
    for (const fact of ['15', '30', '7', 'renilson.rjwork@gmail.com', 'Renilson Rodrigues']) {
      assert.ok(html.includes(fact), fact);
    }
    assert.equal((html.match(/<section>/g) || []).length, 4);
  }
});

test('the pages tell the truth about the export download and the Shift log', () => {
  for (const html of Object.values(pages)) {
    assert.ok(html.includes('cdn.sheetjs.com'), 'names the one outside download');
    assert.ok(html.includes('Shift log'), 'mentions the Shift log kept on the device');
  }
  assert.doesNotMatch(pages.en, /No other company’s code runs in the app\.</);
  assert.doesNotMatch(pages.es, /no se ejecuta código de ninguna otra empresa\.</);
});

test('the backup period counts the provider\'s margin, in both languages', () => {
  // 7 days is what we configure; the hosting provider may hold backup data
  // up to 3 days more before removing it. Saying "7 days" alone understated
  // how long a deleted account can still exist in a backup.
  assert.match(pages.en, /Backups: kept 7 days\. [^<]*3 more days[^<]*10 days at most\./);
  assert.match(pages.es, /Copias de seguridad: se guardan 7 días\. [^<]*3 días más[^<]*10 días como máximo\./);
});

test('the pages say what a supervisor\'s test keeps, and for how long (#566)', () => {
  // the number on the page is the number the server deletes by
  const rule = read('backend/auth/test_results.py');
  assert.match(rule, /^RETENTION_DAYS = 90$/m);
  assert.match(pages.en, /Tests a supervisor gives:<\/strong>[^<]*the name the supervisor types for that person/);
  assert.match(pages.en, /Results of tests a supervisor gives: removed 90 days after the test\./);
  assert.match(pages.en, /If a supervisor tested you and you want that result removed, ask that supervisor\./);
  assert.match(pages.es, /Pruebas que aplica un supervisor:<\/strong>[^<]*el nombre que el supervisor escribe para esa persona/);
  assert.match(pages.es, /Resultados de las pruebas que aplica un supervisor: se eliminan 90 días después de la prueba\./);
  assert.match(pages.es, /Si un supervisor te evaluó y quieres que se quite ese resultado, pídeselo a ese supervisor\./);
});

test('the pages say what Sort Social keeps, and that a private post is still stored (#568)', () => {
  assert.match(pages.en, /Sort Social:<\/strong>[^<]*posts, replies and likes/);
  assert.match(pages.en, /“Only I can see” is shown only to the person who wrote it, but it is still stored on our server\./);
  assert.match(pages.en, /Sort Social posts and replies: until the person who wrote them deletes them, the owner removes them, or that person deletes their account\./);
  assert.match(pages.es, /Sort Social:<\/strong>[^<]*publicaciones, respuestas y «me gusta»/);
  assert.match(pages.es, /«Solo yo la veo» solo se le muestra a quien la escribió, pero aun así se guarda en nuestro servidor\./);
  assert.match(pages.es, /Publicaciones y respuestas de Sort Social: hasta que quien las escribió las elimine, el dueño las quite o esa persona elimine su cuenta\./);
});

test('the pages say what Employee check keeps, who sees it and for how long', () => {
  const rule = readFileSync(new URL('../backend/auth/employee_check.py', import.meta.url), 'utf8');
  assert.match(rule, /^RETENTION_DAYS = 90$/m);
  assert.match(pages.en, /Time cards:<\/strong>[^<]*the name the supervisor types[^<]*only that supervisor can see it/);
  assert.match(pages.en, /Time cards: a name and what is written beside it are removed 90 days after the supervisor last used that line\./);
  assert.match(pages.en, /If you are on a supervisor’s Time cards or New hires list and want to be taken off it, ask that supervisor\./);
  assert.match(pages.es, /Tarjetas de tiempo:<\/strong>[^<]*el nombre que el supervisor escribe[^<]*solo ese supervisor puede verla/);
  assert.match(pages.es, /Tarjetas de tiempo: un nombre y lo escrito a su lado se eliminan 90 días después de la última vez que el supervisor usó esa línea\./);
  assert.match(pages.es, /Si estás en la lista de Tarjetas de tiempo o de Nuevos empleados de un supervisor y quieres que te quite, pídeselo a ese supervisor\./);
});

test('the pages say what New hires keeps, who sees it and for how long', () => {
  const rule = readFileSync(new URL('../backend/auth/new_hires.py', import.meta.url), 'utf8');
  assert.match(rule, /^RETENTION_DAYS = 90$/m);
  assert.match(rule, /^TRAINING_DAYS = 30$/m);
  assert.match(pages.en, /New hires:<\/strong>[^<]*the name the supervisor types[^<]*30-day training pack[^<]*only that supervisor can see it/);
  assert.match(pages.en, /New hires: a name and what is written beside it are removed 90 days after the supervisor last used that line\./);
  assert.match(pages.es, /Nuevos empleados:<\/strong>[^<]*el nombre que el supervisor escribe[^<]*capacitación de 30 días[^<]*solo ese supervisor puede verla/);
  assert.match(pages.es, /Nuevos empleados: un nombre y lo escrito a su lado se eliminan 90 días después de la última vez que el supervisor usó esa línea\./);
});

test('the pages say Time cards can hold the date a person started', () => {
  const rule = readFileSync(new URL('../backend/auth/employee_check.py', import.meta.url), 'utf8');
  assert.match(rule, /"since": "seniority_date",/);
  assert.match(pages.en, /Time cards:<\/strong>[^<]*the date the person started \(if the supervisor writes it\)/);
  assert.match(pages.es, /Tarjetas de tiempo:<\/strong>[^<]*la fecha en que la persona empezó \(si el supervisor la escribe\)/);
});

test('the pages say the Time cards history is kept 30 days', () => {
  const rule = readFileSync(new URL('../backend/auth/employee_check.py', import.meta.url), 'utf8');
  assert.match(rule, /^HISTORY_DAYS = 30$/m);
  assert.match(pages.en, /the day that ended is kept as history for 30 days and then removed/);
  assert.match(pages.es, /el día que terminó se guarda como historial durante 30 días y después se elimina/);
});

test('#610 the page says the owner sees group totals, without names', () => {
  assert.match(pages.en, /The owner sees Quiz Cup totals for the whole group, such as how many people played and which chart rows are missed most, without names\./);
  assert.match(pages.es, /El dueño ve totales de la Quiz Cup de todo el grupo, como cuántas personas jugaron y qué filas de la tabla se fallan más, sin nombres\./);
});

test('the pages say what a temporary chart change keeps', () => {
  assert.match(pages.en, /Temporary chart changes:<\/strong>[^<]*the reason the supervisor writes[^<]*Only that supervisor and the owner can see who asked and why\./);
  assert.match(pages.en, /Temporary chart changes: kept as the history of the chart\.[^<]*without their name\./);
  assert.match(pages.es, /Cambios temporales de la tabla:<\/strong>[^<]*el motivo que escribe el supervisor[^<]*Solo ese supervisor y el dueño/);
  assert.match(pages.es, /Cambios temporales de la tabla: se guardan como historial de la tabla\.[^<]*sin su nombre\./);
});

test('the pages say what email notices keep, who delivers them and how to stop', () => {
  const rule = read('backend/auth/notice_emails.py');
  assert.match(rule, /^KEEP = timedelta\(days=30\)$/m);
  assert.match(pages.en, /Your email address, only if you ask for email notices:<\/strong>[^<]*Resend[^<]*delivers/);
  assert.match(pages.en, /Email address: until you turn the emails off or delete your account\. An address you do not confirm is removed within 24 hours\.[^<]*for 30 days\. Resend[^<]*30 days\./);
  assert.match(pages.en, /Change or stop email notices any time in Profile → Settings → Email notices/);
  assert.match(pages.es, /Tu dirección de email, solo si pides los avisos por email:<\/strong>[^<]*Resend[^<]*entrega/);
  assert.match(pages.es, /Dirección de email: hasta que desactives los emails o elimines tu cuenta\. Una dirección que no confirmas se borra en 24 horas\.[^<]*30 días\. Resend[^<]*30 días\./);
  assert.match(pages.es, /Cambia o detén los avisos por email cuando quieras en Perfil → Ajustes → Avisos por email/);
  assert.match(pages.en, /If you tick Duel challenges, that email says the username of the player who challenged you and the time\./);
  assert.match(pages.es, /Si marcas Desafíos de duelo, ese email dice el nombre de usuario de quien te desafió y la hora\./);
  for (const html of Object.values(pages)) assert.doesNotMatch(html, /No email address|Sin correo electrónico/);
});
