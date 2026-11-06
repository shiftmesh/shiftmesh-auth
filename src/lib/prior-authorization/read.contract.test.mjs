import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const source = readFileSync("src/lib/prior-authorization/read.ts", "utf8");

test("prior authorization reads stay inside the signed-in organization", () => {
  assert.match(source, /getOperatorContext\(\)/);
  assert.match(source, /role === "scheduler"/);
  assert.match(source, /organization_id", access\.organizationId/);
  assert.doesNotMatch(source, /\.insert\(/);
  assert.doesNotMatch(source, /\.update\(/);
  assert.doesNotMatch(source, /\.delete\(/);
  assert.doesNotMatch(source, /\.upsert\(/);
  assert.doesNotMatch(source, /service_role/);
  assert.doesNotMatch(source, /authorization_number/);
  assert.doesNotMatch(source, /member_id/);
});

test("one case is loaded by its code instead of the truncated queue", () => {
  const detail = source.slice(source.indexOf("export async function getOrganizationPriorAuthorization"));
  assert.doesNotMatch(detail, /listOrganizationPriorAuthorizations/);
  assert.doesNotMatch(detail, /PA_LIST_LIMIT/);
  assert.match(detail, /eq\("case_code", caseCode\)/);
  assert.match(detail, /eq\("organization_id", access\.organizationId\)/);
  assert.match(detail, /maybeSingle\(\)/);
});
