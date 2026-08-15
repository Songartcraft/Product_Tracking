const test = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync, readdirSync } = require('node:fs');
const { join } = require('node:path');

const migrationsDir = join(__dirname, '..', 'supabase', 'migrations');
const migrationName = readdirSync(migrationsDir).find((name) => name.endsWith('_claim_reporting_and_pos.sql'));
const sql = migrationName ? readFileSync(join(migrationsDir, migrationName), 'utf8') : '';

test('follow-up migration defines an approved-only commission allocation read model', () => {
  assert.ok(migrationName, 'create the migration with the Supabase CLI');
  assert.match(sql, /create or replace function public\.app_rpc6/i);
  assert.match(sql, /p_action = 'list_approved_claim_allocations'/i);
  assert.match(sql, /where cr\.status = 'approved'/i);
  for (const field of [
    'purchase_id', 'requested_by_id', 'requested_by', 'commission_rate',
    'commission_amount', 'sale_total', 'payment', 'maker', 'logged_by_id', 'logged_by',
  ]) {
    assert.match(sql, new RegExp("'" + field + "'"));
  }

  const reportingBranch = sql.match(/p_action = 'list_approved_claim_allocations'([\s\S]*?)raise exception/i);
  assert.ok(reportingBranch, 'approved allocation action must terminate before the unknown-action error');
  assert.doesNotMatch(reportingBranch[1], /\b(insert|update|delete)\b/i);
});

test('follow-up RPC keeps the existing server-secret and Supabase privilege boundary', () => {
  assert.match(sql, /security definer[\s\S]+set search_path = ''/i);
  assert.match(sql, /app_runtime_settings[\s\S]+rpc_secret_sha256/i);
  assert.match(sql, /revoke execute on function public\.app_rpc6\(text, text, jsonb\) from public, authenticated/i);
  assert.match(sql, /grant execute on function public\.app_rpc6\(text, text, jsonb\) to anon/i);
});

test('follow-up migration extends only the proven payment constraint to POS', () => {
  assert.match(sql, /drop constraint purchases_payment_check/i);
  assert.match(sql, /add constraint purchases_payment_check/i);
  assert.match(sql, /payment in \('POS', 'Cash', 'Online'\)/i);
});
