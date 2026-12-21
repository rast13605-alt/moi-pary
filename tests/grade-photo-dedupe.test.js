import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const source = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const start = source.indexOf('function dedupeImportedPhotoGrades(grades)');
const end = source.indexOf('\n}', start) + 2;
assert.ok(start >= 0 && end > 1, 'dedupeImportedPhotoGrades must exist in index.html');
const functionSource = source.slice(start, end);

const sandbox = {};
vm.runInNewContext(`${functionSource}\nthis.dedupeImportedPhotoGrades = dedupeImportedPhotoGrades;`, sandbox);
const dedupe = (rows) => JSON.parse(JSON.stringify(sandbox.dedupeImportedPhotoGrades(rows)));

test('keeps equal grades from two different photos on the same known date', () => {
  const rows = [
    { id: 'a', subject: 'Математика', value: 5, date: '2026-12-10', photoHash: 'photo-a' },
    { id: 'b', subject: 'Математика', value: 5, date: '2026-12-10', photoHash: 'photo-b' },
  ];
  assert.deepEqual(dedupe(rows), rows);
});

test('keeps equal grades from different photos when dates are unknown', () => {
  const rows = [
    { id: 'a', subject: 'История', value: 4, date: '2026-12-21', photoDateUnknown: true, photoHash: 'photo-a' },
    { id: 'b', subject: 'История', value: 4, date: '2026-12-21', photoDateUnknown: true, photoHash: 'photo-b' },
  ];
  assert.deepEqual(dedupe(rows), rows);
});

test('keeps multiple identical-looking grade rows from one photo', () => {
  const rows = [
    { id: 'a', subject: 'Физика', value: 5, date: '2026-12-10', photoHash: 'photo-a' },
    { id: 'b', subject: 'Физика', value: 5, date: '2026-12-10', photoHash: 'photo-a' },
  ];
  assert.deepEqual(dedupe(rows), rows);
});

test('preserves manual grades and legacy records without photoHash', () => {
  const rows = [
    { id: 'manual', subject: 'Химия', value: 3, date: '2026-12-01' },
    { id: 'legacy', subject: 'Биология', value: 4, date: '2026-12-02', photoHash: '' },
    { id: 'photo', subject: 'Алгебра', value: 5, date: '2026-12-03', photoHash: 'photo-a' },
  ];
  assert.deepEqual(dedupe(rows), rows);
});

test('does not mutate the source array and returns a separate array', () => {
  const rows = [{ id: 'a', subject: 'География', value: 5, photoHash: 'photo-a' }];
  const result = sandbox.dedupeImportedPhotoGrades(rows);
  assert.notEqual(result, rows);
  assert.deepEqual(JSON.parse(JSON.stringify(rows)), [{ id: 'a', subject: 'География', value: 5, photoHash: 'photo-a' }]);
});

test('same-file re-import remains blocked by the existing fingerprint guards', () => {
  assert.ok(source.includes('data.grades.some(x=>x.photoHash===fingerprint)||fingerprints.includes(fingerprint)'));
  assert.ok(source.includes('additions.some(x=>data.grades.some(g=>g.photoHash===x.photoHash))'));
});

test('photo import requires explicit high confidence', () => {
  assert.ok(source.includes("String(x.confidence||'').toLowerCase()==='high'"));
});

test('invalid input still returns an empty list', () => {
  assert.deepEqual(dedupe(null), []);
  assert.deepEqual(dedupe({}), []);
});
