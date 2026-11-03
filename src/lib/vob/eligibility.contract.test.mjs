import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const migration = readFileSync("supabase/migrations/20261103140000_save_vob_eligibility.sql", "utf8");
const action = readFileSync("src/lib/vob/eligibility-action.ts", "utf8");
const panel = readFileSync("src/components/vob/eligibility-panel.tsx", "utf8");
const button = readFileSync("src/components/vob/eligibility-submit-button.tsx", "utf8");
const page = readFileSync("src/app/(app)/vob/[vobCode]/page.tsx", "utf8");

test("eligibility RPC is invoker-scoped, locked, and limited to operational members", () => {
  assert.match(migration, /security invoker/i);
  assert.match(migration, /set search_path = ''/);
  assert.match(migration, /organization_id = p_organization_id/);
  assert.match(migration, /for update/);
  assert.match(migration, /auth\.uid\(\) is null/);
  assert.match(migration, /profile_id = auth\.uid\(\)/);
  assert.match(migration, /status = 'active'/);
  assert.match(migration, /role in \('administrator', 'manager', 'vob_pa_specialist'\)/);
});

test("eligibility RPC updates the existing case and checklist without creating a case", () => {
  assert.match(migration, /update public\.vob_cases/);
  assert.match(migration, /eligibility_status = p_eligibility_status/);
  assert.match(migration, /eligibility_effective_on = p_effective_on/);
  assert.match(migration, /eligibility_termination_on = p_termination_on/);
  assert.match(migration, /coverage_status_text = v_wording/);
  assert.match(migration, /verification_source = v_source/);
  assert.match(migration, /eligibility_reference_number = v_reference/);
  assert.match(migration, /update public\.vob_checklist_items/);
  assert.match(migration, /item_code = 'eligibility'/);
  assert.doesNotMatch(migration, /insert into public\.vob_cases/);
  assert.doesNotMatch(migration, /update public\.insurance_coverages/);
  assert.doesNotMatch(migration, /queue_status =/);
  assert.doesNotMatch(migration, /completed_at =/);
  assert.doesNotMatch(migration, /review_outcome/);
});

test("closed cases are rejected before any case update or audit insert", () => {
  const closed = migration.indexOf("Eligibility can be saved only while the verification case is open");
  const update = migration.indexOf("update public.vob_cases");
  const audit = migration.indexOf("insert into public.audit_events");
  assert.ok(closed > 0);
  assert.ok(update > closed);
  assert.ok(audit > closed);
  assert.match(migration, /completed_at is not null/);
  assert.match(migration, /'not_started'::public\.vob_queue_status/);
  assert.match(migration, /'in_progress'::public\.vob_queue_status/);
  assert.match(migration, /'needs_review'::public\.vob_queue_status/);
  assert.match(migration, /using errcode = 'P0003'/);
});

test("eligibility text length is bounded in the database function", () => {
  assert.match(migration, /pg_catalog\.char_length\(v_wording\) > 500/);
  assert.match(migration, /pg_catalog\.char_length\(v_source\) > 200/);
  assert.match(migration, /pg_catalog\.char_length\(v_reference\) > 100/);
  assert.match(migration, /Eligibility text exceeds the allowed length/);
});

test("completion and draft checklist states stay separate", () => {
  assert.match(migration, /'complete'::public\.checklist_state/);
  assert.match(migration, /'needs_review'::public\.checklist_state/);
  assert.match(migration, /Verification source is required to complete eligibility/);
  assert.match(migration, /Effective date is required for an active or inactive eligibility finding/);
  assert.match(migration, /'active'::public\.eligibility_status/);
  assert.match(migration, /'inactive'::public\.eligibility_status/);
});

test("audit metadata records the finding status and omits reference text", () => {
  assert.match(migration, /insert into public\.audit_events/);
  assert.match(migration, /'update', 'vob_cases'/);
  assert.match(migration, /'eligibility_draft'/);
  assert.match(migration, /'eligibility_complete'/);
  assert.match(migration, /'eligibility_status', p_eligibility_status::text/);
  assert.match(migration, /'checklist_code', 'eligibility'/);
  assert.doesNotMatch(migration, /'eligibility_reference_number'/);
  assert.doesNotMatch(migration, /'reference_number'/);
  assert.doesNotMatch(migration, /'verification_source'/);
  assert.doesNotMatch(migration, /'coverage_status_text'/);
  assert.doesNotMatch(migration, /'member_id'/);
  assert.doesNotMatch(migration, /'group_number'/);
});

test("RPC permissions and PostgreSQL dollar-quote block are well formed", () => {
  assert.match(migration, /do \$revoke_service_role\$[\s\S]*?\$revoke_service_role\$;/);
  assert.match(migration, /revoke all on function public\.save_vob_eligibility\(uuid, uuid, public\.eligibility_status, date, date, text, text, text, boolean\) from public/);
  assert.match(migration, /from anon/);
  assert.match(migration, /from service_role/);
  assert.match(migration, /grant execute on function public\.save_vob_eligibility\(uuid, uuid, public\.eligibility_status, date, date, text, text, text, boolean\) to authenticated/);
});

test("server action blocks schedulers and sends the session organization", () => {
  assert.match(action, /getOperatorContext\(\)/);
  assert.match(action, /role === "scheduler"/);
  assert.match(action, /eligibility=access/);
  assert.match(action, /\.eq\("organization_id", membership\.operator\.organizationId\)/);
  assert.match(action, /p_organization_id: membership\.operator\.organizationId/);
  assert.match(action, /p_complete: mode === "complete"/);
  assert.match(action, /eligibilityFromFormData\(formData, mode\)/);
  assert.match(action, /save_vob_eligibility/);
  assert.match(action, /eligibilityCaseIsEditable/);
  assert.match(action, /eligibility=closed/);
  assert.match(action, /code === "P0003"/);
  assert.doesNotMatch(action, /insurance_coverages/);
});

test("workspace offers draft and complete actions without a new case", () => {
  assert.match(panel, /saveVobEligibilityDraft/);
  assert.match(panel, /completeVobEligibility/);
  assert.match(panel, /Save draft/);
  assert.match(panel, /Complete eligibility/);
  for (const field of [
    "eligibilityStatus",
    "verificationSource",
    "effectiveOn",
    "terminationOn",
    "coverageStatusText",
    "referenceNumber",
  ]) {
    assert.match(panel, new RegExp(`name="${field}"`));
  }
  assert.match(panel, /formAction=\{saveVobEligibilityDraft\}/);
  assert.match(panel, /formAction=\{completeVobEligibility\}/);
  assert.match(button, /formAction=\{formAction\}/);
  assert.doesNotMatch(button, /\bname=/);
  assert.doesNotMatch(button, /\bvalue=/);
  assert.match(page, /eligibility === "draft"/);
  assert.match(page, /eligibility === "complete"/);
  assert.match(page, /eligibility === "access"/);
  assert.match(page, /eligibility === "closed"/);
  assert.match(panel, /eligibilityCaseIsEditable/);
});
