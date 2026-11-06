import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

const ROOT = "src";
const ALLOWED = new Set([
  "src/lib/vob/automation/orchestrate.ts",
  "src/lib/vob/automation/orchestrate.test.ts",
  "src/lib/vob/automation/public-entry.test.mjs",
]);

function filesUnder(directory) {
  const found = [];
  for (const entry of readdirSync(directory)) {
    const path = join(directory, entry);
    if (statSync(path).isDirectory()) {
      found.push(...filesUnder(path));
    } else if (/\.(ts|tsx|mjs|js)$/.test(entry)) {
      found.push(path);
    }
  }
  return found;
}

test("application code cannot call a single eligibility attempt", () => {
  const offenders = [];
  for (const path of filesUnder(ROOT)) {
    if (ALLOWED.has(path)) {
      continue;
    }
    const source = readFileSync(path, "utf8");
    if (
      source.includes("runAutomatedEligibilityAttempt") ||
      source.includes("AUTOMATION_ATTEMPT_TOKEN") ||
      source.includes("recordStaffReview")
    ) {
      offenders.push(path);
    }
  }
  assert.deepEqual(offenders, []);
});

test("the GitHub workflow does not target a hosted database", () => {
  const workflow = readFileSync(".github/workflows/phase-3b-checks.yml", "utf8");
  assert.equal(/supabase\.co|wwevkmvazkdhjzspfnrq|secrets\./i.test(workflow), false);
  assert.match(workflow, /npm run test:local-db/);
  assert.match(workflow, /npm run test:e2e/);
});
