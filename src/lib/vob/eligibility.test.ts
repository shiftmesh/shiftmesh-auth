import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { ELIGIBILITY_STATUSES } from "@/lib/patients/coverage";
import {
  ELIGIBILITY_TEXT_LIMITS,
  EDITABLE_VOB_QUEUE_STATUSES,
  eligibilityCaseIsEditable,
  eligibilityFromFormData,
  prepareEligibilitySave,
} from "./eligibility.ts";

const sourced = {
  eligibilityStatus: "active",
  effectiveOn: "2026-01-01",
  terminationOn: "2026-12-31",
  coverageStatusText: "Fictional active wording",
  verificationSource: "Fictional payer portal",
  referenceNumber: "FICTIONAL-REF-1",
};

function demoEligibilityForm() {
  const formData = new FormData();
  formData.set("eligibilityStatus", "active");
  formData.set("verificationSource", "Payer portal (demo)");
  formData.set("effectiveOn", "2026-11-01");
  formData.set("terminationOn", "");
  formData.set("coverageStatusText", "Active coverage confirmed - demo");
  formData.set("referenceNumber", "DEMO-ELIG-001");
  return formData;
}

describe("eligibility form submission", () => {
  it("keeps populated text and date fields for both draft and completion", () => {
    for (const mode of ["draft", "complete"] as const) {
      const result = eligibilityFromFormData(demoEligibilityForm(), mode);
      assert.equal(result.ok, true);
      if (result.ok) {
        assert.equal(result.eligibility.eligibilityStatus, "active");
        assert.equal(result.eligibility.verificationSource, "Payer portal (demo)");
        assert.equal(result.eligibility.effectiveOn, "2026-11-01");
        assert.equal(result.eligibility.terminationOn, null);
        assert.equal(result.eligibility.coverageStatusText, "Active coverage confirmed - demo");
        assert.equal(result.eligibility.referenceNumber, "DEMO-ELIG-001");
      }
    }
  });

  it("stores blank draft fields as null", () => {
    const formData = new FormData();
    formData.set("eligibilityStatus", "active");
    formData.set("verificationSource", " ");
    formData.set("effectiveOn", "");
    formData.set("terminationOn", "");
    formData.set("coverageStatusText", "");
    formData.set("referenceNumber", "  ");
    const result = eligibilityFromFormData(formData, "draft");
    assert.deepEqual(result, {
      ok: true,
      eligibility: {
        eligibilityStatus: "active",
        effectiveOn: null,
        terminationOn: null,
        coverageStatusText: null,
        verificationSource: null,
        referenceNumber: null,
      },
    });
  });
});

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

describe("eligibility case editability", () => {
  it("allows open queue statuses only while the case has no completion time", () => {
    for (const queueStatus of EDITABLE_VOB_QUEUE_STATUSES) {
      assert.equal(eligibilityCaseIsEditable(queueStatus, null), true);
      assert.equal(eligibilityCaseIsEditable(queueStatus, "2026-11-03T18:00:00.000Z"), false);
    }
  });

  it("rejects verified and unable-to-verify queue outcomes", () => {
    assert.equal(eligibilityCaseIsEditable("verified", null), false);
    assert.equal(eligibilityCaseIsEditable("unable_to_verify", null), false);
    assert.equal(eligibilityCaseIsEditable("closed", null), false);
  });
});

describe("eligibility text limits", () => {
  it("rejects text longer than the database limits", () => {
    assert.equal(
      prepareEligibilitySave(
        { ...sourced, coverageStatusText: "x".repeat(ELIGIBILITY_TEXT_LIMITS.coverageStatusText + 1) },
        "draft",
      ).ok,
      false,
    );
    assert.equal(
      prepareEligibilitySave(
        { ...sourced, verificationSource: "x".repeat(ELIGIBILITY_TEXT_LIMITS.verificationSource + 1) },
        "draft",
      ).ok,
      false,
    );
    assert.equal(
      prepareEligibilitySave(
        { ...sourced, referenceNumber: "x".repeat(ELIGIBILITY_TEXT_LIMITS.referenceNumber + 1) },
        "draft",
      ).ok,
      false,
    );
  });

  it("accepts text at the database limits", () => {
    const result = prepareEligibilitySave(
      {
        ...sourced,
        coverageStatusText: "x".repeat(ELIGIBILITY_TEXT_LIMITS.coverageStatusText),
        verificationSource: "y".repeat(ELIGIBILITY_TEXT_LIMITS.verificationSource),
        referenceNumber: "z".repeat(ELIGIBILITY_TEXT_LIMITS.referenceNumber),
      },
      "complete",
    );
    assert.equal(result.ok, true);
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
