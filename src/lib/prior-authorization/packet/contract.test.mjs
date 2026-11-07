import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const source = [
  "src/lib/prior-authorization/packet/prepare.ts",
  "src/lib/prior-authorization/packet/types.ts",
].map((path) => readFileSync(path, "utf8")).join("\n");

const migration = readFileSync(
  "supabase/migrations/20261107010000_prior_authorization_service_facts.sql",
  "utf8",
);

test("packet preparation does not submit, approve, or copy a clinical narrative", () => {
  assert.match(source, /submitsAuthorization: false/);
  assert.match(source, /recordsApproval: false/);
  assert.match(source, /authorizesBilling: false/);
  assert.doesNotMatch(source, /supabase/);
  assert.doesNotMatch(source, /\.insert\(/);
  assert.doesNotMatch(source, /\.update\(/);
  assert.doesNotMatch(source, /member_id/);
  assert.doesNotMatch(source, /due_on|dueOn/);
  assert.doesNotMatch(source, /medical necessity|provider signature|diagnosis narrative/i);
});

test("service-fact migration is forward-only and does not backfill", () => {
  assert.match(migration, /add column procedure_code text/);
  assert.match(migration, /add column service_on date/);
  assert.match(migration, /procedure_code is null/);
  assert.match(migration, /\^\[A-Z0-9\]\{4,5\}\$/);
  assert.doesNotMatch(migration, /\bupdate\b/i);
  assert.doesNotMatch(migration, /due_on/);
});
