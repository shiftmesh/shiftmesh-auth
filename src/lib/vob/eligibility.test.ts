import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { ELIGIBILITY_STATUSES } from "@/lib/patients/coverage";
import { prepareEligibilitySave } from "./eligibility.ts";

const sourced = {
  eligibilityStatus: "active",
  effectiveOn: "2026-01-01",
  terminationOn: "2026-12-31",
  coverageStatusText: "Fictional active wording",
  verificationSource: "Fictional payer portal",
  referenceNumber: "FICTIONAL-REF-1",
};

describe("prepareEligibilitySave drafts", () => {
  it("keeps each eligibility finding distinct", () => {
    for (const eligibilityStatus of ELIGIBILITY_STATUSES) {
      const result = prepareEligibilitySave(
        { ...sourced, eligibilityStatus, effectiveOn: "", terminationOn: "" },
        "draft",
      );
      assert.equal(result.ok, true);
      if (result.ok) {
        assert.equal(result.eligibility.eligibilityStatus, eligibilityStatus);
      }
    }
  });

  it("accepts a draft without a source or dates", () => {
    const result = prepareEligibilitySave(
      {
        eligibilityStatus: "pending",
        effectiveOn: "  ",
        terminationOn: "",
        coverageStatusText: " ",
        verificationSource: "",
        referenceNumber: " ",
      },
      "draft",
    );
    assert.deepEqual(result, {
      ok: true,
      eligibility: {
        eligibilityStatus: "pending",
        effectiveOn: null,
        terminationOn: null,
        coverageStatusText: null,
        verificationSource: null,
        referenceNumber: null,
      },
    });
  });

  it("rejects a draft with an unknown status, a bad date, or an inverted date range", () => {
    assert.equal(
      prepareEligibilitySave({ ...sourced, eligibilityStatus: "approved" }, "draft").ok,
      false,
    );
    assert.equal(
      prepareEligibilitySave({ ...sourced, effectiveOn: "2026-02-31" }, "draft").ok,
      false,
    );
    assert.equal(
      prepareEligibilitySave(
        { ...sourced, effectiveOn: "2026-06-01", terminationOn: "2026-05-01" },
        "draft",
      ).ok,
      false,
    );
  });
});

describe("prepareEligibilitySave completion", () => {
  it("accepts a sourced active finding and preserves the status", () => {
    const result = prepareEligibilitySave(sourced, "complete");
    assert.equal(result.ok, true);
    if (result.ok) {
      assert.equal(result.eligibility.eligibilityStatus, "active");
      assert.equal(result.eligibility.verificationSource, "Fictional payer portal");
    }
  });

  it("rejects completion without a verification source", () => {
    assert.equal(
      prepareEligibilitySave({ ...sourced, verificationSource: "   " }, "complete").ok,
      false,
    );
  });

  it("requires an effective date for active and inactive findings", () => {
    assert.equal(
      prepareEligibilitySave({ ...sourced, effectiveOn: "" }, "complete").ok,
      false,
    );
    assert.equal(
      prepareEligibilitySave(
        { ...sourced, eligibilityStatus: "inactive", effectiveOn: "" },
        "complete",
      ).ok,
      false,
    );
  });

  it("completes pending and unable to verify without treating them as active", () => {
    for (const eligibilityStatus of ["pending", "unable_to_verify"] as const) {
      const result = prepareEligibilitySave(
        {
          ...sourced,
          eligibilityStatus,
          effectiveOn: "",
          terminationOn: "",
        },
        "complete",
      );
      assert.equal(result.ok, true);
      if (result.ok) {
        assert.equal(result.eligibility.eligibilityStatus, eligibilityStatus);
        assert.equal(result.eligibility.effectiveOn, null);
      }
    }
  });
});
