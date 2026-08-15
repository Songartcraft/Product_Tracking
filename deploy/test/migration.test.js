const test = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync, readdirSync } = require('node:fs');
const { join } = require('node:path');

const migrationsDir = join(__dirname, '..', 'supabase', 'migrations');
const migrationName = readdirSync(migrationsDir).find((name) => name.endsWith('_sales_claims.sql'));
const sql = readFileSync(join(migrationsDir, migrationName), 'utf8');

test('migration defines every claim RPC action consumed by the API', () => {
  for (const action of [
    'create_claim_request',
    'list_employee_claim_requests',
    'list_pending_claim_requests',
    'get_claim_settings',
    'set_claim_settings',
    'approve_claim_request',
    'reject_claim_request',
  ]) {
    assert.match(sql, new RegExp("p_action = '" + action + "'"));
  }
});

test('migration protects claim integrity and original sale attribution', () => {
  assert.match(sql, /where status in \('pending', 'approved'\)/i);
  assert.match(sql, /commission_rate[^;]+check \(commission_rate between 0 and 100\)/is);
  assert.match(sql, /commission_amount[^;]+check \(commission_amount >= 0\)/is);

  const approvalBranch = sql.match(/p_action = 'approve_claim_request'([\s\S]*?)p_action = 'reject_claim_request'/i);
  assert.ok(approvalBranch, 'approval branch must exist before rejection branch');
  assert.doesNotMatch(approvalBranch[1], /update\s+public\.purchases/i);
  assert.match(approvalBranch[1], /update\s+public\.sale_claim_requests/i);
});

test('migration locks down the Supabase Data API surface', () => {
  assert.match(sql, /alter table public\.sale_claim_requests enable row level security/i);
  assert.match(sql, /alter table public\.claim_commission_settings enable row level security/i);
  assert.match(sql, /security definer[\s\S]+set search_path = ''/i);
  assert.match(sql, /revoke execute on function public\.app_rpc5\(text, text, jsonb\) from public, authenticated/i);
  assert.match(sql, /grant execute on function public\.app_rpc5\(text, text, jsonb\) to anon/i);
});
