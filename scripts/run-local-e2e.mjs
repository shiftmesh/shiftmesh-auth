import { spawnSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";

const status = spawnSync("supabase", ["status", "-o", "env"], { encoding: "utf8" });
if (status.status !== 0) {
  console.error("Local Supabase is not running. Start the local stack before npm run test:e2e.");
  process.exit(status.status ?? 1);
}

const values = {};
for (const line of status.stdout.split("\n")) {
  if (!line.includes("=") || line.startsWith("#")) {
    continue;
  }
  const index = line.indexOf("=");
  values[line.slice(0, index)] = line.slice(index + 1).trim().replace(/^["']|["']$/g, "");
}

const apiUrl = values.API_URL ?? "";
const publishableKey = values.PUBLISHABLE_KEY ?? "";
if (!apiUrl.includes("127.0.0.1") && !apiUrl.includes("localhost")) {
  console.error("Refusing to run e2e because supabase status is not the local API.");
  process.exit(1);
}
if (!publishableKey.startsWith("sb_publishable_")) {
  console.error("Refusing to run e2e without the local publishable key.");
  process.exit(1);
}

const proxy = spawnSync("ss", ["-ltn"], { encoding: "utf8" });
if (!proxy.stdout.includes(":8443")) {
  console.error("The local https proxy is not listening on 127.0.0.1:8443.");
  process.exit(1);
}

const tsconfigPath = new URL("../tsconfig.json", import.meta.url);
const tsconfigBefore = readFileSync(tsconfigPath);
let childStatus = 1;
try {
  const child = spawnSync("npx", ["playwright", "test"], {
    stdio: "inherit",
    env: {
      ...process.env,
      E2E_SUPABASE_URL: "https://127.0.0.1:8443",
      E2E_SUPABASE_PUBLISHABLE_KEY: publishableKey,
      NODE_EXTRA_CA_CERTS: "/usr/local/share/shiftmesh-dev/local.crt",
    },
  });
  childStatus = child.status ?? 1;
} finally {
  // Next adds the separate e2e dist directory to tsconfig. Keep that generated
  // edit out of the repository.
  writeFileSync(tsconfigPath, tsconfigBefore);
}

process.exit(childStatus);
