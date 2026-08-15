# Sales Claims Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Rename the logged-purchase experience to Sales and add persistent, configurable, administrator-reviewed sale commission claims without changing the original logger attribution.

**Architecture:** Preserve the existing single Vercel router and Supabase RPC model. Add a focused claim domain module plus one idempotent migration/RPC, then consume the returned state in the existing staff and admin single-page applications.

**Tech Stack:** Node.js CommonJS, Vercel serverless functions, PostgREST/Supabase PostgreSQL RPC, plain HTML/CSS/JavaScript, Node built-in test runner.

## Global Constraints

- Visible user/admin copy uses “Sale/Sales”; existing `purchase` database and endpoint identifiers remain stable.
- Claim contexts and default percentages are exactly 25%, 45%, and 75% in the order specified by the product requirements.
- Approval never mutates `purchases.employee_id` or existing sale history.
- Percentages must be finite values in the inclusive range 0–100.
- One pending or approved claim may exist per sale; rejection allows a later request.
- Preserve unrelated files and the repository’s consolidated Hobby-plan API architecture.

---

### Task 1: Claim domain contract and API routes

**Files:**
- Create: `deploy/api/_claims.js`
- Create: `deploy/test/claims.test.js`
- Create: `deploy/test/api-claims.test.js`
- Modify: `deploy/api/_lib.js`
- Modify: `deploy/api/index.js`
- Modify: `deploy/package.json`

**Interfaces:**
- Produces: `CLAIM_CONTEXTS`, `normalizeClaimContext(value)`, `validateCommissionSettings(input)`, `commissionFor(total, percent)` from `_claims.js`.
- Produces: `rpc5(action, payload)` for calls to `app_rpc5`.
- Produces: staff create, admin approve/reject, and admin settings HTTP routes plus bootstrap fields `claim_requests` and `claim_settings`.

- [ ] **Step 1: Write the failing domain tests**

```js
test('accepts only the three claim contexts', () => {
  assert.equal(normalizeClaimContext('working_hours'), 'working_hours');
  assert.throws(() => normalizeClaimContext('weekend'), /Choose one claim option/);
});

test('commission settings require finite percentages from zero to 100', () => {
  assert.deepEqual(validateCommissionSettings({ working_hours: 25, workshop_materials: 45, own_materials: 75 }), {
    working_hours: 25, workshop_materials: 45, own_materials: 75,
  });
  assert.throws(() => validateCommissionSettings({ working_hours: -1, workshop_materials: 45, own_materials: 75 }), /between 0 and 100/);
});
```

- [ ] **Step 2: Run the domain test and verify it fails because `_claims.js` is absent**

Run: `node --test test/claims.test.js`
Expected: FAIL with `MODULE_NOT_FOUND` for `../api/_claims.js`.

- [ ] **Step 3: Implement the minimal claim helpers and rerun the domain test**

```js
const CLAIM_CONTEXTS = Object.freeze(['working_hours', 'workshop_materials', 'own_materials']);
function normalizeClaimContext(value) {
  if (!CLAIM_CONTEXTS.includes(value)) throw new Error('Choose one claim option.');
  return value;
}
```

Run: `node --test test/claims.test.js`
Expected: PASS.

- [ ] **Step 4: Write failing request tests for authorization, context validation, RPC payloads, duplicate 409, approval, rejection, and percentage validation**

```js
test('staff claim uses requester identity from the signed session', async () => {
  const response = await callApi(staffCookie, 'POST', 'purchases/sale-1/claim-request', { context: 'working_hours' });
  assert.equal(response.status, 200);
  assert.deepEqual(lastRpc().p_payload, { purchase_id: 'sale-1', requested_by: 'staff-1', context: 'working_hours' });
});
```

- [ ] **Step 5: Run request tests and verify the missing routes fail with 404**

Run: `node --test test/api-claims.test.js`
Expected: FAIL because claim endpoints are not registered.

- [ ] **Step 6: Add `rpc5`, route handling, role checks, validation, duplicate mapping, and bootstrap loading**

```js
if (b && c === 'claim-request' && m === 'POST') {
  if (s.t !== 'staff') return fail(res, 403, 'Only staff can claim sales.');
  const context = normalizeClaimContext(body(req).context);
  return res.status(200).json({ claim_request: await rpc5('create_claim_request', {
    purchase_id: b, requested_by: s.id, context,
  }) });
}
```

- [ ] **Step 7: Run all API/domain tests**

Run: `npm test`
Expected: PASS with zero failures.

### Task 2: Persistent Supabase claim state

**Files:**
- Create: `deploy/supabase/migrations/20260815210000_sales_claims.sql`
- Create: `deploy/test/migration.test.js`

**Interfaces:**
- Produces: tables `public.claim_commission_settings` and `public.sale_claim_requests`.
- Produces: `public.app_rpc5(p_secret text, p_action text, p_payload jsonb) returns jsonb` actions used by Task 1.

- [ ] **Step 1: Write a failing migration contract test**

```js
test('migration exposes every RPC action used by the API and protects active claims', () => {
  const sql = readFileSync(migration, 'utf8');
  for (const action of ['create_claim_request', 'list_employee_claim_requests', 'list_pending_claim_requests', 'get_claim_settings', 'set_claim_settings', 'approve_claim_request', 'reject_claim_request']) {
    assert.match(sql, new RegExp("p_action = '" + action + "'"));
  }
  assert.match(sql, /where status in \('pending', 'approved'\)/i);
});
```

- [ ] **Step 2: Run the migration test and verify it fails because the migration is absent**

Run: `node --test test/migration.test.js`
Expected: FAIL with `ENOENT`.

- [ ] **Step 3: Add the idempotent schema, constraints, RLS, indexes, seed settings, and secret-guarded RPC**

```sql
create unique index if not exists sale_claim_requests_one_active_per_sale_idx
  on public.sale_claim_requests (purchase_id)
  where status in ('pending', 'approved');

alter table public.sale_claim_requests enable row level security;
revoke all on public.sale_claim_requests from public, anon, authenticated;
```

- [ ] **Step 4: Ensure approval updates only the request row and returns its joined representation**

```sql
update public.sale_claim_requests
set status = 'approved', reviewed_by = (p_payload->>'reviewed_by')::uuid, reviewed_at = now()
where id = (p_payload->>'id')::uuid and status = 'pending';
```

- [ ] **Step 5: Run the full test suite**

Run: `npm test`
Expected: PASS with zero failures.

### Task 3: Staff Sales and claim experience

**Files:**
- Modify: `deploy/index.html`
- Create: `deploy/test/ui-contract.test.js`

**Interfaces:**
- Consumes: bootstrap `claim_requests`, `POST purchases/:id/claim-request`, and the three context identifiers from Tasks 1–2.
- Produces: Sales wording and an accessible required-option claim modal/status display.

- [ ] **Step 1: Add a failing rendered-contract test for Sales copy and all three claim options**

```js
test('staff UI labels the log as Sales and renders all claim contexts', () => {
  const html = readFileSync(staffHtml, 'utf8');
  assert.match(html, />Sales</);
  assert.match(html, /Made during working hours/);
  assert.match(html, /Made outside working hours, using workshop materials/);
  assert.match(html, /Made outside working hours, using own materials/);
});
```

- [ ] **Step 2: Run the UI contract test and verify the claim copy is absent**

Run: `node --test test/ui-contract.test.js`
Expected: FAIL on the first missing claim option.

- [ ] **Step 3: Rename visible Purchase/Purchases copy, add claim state/API action, and add the required radio-card modal**

```js
async function submitClaim() {
  if (!S.claimContext) return;
  await api('purchases/' + S.detailId + '/claim-request', {
    method: 'POST', body: JSON.stringify({ context: S.claimContext }),
  });
  await refresh();
}
```

- [ ] **Step 4: Run UI and full tests**

Run: `npm test`
Expected: PASS.

### Task 4: Admin claim review, commission settings, and Made by relocation

**Files:**
- Modify: `deploy/admin.html`
- Modify: `deploy/test/ui-contract.test.js`

**Interfaces:**
- Consumes: admin bootstrap claim/settings state and admin routes from Task 1.
- Produces: Claim requests nav/page; persisted approve/reject and settings actions; Made by CRUD under Settings directly after Sales Categories.

- [ ] **Step 1: Extend the failing UI test for claim review fields, settings defaults, and sidebar removal**

```js
test('admin UI includes claim review and commission settings without a Made by nav item', () => {
  assert.match(admin, /Claim requests/);
  assert.match(admin, /Commission settings/);
  assert.doesNotMatch(sidebarSource(admin), /\['makers','Made by'\]/);
});
```

- [ ] **Step 2: Run the UI test and verify it fails on missing admin claim UI**

Run: `node --test test/ui-contract.test.js`
Expected: FAIL on `Claim requests`.

- [ ] **Step 3: Add claim request state/actions/page and commission settings persistence**

```js
async function approveClaim(id) {
  await api('admin/claim-requests/' + id + '/approve', { method: 'POST' });
  await refresh();
}
```

- [ ] **Step 4: Remove Made by from sidebar routing and embed its complete CRUD card directly after Sales Categories**

The existing `addMaker`, `editMaker`, `saveMaker`, and `delMaker` functions remain the only CRUD implementation; the Settings card calls them unchanged.

- [ ] **Step 5: Run UI and full tests**

Run: `npm test`
Expected: PASS.

### Task 5: Verification and handoff

**Files:**
- Modify only files needed to fix issues discovered by verification.

**Interfaces:**
- Consumes: all prior tasks.
- Produces: verified repository state and concise source-task report.

- [ ] **Step 1: Extract both inline scripts and run Node syntax checks**

Run: `node test/check-html-syntax.js`
Expected: PASS for `index.html` and `admin.html`.

- [ ] **Step 2: Run the complete automated suite freshly**

Run: `npm test`
Expected: PASS with zero failures.

- [ ] **Step 3: Run repository checks**

Run: `git diff --check && git status --short && git diff --stat`
Expected: no whitespace errors; only scoped files are changed.

- [ ] **Step 4: Review every requirement against the diff and perform mutation checks**

Temporarily reason through wrong context, out-of-range rate, wrong role, duplicate active sale, repeated approval, and mutation of `purchases.employee_id`; each must be blocked by a test, API branch, or database constraint.

- [ ] **Step 5: Commit the implementation and report to the source task**

```bash
git add deploy docs
git commit -m "Add configurable sale claim requests"
```

Send the source task the commit, verification evidence, migration deployment note, and whether any work remains.

