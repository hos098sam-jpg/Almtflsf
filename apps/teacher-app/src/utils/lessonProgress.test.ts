import test from 'node:test';
import assert from 'node:assert/strict';
import { computeRatioPercent, EMPTY_COURSE_STEPS_LABEL } from './lessonProgress';

test('computeRatioPercent handles empty and clamped values cleanly', () => {
  assert.equal(computeRatioPercent(0, 0), 0);
  assert.equal(computeRatioPercent(5, 10), 50);
  assert.equal(computeRatioPercent(15, 10), 100);
  assert.equal(computeRatioPercent(-2, 10), 0);
  assert.ok(EMPTY_COURSE_STEPS_LABEL.length > 0);
});
