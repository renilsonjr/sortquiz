// #451: the login screen links to the player manual, a PDF per language.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';

const auth = readFileSync(new URL('../src/auth.js', import.meta.url), 'utf8');

test('the login screen has a How to play link that opens the manual in a new tab', () => {
  assert.match(auth, /<a id="auth-howto" class="auth-howto" href="\$\{manualHref\(\)\}" target="_blank" rel="noopener">/);
  assert.match(auth, /forgotText\('How to play'\)/);
});

test('the link follows the chosen language', () => {
  assert.match(auth, /assets\/manual\/sortquiz-manual-\$\{forgotText\('How to play'\) === 'How to play' \? 'en' : 'es'\}\.pdf\?v=\$\{MANUAL_VERSION\}/);
  assert.match(auth, /'How to play':\s*'Cómo jugar'/);
  assert.match(auth, /'Sign up, play, and how to win a prize\.':\s*'[^']+'/);
});

test('both manual PDFs exist where the link points', () => {
  for (const language of ['en', 'es']) {
    const pdf = new URL(`../assets/manual/sortquiz-manual-${language}.pdf`, import.meta.url);
    assert.ok(existsSync(pdf), `missing ${language} manual`);
    assert.equal(readFileSync(pdf).subarray(0, 5).toString(), '%PDF-');
  }
});

test('the manual keeps part 5, the ZIP chart built from the Quiz Cup bank', () => {
  // 2026-11-25: part 5 was pushed after #455 merged and never reached main.
  for (const language of ['en', 'es']) {
    const text = readFileSync(new URL(`../docs/player-manual/manual.${language}.md`, import.meta.url), 'utf8');
    assert.match(text, /^## 5\. /m, `${language} manual has no part 5`);
    assert.match(text, /^<!-- ZIP-TABLE -->$/m);
  }
  const build = readFileSync(new URL('../docs/player-manual/build_pdf.py', import.meta.url), 'utf8');
  assert.match(build, /def zip_tables\(language\)/);
  assert.match(build, /routes-v1\.json/);
});

test('the manual explains the shipping label and shows it on the question screens', () => {
  // #533: every Practice and Quiz Cup question is a label since 2026-12-02.
  const en = readFileSync(new URL('../docs/player-manual/manual.en.md', import.meta.url), 'utf8');
  const es = readFileSync(new URL('../docs/player-manual/manual.es.md', import.meta.url), 'utf8');
  assert.match(en, /^### Every question is a shipping label$/m);
  assert.match(es, /^### Cada pregunta es una etiqueta de envío$/m);
  for (const text of [en, es]) assert.match(text, /NOT A REAL LABEL/);
  // The Quit button moved beside the clock; the old name is gone.
  assert.doesNotMatch(en, /Cancel this attempt/);
  assert.doesNotMatch(es, /Cancelar este intento/);
});

test('Home\'s hat line opens the same manual as the login screen', async () => {
  const app = readFileSync(new URL('../src/app.js', import.meta.url), 'utf8');
  assert.match(auth, /export function manualHref\(\)/);
  assert.match(app, /import \{ logout, manualHref \} from '\.\/auth\.js';/);
  // #634: the line is the hero's kraft slip, drawn by season.js from these
  // words; the slip escapes the address and opens it in a new tab.
  assert.match(app, /id: 'home-hat-howto', how: true, href: manualHref\(\)/);
  const { slipMarkup } = await import('../src/season.js');
  const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
  const slip = slipMarkup(null, { t: (s) => s, esc, locale: 'en-US', number: String }, { id: 'home-hat-howto', how: true, href: 'assets/manual/a.pdf', strong: 'x', small: 'y' });
  assert.match(slip, /^<a id="home-hat-howto" [^>]*data-prize-how href="assets\/manual\/a\.pdf" target="_blank" rel="noopener">/);
});
