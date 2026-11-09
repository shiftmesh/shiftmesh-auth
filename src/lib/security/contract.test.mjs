import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const migration = readFileSync("supabase/migrations/20261108180000_security_governance.sql", "utf8");
const action = readFileSync("src/lib/security/action.ts", "utf8");
const queue = readFileSync("src/lib/exceptions/consolidate.ts", "utf8");
const gate = readFileSync("src/lib/payer/gate.ts", "utf8");

test("governance migration records decisions without deleting audit rows", () => {
  assert.equal(migration.includes("security invoker"), false);
  assert.match(migration, /security definer/);
  assert.match(migration, /set search_path = ''/);
  assert.equal(migration.includes("grant select, insert"), false);
  assert.equal(migration.split("insert into public.security_governance_events").length - 1, 2);
  assert.match(migration, /audit_security_governance_change/);
  assert.equal(migration.toLowerCase().includes("disable trigger"), false);
  assert.equal(migration.toLowerCase().includes("delete from public.payer_operation_audit"), false);
  assert.match(migration, /deletion_executed := false/);
  assert.match(migration, /trigger_disabled := false/);
  assert.match(migration, /is_administrator/);
});

test("governance actions use the signed-in organization and leave the payer gate closed", () => {
  assert.equal(action.includes('formData.get("organization'), false);
  assert.match(action, /canAdministerSecurity/);
  assert.match(gate, /REAL_PAYER_OPERATIONS_ENABLED = false/);
  assert.match(gate, /HIPAA_CERTIFICATION_CLAIMED = false/);
  assert.equal(queue.includes("security/governance"), false);
  assert.equal(queue.includes("missing_baa"), false);
});
