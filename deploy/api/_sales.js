const PAYMENT_METHODS = Object.freeze(['POS', 'Cash', 'Online']);

function normalizePayment(value) {
  const payment = typeof value === 'string' ? value.trim() : '';
  if (!PAYMENT_METHODS.includes(payment)) {
    throw new Error('Choose POS, Cash or Online.');
  }
  return payment;
}

function normalizeNewSalePayment(value) {
  if (value === undefined || value === null || value === '') return 'POS';
  return normalizePayment(value);
}

module.exports = { PAYMENT_METHODS, normalizeNewSalePayment, normalizePayment };
