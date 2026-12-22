import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const source = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
function loadFunction(name, args) {
  const start = source.indexOf(`function ${name}(`);
  assert.ok(start >= 0, `${name} must exist in index.html`);
  const end = source.indexOf('\n}', start) + 2;
  assert.ok(end > 1, `${name} must have a closing brace`);
  const sandbox = {};
  vm.runInNewContext(`${source.slice(start, end)}\nthis.fn = ${name};`, sandbox);
  return sandbox.fn;
}
const dedupe = loadFunction('dedupeImportedPhotoGrades');
const matchesHash = loadFunction('photoGradeMatchesHash');
const alreadySelected = loadFunction('gradePhotoAlreadySelected');
const plain = (value) => JSON.parse(JSON.stringify(value));

test('keeps equal grades from two different photos on the same known date', () => {
  const rows = [
    { id: 'a', subject: 'Математика', value: 5, date: '2026-12-10', photoHash: 'photo-a' },
    { id: 'b', subject: 'Математика', value: 5, date: '2026-12-10', photoHash: 'photo-b' },
  ];
  assert.deepEqual(plain(dedupe(rows)), rows);
});

test('keeps equal grades from different photos when dates are unknown', () => {
  const rows = [
    { id: 'a', subject: 'История', value: 4, date: '2026-12-21', photoDateUnknown: true, photoHash: 'photo-a' },
    { id: 'b', subject: 'История', value: 4, date: '2026-12-21', photoDateUnknown: true, photoHash: 'photo-b' },
  ];
  assert.deepEqual(plain(dedupe(rows)), rows);
});

test('keeps multiple identical-looking grade rows from one photo', () => {
  const rows = [
    { id: 'a', subject: 'Физика', value: 5, date: '2026-12-10', photoHash: 'photo-a' },
    { id: 'b', subject: 'Физика', value: 5, date: '2026-12-10', photoHash: 'photo-a' },
  ];
  assert.deepEqual(plain(dedupe(rows)), rows);
});

test('preserves manual grades and legacy records without photoHash', () => {
  const rows = [
    { id: 'manual', subject: 'Химия', value: 3, date: '2026-12-01' },
    { id: 'legacy', subject: 'Биология', value: 4, date: '2026-12-02', photoHash: '' },
    { id: 'photo', subject: 'Алгебра', value: 5, date: '2026-12-03', photoHash: 'photo-a' },
  ];
  assert.deepEqual(plain(dedupe(rows)), rows);
});

test('does not mutate the source array and returns a separate array', () => {
  const rows = [{ id: 'a', subject: 'География', value: 5, photoHash: 'photo-a' }];
  const result = dedupe(rows);
  assert.notEqual(result, rows);
  assert.deepEqual(plain(rows), [{ id: 'a', subject: 'География', value: 5, photoHash: 'photo-a' }]);
});

test('matches only hashes belonging to the selected photo', () => {
  const row = { _photoHash: 'sha', _photoHashes: ['sha', 'fallback'] };
  assert.equal(matchesHash(row, 'sha'), true);
  assert.equal(matchesHash(row, 'fallback'), true);
  assert.equal(matchesHash(row, 'other'), false);
});

test('blocks a duplicate file selected twice in one import batch', () => {
  const seen = new Set(['same-file-hash']);
  assert.equal(alreadySelected(['same-file-hash'], seen), true);
  assert.equal(alreadySelected(['different-file-hash'], seen), false);
});

test('photo import requires explicit high confidence', () => {
  assert.ok(source.includes("String(x.confidence||'').toLowerCase()==='high'"));
});

test('invalid input still returns an empty list', () => {
  assert.deepEqual(plain(dedupe(null)), []);
  assert.deepEqual(plain(dedupe({})), []);
});
