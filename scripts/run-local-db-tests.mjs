import { spawnSync } from "node:child_process";
import { assertDisposableLocalDatabase } from "../src/lib/vob/automation/local-db-guard.mjs";

assertDisposableLocalDatabase({
  host: "127.0.0.1",
  port: 54322,
  container: "supabase_db_workspace",
});

const child = spawnSync(
  process.execPath,
  [
    "--test-concurrency=1",
    "--experimental-strip-types",
    "--import",
    "./src/test/register.mjs",
    "--test",
    "src/lib/vob/automation/worker.security.integration.test.mjs",
    "src/lib/vob/automation/orchestrate.integration.test.mjs",
    "src/lib/vob/eligibility.rpc.integration.test.mjs",
    "src/lib/prior-authorization/read.integration.test.mjs",
    "src/lib/prior-authorization/documentation/read.integration.test.mjs",
    "src/lib/prior-authorization/packet/read.integration.test.mjs",
    "src/lib/prior-authorization/monitoring/read.integration.test.mjs",
    "src/lib/payer/idempotency.integration.test.mjs",
    "src/lib/security/governance.integration.test.mjs",
    "src/lib/workflow/orchestration.integration.test.mjs",
    "src/lib/readiness/synthetic.integration.test.mjs",
    "src/lib/workflow/execute.integration.test.mjs",
    "src/lib/workflow/monitor.integration.test.mjs",
    "src/lib/workflow/exceptions.integration.test.mjs",
    "src/lib/workflow/resumption.integration.test.mjs",
    "src/lib/workflow/rules.parity.integration.test.ts",
    "src/lib/workflow/recovery.integration.test.mjs",
    "src/lib/workflow/reliability.integration.test.mjs",
    "src/lib/workflow/health.integration.test.mjs",
  ],
  {
    stdio: "inherit",
    env: { ...process.env, SHIFTMESH_REQUIRE_LOCAL_DB: "1" },
  },
);

process.exit(child.status ?? 1);
