const test = require('node:test');
const assert = require('node:assert/strict');

process.env.SUPABASE_URL = 'https://supabase.test';
process.env.SUPABASE_ANON_KEY = 'anon-test-key';
process.env.APP_RPC_SECRET = 'rpc-test-secret';

const { setSession } = require('../api/_lib.js');
const handler = require('../api/index.js');

let requests;
let rpcResults;
let rpcFailures;

function jsonResponse(value, status = 200) {
  return new Response(JSON.stringify(value), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

function installFetch() {
  global.fetch = async (url, options = {}) => {
    const payload = JSON.parse(options.body || '{}');
    requests.push({ url: String(url), payload });
    const failure = rpcFailures[payload.p_action];
    if (failure) return jsonResponse(failure.body, failure.status);
    return jsonResponse(rpcResults[payload.p_action] ?? null);
  };
}

function sessionCookie(session) {
  let value = '';
  setSession({ setHeader(name, headerValue) { if (name === 'Set-Cookie') value = headerValue; } }, session);
  return value.split(';')[0];
}

async function callApi(cookie, method, path, requestBody) {
  const req = {
    method,
    query: { path },
    headers: cookie ? { cookie } : {},
    body: requestBody,
  };
  const res = {
    statusCode: 200,
    payload: undefined,
    status(code) { this.statusCode = code; return this; },
    json(value) { this.payload = value; return this; },
    headers: {},
    setHeader(name, value) { this.headers[name] = value; },
    end() { return this; },
  };
  await handler(req, res);
  return res;
}

function lastRpc(action) {
  return requests.filter((request) => request.payload.p_action === action).at(-1);
}

const staffCookie = sessionCookie({ t: 'staff', id: '11111111-1111-4111-8111-111111111111', name: 'Alex Staff', role: 'Employee' });
const adminCookie = sessionCookie({ t: 'admin', id: '22222222-2222-4222-8222-222222222222', email: 'admin@example.com' });

test.beforeEach(() => {
  requests = [];
  rpcFailures = {};
  rpcResults = {
    create_claim_request: { id: 'claim-1', purchase_id: 'sale-1', status: 'pending' },
    approve_claim_request: { id: 'claim-1', status: 'approved' },
    reject_claim_request: { id: 'claim-1', status: 'rejected' },
    set_claim_settings: { working_hours: 25, workshop_materials: 45, own_materials: 75 },
    get_claim_settings: { working_hours: 25, workshop_materials: 45, own_materials: 75 },
    list_employee_claim_requests: [{ id: 'claim-1', purchase_id: 'sale-1', status: 'pending' }],
    list_pending_claim_requests: [{ id: 'claim-1', purchase_id: 'sale-1', status: 'pending' }],
    list_approved_claim_allocations: [{
      id: 'claim-approved', purchase_id: 'sale-2', requested_by_id: 'staff-2',
      requested_by: 'Jamie Claimant', status: 'approved', commission_amount: 18.75,
    }],
    create_purchase: { id: 'sale-new', payment: 'POS' },
    update_purchase: { id: 'sale-1', payment: 'POS' },
    list_categories: [],
    get_branding: { shop_name: 'Song Art & Craft', logo_url: '' },
    list_product_categories: [],
    list_roles: [],
    list_makers: [],
    list_purchases: [],
    list_products: [],
    list_delete_requests: [],
    list_employees: [],
    list_admins: [],
  };
  installFetch();
});

test('database ping performs one small read and returns an uncached empty response', async () => {
  const response = await callApi('', 'GET', 'db-ping');

  assert.equal(response.statusCode, 204);
  assert.equal(response.headers['Cache-Control'], 'no-store');
  assert.equal(response.payload, undefined);
  assert.deepEqual(requests.map(({ payload }) => payload.p_action), ['get_claim_settings']);
});

test('database ping fails without retrying or returning upstream errors', async () => {
  rpcFailures.get_claim_settings = { status: 503, body: { message: 'Database unavailable' } };
  const response = await callApi('', 'GET', 'db-ping');

  assert.equal(response.statusCode, 503);
  assert.equal(response.headers['Cache-Control'], 'no-store');
  assert.equal(response.payload, undefined);
  assert.equal(requests.length, 1);
});

test('claim creation requires a signed-in staff member', async () => {
  const unsigned = await callApi('', 'POST', 'purchases/sale-1/claim-request', { context: 'working_hours' });
  assert.equal(unsigned.statusCode, 401);
  assert.deepEqual(unsigned.payload, { error: 'Not signed in' });

  const admin = await callApi(adminCookie, 'POST', 'purchases/sale-1/claim-request', { context: 'working_hours' });
  assert.equal(admin.statusCode, 403);
  assert.deepEqual(admin.payload, { error: 'Only staff can claim sales.' });
  assert.equal(lastRpc('create_claim_request'), undefined);
});

test('legacy purchase routes use Sales wording in user-facing errors', async () => {
  const create = await callApi(adminCookie, 'POST', 'purchases', { category: 'Glass', price: 10 });
  assert.equal(create.statusCode, 403);
  assert.deepEqual(create.payload, { error: 'Only staff can log sales' });

  rpcFailures.delete_employee = {
    status: 400,
    body: { code: '23503', message: 'foreign key violation' },
  };
  const remove = await callApi(adminCookie, 'DELETE', 'admin/employees/staff-1', undefined);
  assert.equal(remove.statusCode, 409);
  assert.deepEqual(remove.payload, { error: 'They have logged sales, so they were kept. Set them Inactive instead.' });
});

test('new sales default to POS and accept each supported payment method', async () => {
  const omitted = await callApi(staffCookie, 'POST', 'purchases', {
    category: 'Glass', price: 10, quantity: 2, maker_id: 'maker-1',
  });
  assert.equal(omitted.statusCode, 200);
  assert.equal(lastRpc('create_purchase').payload.p_payload.payment, 'POS');

  requests = [];
  const empty = await callApi(staffCookie, 'POST', 'purchases', {
    category: 'Glass', price: 10, quantity: 1, maker_id: 'maker-1', payment: '',
  });
  assert.equal(empty.statusCode, 200);
  assert.equal(lastRpc('create_purchase').payload.p_payload.payment, 'POS');

  for (const payment of ['POS', 'Cash', 'Online']) {
    requests = [];
    const response = await callApi(staffCookie, 'POST', 'purchases', {
      category: 'Glass', price: 10, quantity: 1, maker_id: 'maker-1', payment,
    });
    assert.equal(response.statusCode, 200);
    assert.equal(lastRpc('create_purchase').payload.p_payload.payment, payment);
  }
});

test('sale payment validation rejects unsupported values before the database', async () => {
  const response = await callApi(staffCookie, 'POST', 'purchases', {
    category: 'Glass', price: 10, maker_id: 'maker-1', payment: 'Card',
  });
  assert.equal(response.statusCode, 400);
  assert.deepEqual(response.payload, { error: 'Choose POS, Cash or Online.' });
  assert.equal(lastRpc('create_purchase'), undefined);
});

test('sale updates preserve omitted payment and validate explicit payment values', async () => {
  const omitted = await callApi(staffCookie, 'PATCH', 'purchases/sale-1', { note: 'unchanged payment' });
  assert.equal(omitted.statusCode, 200);
  assert.equal(Object.hasOwn(lastRpc('update_purchase').payload.p_payload, 'payment'), false);

  requests = [];
  const pos = await callApi(staffCookie, 'PATCH', 'purchases/sale-1', { payment: 'POS' });
  assert.equal(pos.statusCode, 200);
  assert.equal(lastRpc('update_purchase').payload.p_payload.payment, 'POS');

  requests = [];
  const invalid = await callApi(staffCookie, 'PATCH', 'purchases/sale-1', { payment: 'Card' });
  assert.equal(invalid.statusCode, 400);
  assert.deepEqual(invalid.payload, { error: 'Choose POS, Cash or Online.' });
  assert.equal(lastRpc('update_purchase'), undefined);

  requests = [];
  const empty = await callApi(staffCookie, 'PATCH', 'purchases/sale-1', { payment: '' });
  assert.equal(empty.statusCode, 400);
  assert.deepEqual(empty.payload, { error: 'Choose POS, Cash or Online.' });
  assert.equal(lastRpc('update_purchase'), undefined);
});

test('claim creation requires one supported context', async () => {
  const response = await callApi(staffCookie, 'POST', 'purchases/sale-1/claim-request', { context: 'weekend' });
  assert.equal(response.statusCode, 400);
  assert.deepEqual(response.payload, { error: 'Choose one claim option.' });
  assert.equal(lastRpc('create_claim_request'), undefined);
});

test('claim creation takes the requester from the signed session', async () => {
  const response = await callApi(staffCookie, 'POST', 'purchases/sale-1/claim-request', {
    context: 'working_hours',
    requested_by: 'attacker-controlled-id',
  });
  assert.equal(response.statusCode, 200);
  assert.deepEqual(response.payload, { claim_request: rpcResults.create_claim_request });
  assert.deepEqual(lastRpc('create_claim_request').payload.p_payload, {
    purchase_id: 'sale-1',
    requested_by: '11111111-1111-4111-8111-111111111111',
    context: 'working_hours',
  });
});

test('duplicate active claims return conflict instead of a server error', async () => {
  rpcFailures.create_claim_request = {
    status: 400,
    body: { code: '23505', message: 'duplicate key value violates unique constraint' },
  };
  const response = await callApi(staffCookie, 'POST', 'purchases/sale-1/claim-request', { context: 'own_materials' });
  assert.equal(response.statusCode, 409);
  assert.deepEqual(response.payload, { error: 'An active claim request already exists for this sale.' });
});

test('claiming a missing sale returns not found', async () => {
  rpcFailures.create_claim_request = {
    status: 400,
    body: { code: 'P0002', message: 'Sale not found.' },
  };
  const response = await callApi(staffCookie, 'POST', 'purchases/missing/claim-request', { context: 'working_hours' });
  assert.equal(response.statusCode, 404);
  assert.deepEqual(response.payload, { error: 'Sale not found.' });
});

test('only admins can approve and reject claim requests', async () => {
  const denied = await callApi(staffCookie, 'POST', 'admin/claim-requests/claim-1/approve', {});
  assert.equal(denied.statusCode, 401);
  assert.equal(lastRpc('approve_claim_request'), undefined);

  const approved = await callApi(adminCookie, 'POST', 'admin/claim-requests/claim-1/approve', {});
  assert.equal(approved.statusCode, 200);
  assert.deepEqual(lastRpc('approve_claim_request').payload.p_payload, {
    id: 'claim-1',
    reviewed_by: '22222222-2222-4222-8222-222222222222',
  });

  const rejected = await callApi(adminCookie, 'DELETE', 'admin/claim-requests/claim-1', undefined);
  assert.equal(rejected.statusCode, 200);
  assert.deepEqual(lastRpc('reject_claim_request').payload.p_payload, {
    id: 'claim-1',
    reviewed_by: '22222222-2222-4222-8222-222222222222',
  });
});

test('a claim request cannot be approved or rejected twice', async () => {
  rpcFailures.approve_claim_request = {
    status: 400,
    body: { code: '22023', message: 'Claim request is no longer pending.' },
  };
  const approved = await callApi(adminCookie, 'POST', 'admin/claim-requests/claim-1/approve', {});
  assert.equal(approved.statusCode, 409);
  assert.deepEqual(approved.payload, { error: 'Claim request is no longer pending.' });

  rpcFailures.reject_claim_request = rpcFailures.approve_claim_request;
  const rejected = await callApi(adminCookie, 'DELETE', 'admin/claim-requests/claim-1', undefined);
  assert.equal(rejected.statusCode, 409);
  assert.deepEqual(rejected.payload, { error: 'Claim request is no longer pending.' });
});

test('commission settings are admin-only and validate the full range', async () => {
  const denied = await callApi(staffCookie, 'PATCH', 'admin/claim-settings', {
    working_hours: 25, workshop_materials: 45, own_materials: 75,
  });
  assert.equal(denied.statusCode, 401);

  const invalid = await callApi(adminCookie, 'PATCH', 'admin/claim-settings', {
    working_hours: -1, workshop_materials: 45, own_materials: 75,
  });
  assert.equal(invalid.statusCode, 400);
  assert.match(invalid.payload.error, /between 0 and 100/);
  assert.equal(lastRpc('set_claim_settings'), undefined);

  const saved = await callApi(adminCookie, 'PATCH', 'admin/claim-settings', {
    working_hours: '25', workshop_materials: 45, own_materials: 75,
  });
  assert.equal(saved.statusCode, 200);
  assert.deepEqual(saved.payload, { claim_settings: rpcResults.set_claim_settings });
  assert.deepEqual(lastRpc('set_claim_settings').payload.p_payload, {
    working_hours: 25, workshop_materials: 45, own_materials: 75,
  });
});

test('bootstrap scopes claims to staff and returns pending claims to admins', async () => {
  const staff = await callApi(staffCookie, 'GET', 'bootstrap', undefined);
  assert.equal(staff.statusCode, 200);
  assert.deepEqual(staff.payload.claim_requests, rpcResults.list_employee_claim_requests);
  assert.deepEqual(staff.payload.claim_settings, rpcResults.get_claim_settings);
  assert.deepEqual(lastRpc('list_employee_claim_requests').payload.p_payload, {
    requested_by: '11111111-1111-4111-8111-111111111111',
  });
  assert.equal(staff.payload.claim_allocations, undefined);
  assert.equal(lastRpc('list_approved_claim_allocations'), undefined);

  requests = [];
  const admin = await callApi(adminCookie, 'GET', 'bootstrap', undefined);
  assert.equal(admin.statusCode, 200);
  assert.deepEqual(admin.payload.claim_requests, rpcResults.list_pending_claim_requests);
  assert.deepEqual(admin.payload.claim_settings, rpcResults.get_claim_settings);
  assert.deepEqual(lastRpc('list_pending_claim_requests').payload.p_payload, {});
  assert.deepEqual(admin.payload.claim_allocations, rpcResults.list_approved_claim_allocations);
  assert.match(lastRpc('list_approved_claim_allocations').url, /\/rpc\/app_rpc6$/);
});
