import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const source = [
  "src/lib/prior-authorization/monitoring/monitor.ts",
  "src/lib/prior-authorization/monitoring/catalog.ts",
].map((path) => readFileSync(path, "utf8")).join("\n");

test("authorization monitoring does not submit, extend, or read requested units", () => {
  assert.match(source, /recordsApproval: false/);
  assert.match(source, /extendsAuthorization: false/);
  assert.match(source, /submitsReauthorization: false/);
  assert.match(source, /changesUtilization: false/);
  assert.doesNotMatch(source, /requested_units|requestedUnits/);
  assert.doesNotMatch(source, /dueOn|due_on/);
  assert.doesNotMatch(source, /supabase/);
  assert.doesNotMatch(source, /\.insert\(|\.update\(/);
  assert.doesNotMatch(source, /member_id|authorization_number/);
});
