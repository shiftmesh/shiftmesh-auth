import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { isLoopbackSupabaseUrl } from "./env.ts";

describe("local development database warning", () => {
  it("recognizes the local Supabase proxy and leaves hosted projects unlabeled", () => {
    assert.equal(isLoopbackSupabaseUrl("https://127.0.0.1:8443"), true);
    assert.equal(isLoopbackSupabaseUrl("https://localhost:8443"), true);
    assert.equal(isLoopbackSupabaseUrl("https://[::1]:8443"), true);
    assert.equal(isLoopbackSupabaseUrl("https://wwevkmvazkdhjzspfnrq.supabase.co"), false);
    assert.equal(isLoopbackSupabaseUrl("https://auth.example.com"), false);
    assert.equal(isLoopbackSupabaseUrl("not a url"), false);
  });
});
