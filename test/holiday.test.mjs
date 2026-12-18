import test from 'node:test';
import assert from 'node:assert/strict';
import { isHolidaySeason } from '../src/holiday.mjs';

test('holiday layer runs Dec 1 through Jan 6 only', () => {
  assert.equal(isHolidaySeason(new Date(2026, 10, 30)), false);
  assert.equal(isHolidaySeason(new Date(2026, 11, 1)), true);
  assert.equal(isHolidaySeason(new Date(2026, 11, 25)), true);
  assert.equal(isHolidaySeason(new Date(2027, 0, 6)), true);
  assert.equal(isHolidaySeason(new Date(2027, 0, 7)), false);
});
