import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { mapEligibilityExceptionRows } from "./exceptions.ts";

const CASE_ID = "00000000-0000-4000-8000-0000000000c3";

describe("eligibility exception queue", () => {
  it("shows human review and hides a retryable timeout", () => {
    const items = mapEligibilityExceptionRows(
      [
        {
          vob_case_id: CASE_ID,
          outcome: "human_review",
          reason: "Payer benefit status was pending",
          received_at: "2026-11-03T18:00:00.000Z",
        },
        {
          vob_case_id: "00000000-0000-4000-8000-0000000000c4",
          outcome: "retryable",
          reason: "Payer response was timeout",
          received_at: "2026-11-03T18:05:00.000Z",
        },
      ],
      new Map([[CASE_ID, "VOB-9705"]]),
    );
    assert.deepEqual(items, [
      {
        vobCaseId: CASE_ID,
        vobCode: "VOB-9705",
        reason: "Payer benefit status was pending",
        receivedAt: "2026-11-03T18:00:00.000Z",
      },
    ]);
  });

  it("rejects a row that is not an object", () => {
    assert.equal(mapEligibilityExceptionRows(["pending"], new Map()), null);
  });
});
