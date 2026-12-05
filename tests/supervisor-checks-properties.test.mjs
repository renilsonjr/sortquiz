// Property tests for the Car check, Time cards and New hires helpers.
// supervisor-checks.test.mjs pins examples; these state the rules for every
// input and try many seeded random ones. A failure names the seed and case.
// Set SORTQUIZ_PROPERTY_RUNS to try more.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CAR_KEY, CAR_MAX_DIGITS, CAR_MAX_ROWS, CAR_NOTE_MAX, TRAINING_DAYS,
  cleanNumber, compareNumbers, sortNumbers, sortCars, readCarList, tenure, sortPeople, cleanDay, sortHires,
} from '../src/supervisorChecks.js';

const RUNS = Number(process.env.SORTQUIZ_PROPERTY_RUNS ?? 2000);
const SEED = 20261205;

// mulberry32: small, seeded, good enough to pick test inputs
function rng(seed) {
  let a = seed >>> 0;
  const next = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const int = (lo, hi) => lo + Math.floor(next() * (hi - lo + 1));
  const pick = (list) => list[int(0, list.length - 1)];
  return { next, int, pick };
}

function forAll(make, check, runs = RUNS) {
  const r = rng(SEED);
  for (let n = 0; n < runs; n += 1) {
    const input = make(r);
    try {
      check(input, n);
    } catch (error) {
      error.message = `seed=${SEED} case=${n} input=${JSON.stringify(input)}\n${error.message}`;
      throw error;
    }
  }
}

const digits = (r) => {
  const zeros = '0'.repeat(r.pick([0, 0, 0, 1, 2]));
  const len = r.int(1, CAR_MAX_DIGITS - zeros.length);
  return zeros + Array.from({ length: len }, () => r.int(0, 9)).join('');
};
const sign = (x) => (x > 0n ? 1 : x < 0n ? -1 : 0);
const isPermutation = (a, b) => a.length === b.length && JSON.stringify([...a].sort()) === JSON.stringify([...b].sort());

test('car numbers compare by value, exactly, however long', () => {
  forAll((r) => [digits(r), digits(r)], ([a, b]) => {
    assert.equal(Math.sign(compareNumbers(a, b)), sign(BigInt(a) - BigInt(b)));
  });
});

test('a sorted car sheet is the same numbers, in value order, either way', () => {
  forAll((r) => Array.from({ length: r.int(0, 20) }, () => digits(r)), (list) => {
    const up = sortNumbers(list, 'up');
    const down = sortNumbers(list, 'down');
    assert.ok(isPermutation(up, list));
    assert.ok(isPermutation(down, list));
    for (let i = 1; i < up.length; i += 1) assert.ok(BigInt(up[i - 1]) <= BigInt(up[i]));
    for (let i = 1; i < down.length; i += 1) assert.ok(BigInt(down[i - 1]) >= BigInt(down[i]));
  });
});

test('a note always travels with its car number', () => {
  forAll((r) => Array.from({ length: r.int(0, 15) }, (_, i) => ({ number: digits(r), note: `n${i}` })), (list) => {
    for (const direction of ['up', 'down']) {
      const sorted = sortCars(list, direction);
      assert.ok(isPermutation(sorted.map((c) => `${c.number}|${c.note}`), list.map((c) => `${c.number}|${c.note}`)));
    }
  });
});

const junk = (r) => r.pick([
  () => digits(r), () => r.int(-5, 10 ** 6), () => null, () => undefined, () => true, () => ['1'],
  () => ({ number: digits(r), note: 'x'.repeat(r.int(0, 300)) }), () => ({ number: r.int(0, 999) }),
  () => ({ note: 5 }), () => 'abc', () => `${digits(r)}-${digits(r)}`, () => ({}),
])();

test('reading a stored car sheet never throws and always gives clean rows', () => {
  forAll((r) => {
    const kind = r.int(0, 3);
    if (kind === 0) return 'not json {';
    if (kind === 1) return JSON.stringify(junk(r));
    return JSON.stringify(Array.from({ length: r.int(0, 260) }, () => junk(r)));
  }, (stored) => {
    const storage = { getItem: (key) => (key === CAR_KEY ? stored : null) };
    const rows = readCarList(storage);
    assert.ok(Array.isArray(rows));
    assert.ok(rows.length <= CAR_MAX_ROWS);
    for (const row of rows) {
      assert.match(row.number, /^\d+$/);
      assert.ok(row.number.length <= CAR_MAX_DIGITS);
      assert.equal(typeof row.note, 'string');
      assert.ok(row.note.length <= CAR_NOTE_MAX);
    }
    // what is read back is already clean: saving it and reading again changes nothing
    const again = readCarList({ getItem: () => JSON.stringify(rows) });
    assert.deepEqual(again, rows);
  }, RUNS / 4);
});

test('cleaning a car number is idempotent and keeps only digits', () => {
  forAll((r) => junk(r), (value) => {
    const once = cleanNumber(value);
    assert.match(once, /^\d*$/);
    assert.equal(cleanNumber(once), once);
  });
});

const isoDay = (date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
const randomDay = (r) => new Date(r.int(1990, 2030), r.int(0, 11), r.int(1, 28) + r.pick([0, 0, 0, 1, 2, 3]));

test('tenure is null only for a day still to come, and months stay 0 to 11', () => {
  forAll((r) => [isoDay(randomDay(r)), randomDay(r)], ([since, today]) => {
    const found = tenure(since, today);
    if (since > isoDay(today)) {
      assert.equal(found, null);
      return;
    }
    assert.ok(found);
    assert.ok(found.years >= 0 && Number.isInteger(found.years));
    assert.ok(found.months >= 0 && found.months <= 11 && Number.isInteger(found.months));
  });
});

test('tenure never goes down as the days go by', () => {
  forAll((r) => [isoDay(randomDay(r)), randomDay(r), r.int(1, 400)], ([since, today, days]) => {
    const later = new Date(today.getFullYear(), today.getMonth(), today.getDate() + days);
    const a = tenure(since, today);
    const b = tenure(since, later);
    const total = (t) => (t ? t.years * 12 + t.months : -1);
    assert.ok(total(b) >= total(a), `${JSON.stringify(a)} then ${JSON.stringify(b)}`);
  });
});

test('on the anniversary it is exactly whole years', () => {
  forAll((r) => [r.int(1990, 2025), r.int(0, 11), r.int(1, 28), r.int(0, 30)], ([year, month, day, years]) => {
    const since = isoDay(new Date(year, month, day));
    assert.deepEqual(tenure(since, new Date(year + years, month, day)), { years, months: 0 });
  });
});

const time = (r) => (r.next() < 0.25 ? '' : `${String(r.int(0, 23)).padStart(2, '0')}:${String(r.int(0, 59)).padStart(2, '0')}`);
const people = (r) => Array.from({ length: r.int(0, 15) }, (_, i) => ({
  id: i,
  name: r.next() < 0.1 ? '' : r.pick(['Ana', 'ana', 'Bea', 'Ángel', 'Zoe', 'carl', 'Íris', 'Bo']),
  since: r.next() < 0.25 ? '' : isoDay(randomDay(r)),
  time_in: time(r),
  day: r.next() < 0.2 ? null : r.int(0, TRAINING_DAYS),
}));

test('time cards in any order: the same people, blanks last, equal lines as added', () => {
  const keyOf = { name: 'name', seniority: 'since', time_in: 'time_in' };
  forAll(people, (list) => {
    for (const order of Object.keys(keyOf)) {
      const key = keyOf[order];
      const sorted = sortPeople(list, order);
      assert.deepEqual([...sorted.map((p) => p.id)].sort((a, b) => a - b), list.map((p) => p.id));
      const firstBlank = sorted.findIndex((p) => !p[key]);
      if (firstBlank >= 0) assert.ok(sorted.slice(firstBlank).every((p) => !p[key]), `${order}: a filled line after a blank`);
      for (let i = 1; i < sorted.length; i += 1) {
        const [a, b] = [sorted[i - 1], sorted[i]];
        if (!a[key] || !b[key]) continue;
        const by = key === 'name' ? a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }) : (a[key] < b[key] ? -1 : a[key] > b[key] ? 1 : 0);
        assert.ok(by <= 0, `${order}: ${a[key]} before ${b[key]}`);
        if (by === 0) assert.ok(a.id < b.id, `${order}: equal lines lost their added order`);
      }
      // sorting what is already sorted changes nothing
      assert.deepEqual(sortPeople(sorted, order), sorted);
    }
    assert.deepEqual(sortPeople(list, ''), list);
  });
});

test('new hires by day: fewest days first, equal lines as added', () => {
  forAll(people, (list) => {
    const sorted = sortHires(list, 'day');
    assert.equal(sorted.length, list.length);
    for (let i = 1; i < sorted.length; i += 1) {
      const [a, b] = [sorted[i - 1], sorted[i]];
      assert.ok((a.day ?? 0) <= (b.day ?? 0));
      if ((a.day ?? 0) === (b.day ?? 0)) assert.ok(a.id < b.id);
    }
  });
});

test('a training day is a whole number from 0 to the pack length, or nothing', () => {
  for (let d = 0; d <= TRAINING_DAYS; d += 1) {
    assert.equal(cleanDay(String(d)), d);
    assert.equal(cleanDay(` ${d} `), d);
    assert.equal(cleanDay(d), d);
  }
  forAll((r) => r.pick([
    () => String(r.int(-50, 999)), () => String(TRAINING_DAYS + r.int(-2, 3)), () => `${r.int(0, 30)}.5`, () => '1e1', () => '', () => null, () => 'x',
    () => r.int(0, 30) + 0.5, () => `+${r.int(0, 30)}`, () => `0x${r.int(0, 9)}`,
  ])(), (value) => {
    const day = cleanDay(value);
    if (day === null) return;
    assert.ok(Number.isInteger(day) && day >= 0 && day <= TRAINING_DAYS);
    assert.equal(Number(String(value).trim()), day, 'what was typed is the day it became');
  });
});
