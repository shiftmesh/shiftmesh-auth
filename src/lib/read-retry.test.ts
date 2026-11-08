import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { readRows } from "@/lib/read-retry";

const SECRET = "select member_id from patients where password = 'local-dev-password'";

function failure(code: string) {
  return { data: null, error: { code, message: SECRET, details: SECRET } };
}

describe("read retry classification", () => {
  it("returns a successful empty read without retrying", async () => {
    let calls = 0;
    const result = await readRows(async () => {
      calls += 1;
      return { data: [], error: null, count: 0 };
    });
    assert.equal(calls, 1);
    assert.equal(result.error, false);
    assert.deepEqual(result.data, []);
    assert.equal(result.transient, false);
    assert.equal(result.attempts, 1);
    assert.equal(result.count, 0);
  });

  it("recovers from a transient serialization failure", async () => {
    let calls = 0;
    const result = await readRows(async () => {
      calls += 1;
      if (calls === 1) return failure("40001");
      return { data: [], error: null, count: 0 };
    });
    assert.equal(calls, 2);
    assert.equal(result.error, false);
    assert.deepEqual(result.data, []);
    assert.equal(result.attempts, 2);
    assert.equal(JSON.stringify(result).includes(SECRET), false);
    assert.equal(JSON.stringify(result).includes("40001"), false);
  });

  it("stops after three transient connection failures", async () => {
    let calls = 0;
    const result = await readRows(async () => {
      calls += 1;
      return failure("53300");
    });
    assert.equal(calls, 3);
    assert.equal(result.error, true);
    assert.equal(result.data, null);
    assert.equal(result.transient, true);
    assert.equal(result.attempts, 3);
    assert.equal(result.count, null);
    assert.equal(JSON.stringify(result).includes("member_id"), false);
  });

  it("does not retry permission denial, a missing relation, or a schema mismatch", async () => {
    for (const code of ["42501", "42P01", "PGRST205", "42703", "PGRST204", "42601"]) {
      let calls = 0;
      const result = await readRows(async () => {
        calls += 1;
        return failure(code);
      });
      assert.equal(calls, 1, code);
      assert.equal(result.error, true, code);
      assert.equal(result.data, null, code);
      assert.equal(result.transient, false, code);
      assert.equal(result.attempts, 1, code);
      assert.equal(JSON.stringify(result).includes(SECRET), false, code);
    }
  });

  it("does not retry an unrecognized failure or a thrown query error", async () => {
    let unknownCalls = 0;
    const unknown = await readRows(async () => {
      unknownCalls += 1;
      return failure("XX000");
    });
    assert.equal(unknownCalls, 1);
    assert.equal(unknown.transient, false);
    assert.equal(unknown.data, null);

    let thrownCalls = 0;
    const thrown = await readRows(async () => {
      thrownCalls += 1;
      throw new Error(SECRET);
    });
    assert.equal(thrownCalls, 1);
    assert.equal(thrown.error, true);
    assert.equal(thrown.transient, false);
    assert.equal(thrown.data, null);
    assert.equal(JSON.stringify(thrown).includes(SECRET), false);
    assert.equal(JSON.stringify(thrown).includes("Error"), false);
  });

  it("retries a thrown connection reset and then returns the empty result", async () => {
    let calls = 0;
    const result = await readRows(async () => {
      calls += 1;
      if (calls === 1) {
        throw Object.assign(new Error(SECRET), { code: "ECONNRESET" });
      }
      return { data: [], error: null };
    });
    assert.equal(calls, 2);
    assert.equal(result.error, false);
    assert.deepEqual(result.data, []);
    assert.equal(JSON.stringify(result).includes(SECRET), false);
  });
});
