import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const source = [
  "src/lib/prior-authorization/requirement/evaluate.ts",
  "src/lib/prior-authorization/requirement/catalog.ts",
  "src/lib/prior-authorization/requirement/types.ts",
]
  .map((path) => readFileSync(path, "utf8"))
  .join("\n");

test("requirement proposals do not write approval, submission, or billing", () => {
  assert.match(source, /authorizesBilling: false/);
  assert.match(source, /recordsApproval: false/);
  assert.match(source, /recordsSubmission: false/);
  assert.doesNotMatch(source, /supabase/);
  assert.doesNotMatch(source, /\.insert\(/);
  assert.doesNotMatch(source, /\.update\(/);
  assert.doesNotMatch(source, /pa_requirement/);
  assert.doesNotMatch(source, /submitted:\s*true/);
});
