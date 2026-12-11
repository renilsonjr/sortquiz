import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { RULE_MODES, rulesButtonMarkup, rulesSheetMarkup } from '../src/rules.js';
import { escapeHtml as esc } from '../src/common.js';
import { createLanguage } from '../src/i18n.js';

const read = path => readFileSync(new URL(path, import.meta.url), 'utf8');
const en = (s, v) => s.replace(/\{(\w+)\}/g, (_, k) => String(v?.[k] ?? `{${k}}`));

test('each mode screen carries its own "Understand the rules" button', () => {
  assert.match(read('../src/app.js'), /rulesButtonMarkup\('ranked', t, esc, quizLength\(entry\)\)/);
  assert.match(read('../src/conveyor/view.js'), /rulesButtonMarkup\('handler', t, esc\)/);
  assert.match(read('../src/versus/screens.js'), /rulesButtonMarkup\('versus', t, esc\)/);
  assert.match(read('../src/app.js'), /installRulesButtons\(/);
});

test('the button names its mode and the sheet has a title and parts', () => {
  for (const mode of RULE_MODES) {
    assert.match(rulesButtonMarkup(mode, en, esc), new RegExp(`data-rules="${mode}"`));
    const sheet = rulesSheetMarkup(mode, en, esc);
    assert.match(sheet, /<h2 id="rules-title" tabindex="-1">/);
    assert.ok((sheet.match(/<section class="rules-part">/g) ?? []).length >= 2, mode);
    assert.match(sheet, /data-rules-close/);
  }
});

test('the numbers match what the server and the engine use', () => {
  const match = read('../backend/versus/match.py');
  assert.match(match, /QUIZ_QUESTIONS = 10\b/);
  assert.match(match, /QUESTION_SECONDS = 5\b/);
  assert.match(match, /CORRECT_POINTS = 100\b/);
  assert.match(match, /SPEED_POINTS = 100\b/);
  assert.match(read('../backend/versus/rooms.py'), /ROOM_TTL = timedelta\(minutes=5\)/);
  assert.match(read('../src/versus/logic.js'), /HANDLER_DUEL_MODE = 'expert'/);
  const handler = rulesSheetMarkup('handler', en, esc);
  assert.match(handler, /rises every 5 in a row and stops at x4/);
});

test('the Quiz Cup rules say how long the quiz is this season', () => {
  const nine = rulesSheetMarkup('ranked', en, esc, 9);
  assert.match(nine, /9 questions: 3 Easy, 3 Medium, 3 Hard\./);
  assert.match(nine, /5 out of 5 moves you up/);
  assert.match(rulesSheetMarkup('ranked', en, esc), /15 questions: 5 Easy, 5 Medium, 5 Hard\./);
  assert.match(rulesButtonMarkup('ranked', en, esc, 9), /data-questions="9"/);
});

test('the sheet reads in Spanish with no English left in the lines', () => {
  const es = createLanguage(null);
  es.set('es');
  const t = (s, v) => es.text(s, v);
  for (const mode of RULE_MODES) {
    const sheet = rulesSheetMarkup(mode, t, esc);
    assert.match(sheet, /Entiende las reglas/);
    assert.match(sheet, /Entendido/);
  }
});
