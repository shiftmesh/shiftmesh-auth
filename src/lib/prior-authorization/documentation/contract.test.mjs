import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const source = [
  "src/lib/prior-authorization/documentation/evaluate.ts",
  "src/lib/prior-authorization/documentation/catalog.ts",
  "src/lib/prior-authorization/documentation/types.ts",
].map((path) => readFileSync(path, "utf8")).join("\n");

const readSource = readFileSync("src/lib/prior-authorization/read.ts", "utf8");
const modelSource = readFileSync("src/lib/prior-authorization/model.ts", "utf8");

test("documentation readiness does not invent approval or copy a narrative", () => {
  assert.match(source, /authorizesBilling: false/);
  assert.match(source, /recordsApproval: false/);
  assert.match(source, /recordsSubmission: false/);
  assert.doesNotMatch(source, /supabase/);
  assert.doesNotMatch(source, /\.insert\(/);
  assert.doesNotMatch(source, /\.update\(/);
  assert.doesNotMatch(source, /item name|clinical narrative|medical necessity/i);
  assert.doesNotMatch(source, /due_on|dueOn/);
});

test("document reads keep item codes and opaque references only", () => {
  assert.match(modelSource, /PA_DOCUMENT_FACT_COLUMNS/);
  const columns = modelSource.slice(
    modelSource.indexOf("PA_DOCUMENT_FACT_COLUMNS"),
    modelSource.indexOf(";", modelSource.indexOf("PA_DOCUMENT_FACT_COLUMNS")),
  );
  assert.match(columns, /item_code/);
  assert.match(columns, /status/);
  assert.doesNotMatch(columns, /name/);
  assert.match(readSource, /PA_DOCUMENT_FACT_COLUMNS/);
  assert.match(readSource, /documentItems: null/);
  assert.doesNotMatch(readSource, /from\("pa_document_items"\)[\s\S]{0,180}\.insert\(/);
});
