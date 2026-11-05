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
