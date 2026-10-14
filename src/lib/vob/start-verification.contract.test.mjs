import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const migration = readFileSync("supabase/migrations/20261014031000_start_vob_verification.sql", "utf8");
const action = readFileSync("src/lib/vob/start-action.ts", "utf8");
const queue = readFileSync("src/components/vob/vob-work-queue.tsx", "utf8");
const button = readFileSync("src/components/vob/start-verification-button.tsx", "utf8");

test("RPC is invoker-scoped and enforces organization and operational membership", () => {
  assert.match(migration, /security invoker/i);
  assert.match(migration, /set search_path = ''/);
  assert.match(migration, /organization_id = p_organization_id/);
  assert.match(migration, /coverage_rank in \(1, 2\)/);
  assert.match(migration, /superseded_at is null/);
  assert.match(migration, /for update/);
  assert.match(migration, /profile_id = auth\.uid\(\)/);
  assert.match(migration, /role in \('administrator', 'manager', 'vob_pa_specialist'\)/);
});

test("RPC keeps creation, checklist and audit in one function", () => {
  assert.match(migration, /insert into public\.vob_cases/);
  assert.match(migration, /insert into public\.vob_checklist_items/);
  assert.match(migration, /insert into public\.audit_events/);
  for (const code of ["eligibility", "benefits", "pa-requirement", "evidence", "review"]) {
    assert.ok(migration.includes("'" + code + "'"));
  }
  assert.match(migration, /order by opened_at desc, vob_code desc/);
  assert.match(migration, /return v_code/);
});

test("RPC permissions and PostgreSQL dollar-quote block are well formed", () => {
  assert.match(migration, /do \$revoke_service_role\$[\s\S]*?\$revoke_service_role\$;/);
  assert.match(migration, /revoke all on function public\.start_vob_verification\(uuid, uuid\) from public/);
  assert.match(migration, /from anon/);
  assert.match(migration, /from service_role/);
  assert.match(migration, /grant execute on function public\.start_vob_verification\(uuid, uuid\) to authenticated/);
});

test("server action verifies session organization before invoking RPC", () => {
  assert.match(action, /getOperatorContext\(\)/);
  assert.match(action, /role === "scheduler"/);
  assert.match(action, /\.eq\("organization_id", membership\.operator\.organizationId\)/);
  assert.match(action, /\.in\("coverage_rank", \[1, 2\]\)/);
  assert.match(action, /p_organization_id: membership\.operator\.organizationId/);
  assert.match(action, /startError=failed/);
});

test("queue uses form action and button shows pending state", () => {
  assert.match(queue, /<form action=\{startVobVerification\}>/);
  assert.match(queue, /<StartVerificationButton \/>/);
  assert.match(button, /useFormStatus\(\)/);
  assert.match(button, /disabled=\{pending\}/);
  assert.match(button, /Starting…/);
});
