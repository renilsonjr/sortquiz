// Anyone may choose a password in place of a drawn Quiz Code (#612).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';

import { passwordProblem } from '../src/ownerPassword.js';

const i18n = fs.readFileSync(new URL('../src/i18n.js', import.meta.url), 'utf8');
const screens = fs.readFileSync(new URL('../src/profileScreens.js', import.meta.url), 'utf8');
const screen = screens.slice(screens.indexOf('function showChoosePassword'), screens.indexOf('function showDeleteAccount'));
const GOOD = 'Blue Kettle on the 7th shelf';

test('a good pair may be sent', () => {
  assert.equal(passwordProblem(GOOD, GOOD, 'renilson'), '');
  assert.equal(passwordProblem(`  ${GOOD} `, GOOD, 'renilson'), '');
});

test('each rule answers with its own sentence', () => {
  const cases = [
    ['short one 1', 'Use at least 12 characters.'],
    ['x'.repeat(65), 'Use at most 64 characters.'],
    ['ABCD-EFGH-JKMN-PRST', 'That has the shape of a Quiz Code. Choose something else.'],
    ['my Renilson password', 'Leave your username out of the password.'],
    ['a'.repeat(17), 'Use more different characters.'],
    ['Password2027!', 'That password is too easy to guess. Choose something else.'],
    ['qwerty-qwerty', 'That password is too easy to guess. Choose something else.'],
    ['123456789012', 'That password is too easy to guess. Choose something else.'],
  ];
  for (const [typed, said] of cases) assert.equal(passwordProblem(typed, typed, 'renilson'), said, typed);
});

test('the two fields must agree, capitals included', () => {
  assert.equal(passwordProblem(GOOD, GOOD.toLowerCase(), 'renilson'), 'The two passwords are not the same.');
});

test('every account has the row, and nobody has to use it', () => {
  assert.match(screens, /<button id="profile-choose-password" class="lab-choice" type="button">/);
  assert.match(screen, /This is optional\./);
  assert.match(screens, /<button id="profile-change-code" class="lab-choice" type="button">/);
});

test('the words everybody tries first are the same list on the server', () => {
  const words = (text) => [...text.matchAll(/["']([a-zñ]+)["']/g)].map((m) => m[1]);
  const js = fs.readFileSync(new URL('../src/ownerPassword.js', import.meta.url), 'utf8');
  const py = fs.readFileSync(new URL('../backend/auth/credentials.py', import.meta.url), 'utf8');
  const here = words(js.match(/COMMON_WORDS = \[([\s\S]*?)\];/)[1]);
  assert.ok(here.length > 10);
  assert.deepEqual(here, words(py.match(/_COMMON_WORDS = \(([\s\S]*?)\n\)/)[1]));
});

test('the password goes out once, behind the re-entry gate, and is shown nowhere', () => {
  assert.match(screen, /apiSendOwner\('POST', '\/auth\/login-id\/choose', \{ password: fresh\.value \}\)/);
  assert.match(screen, /const problem = passwordProblem\(fresh\.value, repeat\.value, account\(\)\?\.username\);\s*\n\s*if \(problem\) \{ say\(t\(problem\)\); return; \}/);
  assert.doesNotMatch(screen, /innerHTML[^;]*fresh\.value|textContent = [^;]*fresh\.value|localStorage|console\./);
  // one form with the username in it, for a password manager
  assert.match(screen, /autocomplete="username" readonly/);
  assert.match(screen, /id="choose-password-new" type="password" name="quiz-code" autocomplete="new-password"/);
});

test('every sentence of the screen has Spanish', () => {
  const said = [...screen.matchAll(/\bt\('((?:[^'\\]|\\.)+)'/g)].map((m) => m[1]);
  const rules = [
    'Use at least 12 characters.', 'Use at most 64 characters.',
    'That has the shape of a Quiz Code. Choose something else.',
    'Leave your username out of the password.', 'Use more different characters.',
    'The two passwords are not the same.',
    'That password is too easy to guess. Choose something else.',
  ];
  for (const text of [...said, ...rules]) assert.ok(i18n.includes(`'${text}': '`), `no Spanish for: ${text}`);
});
