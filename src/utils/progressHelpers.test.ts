import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeRatioPercent,
  computeStepProgress,
  EMPTY_COURSE_STEPS_LABEL,
} from './lessonProgress';

test('computeStepProgress returns 0% and Arabic empty label when steps list is empty', () => {
  const result = computeStepProgress([]);
  assert.equal(result.total, 0);
  assert.equal(result.done, 0);
  assert.equal(result.percent, 0);
  assert.equal(result.isEmpty, true);
  assert.equal(result.label, EMPTY_COURSE_STEPS_LABEL);
});

test('computeStepProgress calculates rounded percentage accurately for non-empty steps', () => {
  const partial = computeStepProgress([
    { completed: true },
    { completed: false },
    { completed: true },
  ]);
  assert.equal(partial.total, 3);
  assert.equal(partial.done, 2);
  assert.equal(partial.percent, 67);
  assert.equal(partial.isEmpty, false);
  assert.equal(partial.label, '67%');

  const full = computeStepProgress([{ completed: true }, { completed: true }]);
  assert.equal(full.percent, 100);
  assert.equal(full.isEmpty, false);
});

test('computeRatioPercent guards against zero, negative, and NaN denominators', () => {
  assert.equal(computeRatioPercent(0, 0), 0);
  assert.equal(computeRatioPercent(5, 0), 0);
  assert.equal(computeRatioPercent(3, -1), 0);
  assert.equal(computeRatioPercent(NaN, 10), 0);
  assert.equal(computeRatioPercent(15, 10), 100);
  assert.equal(computeRatioPercent(1, 4), 25);
});
