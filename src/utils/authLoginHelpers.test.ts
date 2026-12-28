import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildPasswordVariants,
  buildStudentAuthEmailCandidates,
  normalizeAuthDigits,
  normalizeEgyptianPhoneDigits,
} from './authLoginHelpers';

test('normalizes Arabic-Indic and Persian digits cleanly', () => {
  assert.equal(normalizeAuthDigits(' ٠١٠١٢٣٤٥٦٧٨ '), '01012345678');
  assert.equal(normalizeEgyptianPhoneDigits('+20 ١٠ ١٢٣٤ ٥٦٧٨'), '01012345678');
  assert.equal(normalizeEgyptianPhoneDigits('1012345678'), '01012345678');
});

test('builds deduplicated email candidates prioritizing resolved profile email and local/20 phone aliases', () => {
  const cands = buildStudentAuthEmailCandidates('٠١٠١٢٣٤٥٦٧٨', ['student@gmail.com']);
  assert.deepEqual(cands, [
    'student@gmail.com',
    '01012345678@al-motafalsifa.edu',
    '201012345678@al-motafalsifa.edu',
  ]);
});

test('handles direct email identifiers and password whitespace variants', () => {
  assert.deepEqual(buildStudentAuthEmailCandidates('  Test@Example.COM '), ['test@example.com']);
  assert.deepEqual(buildPasswordVariants('  secret123  '), ['secret123', '  secret123  ']);
  assert.deepEqual(buildPasswordVariants('secret123'), ['secret123']);
});
