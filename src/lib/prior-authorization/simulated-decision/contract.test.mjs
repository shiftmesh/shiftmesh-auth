import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const source = [
  "src/lib/prior-authorization/simulated-decision/process.ts",
  "src/lib/prior-authorization/simulated-decision/action.ts",
].map((path) => readFileSync(path, "utf8")).join("\n");

test("simulated decisions are not stored and do not authorize coverage", () => {
  assert.match(source, /authorizesTreatment: false/);
  assert.match(source, /authorizesBilling: false/);
  assert.match(source, /recordsStoredDecision: false/);
  assert.match(source, /submitsToPayer: false/);
  assert.match(source, /role === "scheduler"/);
  assert.doesNotMatch(source, /supabase|\.insert\(|\.update\(|requested_units|member_id/);
});
