const test = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');

const staff = readFileSync(join(__dirname, '..', 'index.html'), 'utf8');
const admin = readFileSync(join(__dirname, '..', 'admin.html'), 'utf8');

test('staff UI calls the logged record area Sales everywhere visible', () => {
  assert.match(staff, /<span>Sales<\/span>/);
  assert.match(staff, /topBar\('Sales'\)/);
  assert.match(staff, /<h1>Sale<\/h1>/);
  assert.match(staff, /Edit sale<\/button>/);
  assert.match(staff, /Save sale/);
  assert.doesNotMatch(staff, /Purchase|Purchases/);
});

test('staff claim dialog requires exactly one supported context', () => {
  assert.match(staff, /Claim this sale/);
  assert.match(staff, /role='dialog'/);
  assert.match(staff, /type='radio' name='claimContext'/);
  assert.match(staff, /Made during working hours/);
  assert.match(staff, /Made outside working hours, using workshop materials/);
  assert.match(staff, /Made outside working hours, using own materials/);
  assert.match(staff, /purchases\/'\+S\.detailId\+'\/claim-request/);
  assert.match(staff, /!S\.claimContext/);
});

test('admin UI exposes Sales and separate claim/delete request areas', () => {
  assert.match(admin, /\['purchases','Sales'\]/);
  assert.match(admin, /\['claimRequests','Claim requests'\]/);
  assert.match(admin, /\['requests','Delete requests'\]/);
  assert.match(admin, /claimRequests:S\.claimRequests\.length/);
  assert.doesNotMatch(admin, /Purchase|Purchases/);
});

test('admin claim review shows context and commission and wires both decisions', () => {
  assert.match(admin, /Requested by/);
  assert.match(admin, /Context/);
  assert.match(admin, /Commission/);
  assert.match(admin, /admin\/claim-requests\/'\+id\+'\/approve/);
  assert.match(admin, /admin\/claim-requests\/'\+id/);
  assert.match(admin, /method:'DELETE'/);
});

test('admin settings persist all commission rates and place Made by after Sales Categories', () => {
  assert.match(admin, /Commission settings/);
  assert.match(admin, /working_hours/);
  assert.match(admin, /workshop_materials/);
  assert.match(admin, /own_materials/);
  assert.match(admin, /admin\/claim-settings/);
  assert.doesNotMatch(admin, /\['makers','Made by'\]/);

  const settingsStart = admin.indexOf('function settings()');
  const settingsSource = admin.slice(settingsStart, admin.indexOf('function empModal()', settingsStart));
  const salesCategories = settingsSource.indexOf('<h2>Sales categories</h2>');
  const madeBy = settingsSource.indexOf('<h2>Made by</h2>');
  assert.ok(salesCategories >= 0, 'Sales Categories card is rendered in Settings');
  assert.ok(madeBy > salesCategories, 'Made by is directly below Sales Categories');
});
