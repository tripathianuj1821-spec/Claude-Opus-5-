import assert from 'node:assert/strict';
import test from 'node:test';
import {
  EFFORT_LEVEL_OPTIONS,
  applyEffortCreditMultiplier,
  buildEffortSystemPrompt,
  getEffortConfig,
  isValidEffortLevel,
} from './effort';

test('defines all six requested effort tiers in ascending credit multiplier order', () => {
  assert.deepEqual(
    EFFORT_LEVEL_OPTIONS.map((o) => o.label),
    ['Low', 'Medium', 'High', 'Extra High', 'Max', 'Ultra Max']
  );
  for (let i = 1; i < EFFORT_LEVEL_OPTIONS.length; i += 1) {
    assert.ok(
      EFFORT_LEVEL_OPTIONS[i].multiplier > EFFORT_LEVEL_OPTIONS[i - 1].multiplier,
      'Higher tier must charge strictly more credits'
    );
  }
});

test('applyEffortCreditMultiplier scales tokens from Low (0.5x) up to Ultra Max (8x)', () => {
  assert.equal(applyEffortCreditMultiplier(0, 'ultra-max'), 0);
  assert.equal(applyEffortCreditMultiplier(100, 'low'), 50);
  assert.equal(applyEffortCreditMultiplier(100, 'medium'), 100);
  assert.equal(applyEffortCreditMultiplier(100, 'high'), 200);
  assert.equal(applyEffortCreditMultiplier(100, 'extra-high'), 350);
  assert.equal(applyEffortCreditMultiplier(100, 'max'), 500);
  assert.equal(applyEffortCreditMultiplier(100, 'ultra-max'), 800);
});

test('validates effort levels and augments system prompt cleanly', () => {
  assert.equal(isValidEffortLevel('ultra-max'), true);
  assert.equal(isValidEffortLevel('bogus'), false);
  assert.equal(getEffortConfig('unknown').id, 'medium');

  const prompt = buildEffortSystemPrompt('Be helpful.', 'low');
  assert.ok(prompt?.includes('Be helpful.'));
  assert.ok(prompt?.includes('minimize token usage'));
  assert.equal(buildEffortSystemPrompt('Base only.', undefined), 'Base only.');
});
