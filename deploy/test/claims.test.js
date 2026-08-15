const test = require('node:test');
const assert = require('node:assert/strict');

const {
  CLAIM_CONTEXTS,
  commissionFor,
  normalizeClaimContext,
  validateCommissionSettings,
} = require('../api/_claims.js');

test('accepts exactly the three supported claim contexts', () => {
  assert.deepEqual(CLAIM_CONTEXTS, [
    'working_hours',
    'workshop_materials',
    'own_materials',
  ]);
  for (const context of CLAIM_CONTEXTS) {
    assert.equal(normalizeClaimContext(context), context);
  }
  assert.throws(() => normalizeClaimContext('weekend'), /Choose one claim option/);
  assert.throws(() => normalizeClaimContext(''), /Choose one claim option/);
});

test('commission settings require all finite percentages from zero to 100', () => {
  assert.deepEqual(validateCommissionSettings({
    working_hours: '25',
    workshop_materials: 45,
    own_materials: 75,
  }), {
    working_hours: 25,
    workshop_materials: 45,
    own_materials: 75,
  });

  for (const value of [-1, 101, '', null, Infinity, 'not-a-number']) {
    assert.throws(() => validateCommissionSettings({
      working_hours: value,
      workshop_materials: 45,
      own_materials: 75,
    }), /between 0 and 100/);
  }
});

test('commission calculation rounds sale totals to two decimal places', () => {
  assert.equal(commissionFor(49.99, 25), 12.5);
  assert.equal(commissionFor(100, 45), 45);
  assert.equal(commissionFor(0.01, 75), 0.01);
});
