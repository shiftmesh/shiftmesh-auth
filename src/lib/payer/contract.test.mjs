import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const source = ["src/lib/payer/adapter.ts", "src/lib/payer/gate.ts"]
  .map((path) => readFileSync(path, "utf8"))
  .join("\n");

test("the payer gate has no live connector", () => {
  assert.match(source, /REAL_PAYER_OPERATIONS_ENABLED = false/);
  assert.match(source, /HIPAA_CERTIFICATION_CLAIMED = false/);
  assert.doesNotMatch(source, /fetch\(|https:\/\/|supabase|\.insert\(|\.update\(/);
  assert.doesNotMatch(source, /process\.env/);
});
