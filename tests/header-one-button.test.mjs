// The header, with one button (owner pick, 2026-12-05). EN, ES, sound and
// theme were four 44px buttons across the top of every screen. They are set
// once and left alone, so they sit behind one button now.

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const app = readFileSync(join(root, 'src/app.js'), 'utf8');
const i18n = readFileSync(join(root, 'src/i18n.js'), 'utf8');
const html = readFileSync(join(root, 'index.html'), 'utf8');

const page = app.slice(app.indexOf('function labPage('), app.indexOf('\nfunction ', app.indexOf('function labPage(') + 10));
const wire = app.slice(app.indexOf('function wireQuickPanel('), app.indexOf('function languageButtons('));

test('the header row holds the brand and one button', () => {
  const actions = page.slice(page.indexOf('<div class="lab-top-actions">'), page.indexOf('<div class="lab-quick"'));
  assert.equal((actions.match(/<button/g) ?? []).length, 1);
  assert.match(actions, /id="top-quick" aria-label="\$\{esc\(t\('Language, sound and theme'\)\)\}" aria-expanded="false" aria-controls="top-quick-panel"/);
});

test('the three controls are the same ones, inside the panel', () => {
  const panel = page.slice(page.indexOf('<div class="lab-quick"'), page.indexOf('${active === \'profile\''));
  assert.match(panel, /id="top-quick-panel" hidden/);
  for (const control of ['languageButtons()', 'soundButton()', 'themeButton()']) {
    assert.ok(panel.includes(`\${${control}}`), `${control} is not in the panel`);
  }
  // Still wired by the functions that always wired them.
  assert.match(page, /wireLanguageButtons\(view, rerender\);\s*wireThemeButton\(view\);\s*wireSoundButton\(view\);\s*wireQuickPanel\(view\);/);
});

test('the button says whether the panel is open, and Escape gives focus back', () => {
  assert.match(wire, /button\.setAttribute\('aria-expanded', String\(open\)\);/);
  assert.match(wire, /event\.key !== 'Escape' \|\| panel\.hidden/);
  assert.match(wire, /set\(false\);\s*button\.focus\(\);/);
});

test('a tap anywhere else closes it', () => {
  assert.match(wire, /panel\.contains\(event\.target\) \|\| button\.contains\(event\.target\)\) return;\s*set\(false\);/);
});

test('the panel hangs over the page and moves nothing under it', () => {
  const rule = html.match(/\n  \.lab-quick \{([^}]*)\}/);
  assert.ok(rule, 'no rule for the panel');
  assert.match(rule[1], /position: absolute/);
  // Opaque: the glass surface would let the page show through.
  assert.match(rule[1], /background: var\(--panel\)/);
  assert.match(html, /\n  \.lab-quick\[hidden\] \{ display: none; \}/);
});

test('the quiz screens keep their own language pair', () => {
  // The Practice quiz has no app header; its EN/ES stays on its own top line.
  const quizTop = app.slice(app.indexOf('function quizHeader('), app.indexOf('function quizHeader(') + 600);
  assert.match(quizTop, /languageButtons\(\)/);
});

test('the new words have their Spanish', () => {
  for (const key of ['Language, sound and theme', 'Language', 'Day or night']) {
    assert.ok(i18n.includes(`'${key}': '`), `no Spanish for: ${key}`);
  }
});
