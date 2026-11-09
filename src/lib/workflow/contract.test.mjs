import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const migration = readFileSync("supabase/migrations/20261108200000_workflow_orchestration.sql", "utf8");
const queue = readFileSync("src/lib/exceptions/consolidate.ts", "utf8");
const gate = readFileSync("src/lib/payer/gate.ts", "utf8");

test("workflow migration audits transitions without granting direct writes", () => {
  assert.match(migration, /security definer/);
  assert.match(migration, /set search_path = ''/);
  assert.equal(migration.includes("grant select, insert"), false);
  assert.equal(migration.split("insert into public.workflow_job_events").length - 1, 1);
  assert.match(migration, /authorizes_treatment = false/);
  assert.match(migration, /submits_to_payer = false/);
  assert.equal(migration.toLowerCase().includes("cron"), false);
  assert.equal(migration.toLowerCase().includes("pg_cron"), false);
  assert.match(gate, /REAL_PAYER_OPERATIONS_ENABLED = false/);
  assert.equal(queue.includes("workflow/plan"), false);
});
