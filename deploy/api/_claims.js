const CLAIM_CONTEXTS = Object.freeze([
  'working_hours',
  'workshop_materials',
  'own_materials',
]);

const DEFAULT_COMMISSION_SETTINGS = Object.freeze({
  working_hours: 25,
  workshop_materials: 45,
  own_materials: 75,
});

function normalizeClaimContext(value) {
  if (!CLAIM_CONTEXTS.includes(value)) {
    throw new Error('Choose one claim option.');
  }
  return value;
}

function percentage(value) {
  if (value === '' || value === null || value === undefined) {
    throw new Error('Commission percentages must be between 0 and 100.');
  }
  const number = Number(value);
  if (!Number.isFinite(number) || number < 0 || number > 100) {
    throw new Error('Commission percentages must be between 0 and 100.');
  }
  return number;
}

function validateCommissionSettings(input) {
  const settings = input && typeof input === 'object' ? input : {};
  return {
    working_hours: percentage(settings.working_hours),
    workshop_materials: percentage(settings.workshop_materials),
    own_materials: percentage(settings.own_materials),
  };
}

function commissionFor(total, percent) {
  return Math.round(Number(total) * Number(percent) + Number.EPSILON) / 100;
}

module.exports = {
  CLAIM_CONTEXTS,
  DEFAULT_COMMISSION_SETTINGS,
  commissionFor,
  normalizeClaimContext,
  validateCommissionSettings,
};
