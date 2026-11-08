import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const source = readFileSync("src/lib/prior-authorization/appeal/prepare.ts", "utf8");
const columns = readFileSync("src/lib/prior-authorization/model.ts", "utf8");
const decisionColumns = columns.slice(
  columns.indexOf("PA_DECISION_COLUMNS"),
  columns.indexOf(";", columns.indexOf("PA_DECISION_COLUMNS")),
);

test("appeal drafts do not submit, invent a deadline, or copy a narrative", () => {
  assert.match(source, /medicalNecessityIncluded: false/);
  assert.match(source, /signatureIncluded: false/);
  assert.match(source, /submitted: false/);
  assert.match(source, /establishesAuthorization: false/);
  assert.match(source, /appealDeadline: null/);
  assert.doesNotMatch(source, /dueOn|due_on|expirationOn|expiration_on/);
  assert.doesNotMatch(source, /denial_explanation|medical necessity is met|supabase|\.insert\(|\.update\(/i);
  assert.match(decisionColumns, /denial_reason_category/);
  assert.doesNotMatch(decisionColumns, /denial_explanation/);
});
