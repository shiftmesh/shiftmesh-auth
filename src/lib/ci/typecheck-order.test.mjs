import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const workflow = readFileSync(".github/workflows/phase-3b-checks.yml", "utf8");
const pkg = JSON.parse(readFileSync("package.json", "utf8"));

test("CI typecheck generates route helpers before tsc", () => {
  const typecheck = pkg.scripts.typecheck;
  assert.equal(typeof typecheck, "string");
  assert.match(typecheck, /next typegen && tsc --noEmit/);
  const typegenAt = typecheck.indexOf("next typegen");
  const tscAt = typecheck.indexOf("tsc --noEmit");
  assert.ok(typegenAt >= 0 && tscAt > typegenAt);

  assert.match(workflow, /npm run typecheck/);
  assert.doesNotMatch(workflow, /npx tsc --noEmit/);
});
