# Sales Claims Design

## Scope

The staff and admin applications will call logged purchases “Sales” everywhere users see the concept. Existing database, RPC, and URL identifiers remain named `purchase`/`purchases` to avoid a risky data migration; they continue to represent the complete sale log.

Staff can request commission credit for any logged sale by choosing exactly one context:

- `working_hours`: Made during working hours (default 25%).
- `workshop_materials`: Made outside working hours, using workshop materials (default 45%).
- `own_materials`: Made outside working hours, using own materials (default 75%).

## Data model and invariants

`claim_commission_settings` is a singleton table holding three `numeric(5,2)` percentages constrained to 0–100. `sale_claim_requests` stores the sale, requester, context, status, snapshotted rate, snapshotted amount, timestamps, and reviewing admin. The amount is calculated in Postgres from `purchase.price * purchase.quantity * rate / 100` and rounded to two decimals.

An approval updates only the claim request. It never changes `purchases.employee_id`, so the original “Logged by” record and its history remain intact. A partial unique index on `purchase_id` for `pending` and `approved` rows permits a new request after rejection while preventing parallel or repeated active claims and double approval.

Both new tables have RLS enabled and no direct table grants. The established app uses signed custom cookies at the Vercel API and a secret-guarded PostgREST RPC, rather than Supabase Auth. A new `app_rpc5` function therefore follows that architecture: it validates `APP_RPC_SECRET`, uses a fixed empty `search_path`, schema-qualifies every object, and exposes only the bounded claim actions. Execute is revoked from `public`/`authenticated` and granted to `anon`, the role used by the trusted API server with the secret.

## Backend and authorization

The consolidated Vercel handler gains:

- `POST /api/purchases/:id/claim-request` for staff only. The requester always comes from the signed session, never the body.
- `POST /api/admin/claim-requests/:id/approve` for admins only.
- `DELETE /api/admin/claim-requests/:id` for rejection, matching delete-request rejection.
- `PATCH /api/admin/claim-settings` for admins only, with finite 0–100 validation in both API and database layers.

Bootstrap returns the current commission settings to authenticated sessions. Staff receive only their own pending/approved claims; admins receive pending requests with joined sale, requester, original logger, maker, rate, and commission amount. Database uniqueness errors are translated to HTTP 409 with a stable user-facing duplicate message.

## Staff UI

Visible “Purchase/Purchases” wording becomes “Sale/Sales” in navigation, page headings, buttons, toasts, empty states, and detail labels. Internal screen and function names can remain unchanged.

The sale detail adds “Claim this sale” beside the current edit and delete-request actions. It opens a modal with three radio-card options; submission is disabled until one is selected. Pending claims display an awaiting-admin note and approved claims display an approved commission note, preventing a duplicate submission from the UI while the database remains the source of truth.

## Admin UI

The sidebar replaces “Purchases” with “Sales” and adds a separate “Claim requests” item alongside “Delete requests.” The page lists sale, requester, original logger, context, sale amount, rate, and commission, with Approve and Reject actions.

The standalone “Made by” sidebar item is removed. Its existing add, rename, delete, default protection, and attributed counts are rendered as a Settings card immediately below Sales Categories. A Commission settings card follows it with three percentage inputs and one save action. Every percentage is required and must be finite and between 0 and 100.

## Error handling and testing

The API rejects unauthenticated, wrong-role, invalid-context, invalid-percentage, missing-sale, already-resolved, and duplicate-active requests. SQL constraints remain authoritative under concurrent requests.

Node’s built-in test runner will exercise real request routing/session validation with only the external Supabase fetch boundary stubbed. Pure claim validation and commission calculations will have table-driven tests. Verification also includes JavaScript syntax checks for both embedded apps, the full test suite, a clean diff check, and browser/static rendering of the key screens where practical without production credentials.

