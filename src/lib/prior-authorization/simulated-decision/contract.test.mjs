import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const source = [
  "src/lib/prior-authorization/simulated-decision/process.ts",
  "src/lib/prior-authorization/simulated-decision/action.ts",
].map((path) => readFileSync(path, "utf8")).join("\n");

const ui = [
  "src/app/(app)/prior-authorizations/simulated-decisions/page.tsx",
  "src/components/pa/simulated-decision-form.tsx",
  "src/lib/prior-authorization/simulated-decision/notices.ts",
].map((path) => readFileSync(path, "utf8")).join("\n");

test("simulated decisions are not stored and do not authorize coverage", () => {
  assert.match(source, /authorizesTreatment: false/);
  assert.match(source, /authorizesBilling: false/);
  assert.match(source, /recordsStoredDecision: false/);
  assert.match(source, /submitsToPayer: false/);
  assert.match(source, /role === "scheduler"/);
  assert.match(source, /mode: "request_deduplication"/);
  assert.doesNotMatch(source, /supabase|\.insert\(|\.update\(|requested_units|member_id/);
  const action = readFileSync("src/lib/prior-authorization/simulated-decision/action.ts", "utf8");
  assert.doesNotMatch(action, /ledger:/);
});

test("the simulated decision page does not promise durable idempotency", () => {
  assert.match(ui, /REQUEST_LOCAL_DEDUPLICATION_NOTICE/);
  assert.match(ui, /not durable idempotency/);
  assert.match(ui, /later request does not remember/);
  assert.doesNotMatch(ui, /durable idempotency is enabled|replay protection is enabled|idempotent across requests/i);
});
