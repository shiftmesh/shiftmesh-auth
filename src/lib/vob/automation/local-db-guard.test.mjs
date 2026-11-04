import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { assertDisposableLocalDatabase } from "./local-db-guard.mjs";

describe("local database guard", () => {
  it("allows only the disposable local database", () => {
    assert.doesNotThrow(() =>
      assertDisposableLocalDatabase({
        host: "127.0.0.1",
        port: 54322,
        container: "supabase_db_workspace",
      }),
    );
  });

  it("refuses a hosted database", () => {
    assert.throws(
      () =>
        assertDisposableLocalDatabase({
          host: "aws-0-us-east-1.pooler.supabase.com",
          port: 5432,
          container: "supabase_db_workspace",
          project: "wwevkmvazkdhjzspfnrq",
        }),
      /hosted|non-local/,
    );
  });
});
