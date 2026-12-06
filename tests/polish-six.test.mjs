// Five small things a finger or an eye notices (2026-12-06), found by
// reading the stylesheet against the interface-polish checklist. A sixth,
// thinning the verdict marks to the list icons' stroke, was dropped: 2.4
// was chosen on screen (#440) and that test still holds it.

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const html = readFileSync(join(dirname(fileURLToPath(import.meta.url)), '..', 'index.html'), 'utf8');
const LATE = ['.play-switch button', '.lab-theme-btn', '.lab-language button', '.cp-card', '.pf-pick', '.cv-mode', '.avatar-pick'];

test('the controls that arrived late give way under a press like the rest', () => {
  const press = html.match(/\n  \.play-switch button:active,[^{]*\{ transform: scale\(\.96\); \}/);
  assert.ok(press, 'no press rule for the late controls');
  for (const selector of LATE) assert.ok(press[0].includes(`${selector}:active`), `${selector} does not respond to a press`);
});

test('their press is a named 120ms transition, never "all"', () => {
  const rule = html.match(/\n  \.play-switch button, \.lab-theme-btn, \.lab-language button, \.cp-card,\s*\.pf-pick, \.cv-mode, \.avatar-pick \{([^}]*)\}/);
  assert.ok(rule, 'no transition rule for the late controls');
  assert.match(rule[1], /transition-property:\s*transform, background-color, color, box-shadow/);
  assert.match(rule[1], /transition-duration:\s*\.12s/);
  assert.doesNotMatch(rule[1], /transition:\s*all/);
});

test('with reduced motion they stay still, and the panel does not travel', () => {
  const reduced = html.slice(html.indexOf('/* No control travels under a press or a cursor.'));
  const block = reduced.slice(0, reduced.indexOf('.lab-choice:hover { transform: none; }'));
  for (const selector of LATE) assert.ok(block.includes(`${selector}:active`), `${selector} still moves`);
  assert.match(block, /\.lab-quick \{ transition: none; \}/);
});

test('the notice\'s X is drawn at 32px and takes a touch at 44px', () => {
  assert.match(html, /\n  \.season-bubble-close \{ flex: none; width: 32px; height: 32px;/);
  assert.match(html, /\n  \.season-bubble-close \{ position: relative; \}/);
  // 32 + 6 + 6
  assert.match(html, /\n  \.season-bubble-close::after \{ content: ""; position: absolute; inset: -6px; \}/);
});

test('the profile-icon button is a full 44px', () => {
  assert.match(html, /\n  \.pf-pick \{ margin-top: 8px; min-height: 44px;/);
});

test('figures that change keep one width per digit', () => {
  const rule = html.match(/\n  \.rq-ring, \.quiz-timer, \.home-standing b\.home-hero-num, \.rq-score-line b, \.score-line \.big \{([^}]*)\}/);
  assert.ok(rule, 'no tabular rule');
  assert.match(rule[1], /font-variant-numeric: tabular-nums/);
});

test('a hover colour never sticks after a tap', () => {
  for (const selector of ['.lab-back:hover', '.auth-howto:hover', '.auth-footer-link:hover']) {
    const at = html.indexOf(selector);
    assert.notEqual(at, -1, `${selector} is gone`);
    assert.equal(html.slice(html.lastIndexOf('\n', at) + 1, at).trim(), '@media (hover: hover) {', `${selector} is not behind (hover: hover)`);
  }
});

test('the panel arrives by opacity and a 4px step, from @starting-style', () => {
  const open = html.match(/\n  \.lab-quick \{ transition: ([^}]*)\}/);
  assert.ok(open, 'no transition on the panel');
  assert.match(open[1], /opacity \.15s ease-out, transform \.15s ease-out/);
  // A closed panel is display: none, so the entrance needs a starting style.
  assert.match(html, /@starting-style \{ \.lab-quick \{ opacity: 0; transform: translateY\(-4px\); \} \}/);
  assert.match(html, /\n  \.lab-quick\[hidden\] \{ display: none; \}/);
});
