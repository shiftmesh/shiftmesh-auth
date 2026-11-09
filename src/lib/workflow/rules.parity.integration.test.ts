import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { test } from "node:test";

import { WORKFLOW_RULE_VERSION, WORKFLOW_STAGES, evaluateWorkflowRule, transitionAllowed } from "@/lib/workflow/rules";

const DATABASE = "supabase_db_workspace";
const ELIGIBILITY = ["verified", "missing", "conflicting", "outdated", "unverifiable", null] as const;
const DOCUMENTATION = ["ready", "missing", "conflicting", null] as const;
const KINDS = [null, "eligibility_corrected", "conflict_resolved", "documentation_completed", "transient_cleared"] as const;

function localDatabaseReady() {
  try {
    return (
      execFileSync("docker", ["inspect", "-f", "{{.State.Health.Status}}", DATABASE], {
        encoding: "utf8",
        stdio: ["ignore", "pipe", "ignore"],
      }).trim() === "healthy"
    );
  } catch {
    return false;
  }
}

function sqlText(value: string | null) {
  return value === null ? "null::text" : `'${value}'`;
}

const ready = localDatabaseReady();
if (process.env.SHIFTMESH_REQUIRE_LOCAL_DB === "1" && !ready) {
  throw new Error("Disposable local database is not running");
}

test(
  "database workflow rules match the TypeScript contract",
  { skip: ready ? false : "local Supabase database is not running" },
  () => {
    const cases = [];
    for (const stage of WORKFLOW_STAGES) {
      for (const eligibility of ELIGIBILITY) {
        for (const documentation of DOCUMENTATION) {
          for (const reauthorizationRecorded of [true, false]) {
            for (const correctionKind of KINDS) {
              cases.push({ stage, eligibility, documentation, reauthorizationRecorded, correctionKind });
            }
          }
        }
      }
    }
    const values = cases
      .map(
        (item, index) =>
          `(${index}, '${item.stage}', ${sqlText(item.eligibility)}, ${sqlText(item.documentation)}, ${item.reauthorizationRecorded}, ${sqlText(item.correctionKind)})`,
      )
      .join(",");
    const output = execFileSync(
      "docker",
      ["exec", "-i", DATABASE, "psql", "-U", "postgres", "-d", "postgres", "-v", "ON_ERROR_STOP=1", "-q", "-t", "-A"],
      {
        input: `
select app_private.workflow_rule_version();
select i.ordinal || '|' || coalesce(rule.block_category, '') || '|' || coalesce(rule.outcome_code, '') || '|' ||
       coalesce(rule.next_stage, '') || '|' || rule.recovery_mode || '|' || rule.payer_verified || '|' || rule.rule_version
from (values ${values}) as i(ordinal, stage, eligibility, documentation, reauthorization, correction_kind)
cross join lateral app_private.evaluate_workflow_rule(
  i.stage, i.eligibility, i.documentation, i.reauthorization, i.correction_kind
) rule
order by i.ordinal;
`,
        encoding: "utf8",
      },
    );
    const lines = output.trim().split("\n");
    assert.equal(lines[0], WORKFLOW_RULE_VERSION);
    assert.equal(lines.length, cases.length + 1);
    cases.forEach((item, index) => {
      const rule = evaluateWorkflowRule({ ...item });
      const expected = [
        String(index),
        rule.blockCategory ?? "",
        rule.outcomeCode,
        rule.nextStage ?? "",
        rule.recoveryMode,
        "false",
        WORKFLOW_RULE_VERSION,
      ].join("|");
      assert.equal(lines[index + 1], expected, JSON.stringify(item));
      if (rule.blockCategory === null) {
        assert.equal(transitionAllowed(item.stage, rule.outcomeCode, rule.nextStage), true);
      }
    });
    assert.equal(transitionAllowed("packet_preparation", "packet_prepared", "eligibility_verification"), false);
  },
);
