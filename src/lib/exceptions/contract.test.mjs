import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const source = [
  "src/lib/exceptions/consolidate.ts",
  "src/lib/exceptions/read.ts",
].map((path) => readFileSync(path, "utf8")).join("\n");

const subjects = readFileSync("src/lib/vob/read.ts", "utf8");
const subjectStart = subjects.indexOf("export async function listVobExceptionSubjects");
const subjectFn = subjects.slice(subjectStart, subjects.indexOf("export async function listOrganizationVobQueue"));

test("exception management does not submit, approve, or copy a narrative", () => {
  assert.match(source, /recordsApproval: false/);
  assert.match(source, /authorizesBilling: false/);
  assert.match(source, /submitsAuthorization: false/);
  assert.match(source, /role === "scheduler"/);
  assert.match(subjectFn, /organization_id/);
  assert.doesNotMatch(subjectFn, /member_id/);
  assert.doesNotMatch(source, /apply_automated_eligibility/);
  assert.doesNotMatch(source, /\.insert\(/);
  assert.doesNotMatch(source, /\.update\(/);
  assert.doesNotMatch(source, /member_id/);
  assert.doesNotMatch(source, /medical necessity|provider signature|diagnosis narrative/i);
  const retry = readFileSync("src/lib/read-retry.ts", "utf8");
  assert.doesNotMatch(retry, /\.insert\(|\.update\(|apply_automated_eligibility|\.message/);
});
