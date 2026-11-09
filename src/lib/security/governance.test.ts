import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { evaluatePayerGate } from "@/lib/payer/gate";
import {
  buildSecurityReport,
  canAdministerSecurity,
  incidentResponseFramework,
  type SecurityFacts,
} from "@/lib/security/governance";

const ORG = "00000000-0000-4000-8000-0000000000a1";
const OTHER = "00000000-0000-4000-8000-0000000000b2";
const MEMBER = "00000000-0000-4000-8000-0000000000c3";
const INVITED = "00000000-0000-4000-8000-0000000000d4";

function facts(overrides: Partial<SecurityFacts> = {}): SecurityFacts {
  return {
    organizationId: ORG,
    evaluatedOn: "2026-11-08",
    retention: null,
    incidentOwnerMemberId: null,
    attestations: [],
    members: [
      {
        memberId: MEMBER,
        organizationId: ORG,
        role: "administrator",
        status: "active",
        createdOn: "2020-01-01",
      },
    ],
    excessiveGrants: [],
    catalogGrantsChecked: false,
    ...overrides,
  };
}

function codes(report: ReturnType<typeof buildSecurityReport>) {
  return report.items.map((item) => `${item.code}|${item.subject}`);
}

describe("security governance", () => {
  it("keeps payer operations disabled and does not claim HIPAA certification", () => {
    const report = buildSecurityReport(facts());
    assert.equal(report.hipaaCertificationClaimed, false);
    assert.equal(report.realPayerOperationsEnabled, false);
    assert.equal(report.notifiesPatients, false);
    assert.equal(report.notifiesRegulators, false);
    const gate = evaluatePayerGate({
      organizationId: ORG,
      boundOrganizationId: ORG,
      role: "administrator",
      operation: "eligibility_inquiry",
      adapterId: "future-payer",
      adapterMode: "real",
      configuration: {
        baaExecuted: true,
        securityRiskAssessmentCurrent: true,
        incidentResponseAssigned: true,
        retentionPolicyApproved: true,
        accessReviewScheduled: true,
        secretsInManager: true,
        migrationApproval: true,
        credentialApproval: true,
        phiProcessingApproval: true,
        deployApproval: true,
      },
    });
    assert.equal(gate.allowed, false);
    assert.equal(gate.reason, "real_operations_disabled");
  });

  it("flags missing retention, incident owner, BAA, and security risk assessment", () => {
    const report = buildSecurityReport(facts());
    const found = codes(report);
    assert.equal(found.includes("missing_retention_policy|payer_operation_audit"), true);
    assert.equal(found.includes("missing_incident_owner|incident_response"), true);
    assert.equal(found.includes("missing_baa|business_associate_agreement"), true);
    assert.equal(found.includes("missing_security_risk_assessment|security_risk_analysis"), true);
    assert.equal(report.retention.deletionExecuted, false);
    assert.equal(report.retention.triggerDisabled, false);
    assert.equal(report.dormancyDetermined, false);
  });

  it("does not treat an old active account as dormant", () => {
    const report = buildSecurityReport(facts());
    assert.equal(report.items.some((item) => item.summary.toLowerCase().includes("dormant")), false);
    assert.equal(report.accessReview.members[0]?.review, "none");
  });

  it("resolves a governance item when the verified fact is recorded", () => {
    const open = buildSecurityReport(facts());
    const closed = buildSecurityReport(
      facts({
        retention: { retentionDays: 365, decidedOn: "2026-11-01" },
        incidentOwnerMemberId: MEMBER,
        attestations: [
          { controlKey: "business_associate_agreement", attestedOn: "2026-11-01", reviewDueOn: null },
          { controlKey: "security_risk_analysis", attestedOn: "2026-11-01", reviewDueOn: null },
          { controlKey: "access_review", attestedOn: "2026-11-01", reviewDueOn: "2026-12-01" },
          { controlKey: "workforce_training", attestedOn: "2026-11-01", reviewDueOn: null },
          { controlKey: "breach_assessment_procedure", attestedOn: "2026-11-01", reviewDueOn: null },
          { controlKey: "vendor_oversight", attestedOn: "2026-11-01", reviewDueOn: null },
          { controlKey: "backup_disaster_recovery", attestedOn: "2026-11-01", reviewDueOn: null },
          { controlKey: "storage_safeguards", attestedOn: "2026-11-01", reviewDueOn: null },
        ],
      }),
    );
    assert.equal(open.items.length > closed.items.length, true);
    assert.equal(codes(closed).includes("missing_retention_policy|payer_operation_audit"), false);
    assert.equal(codes(closed).includes("missing_incident_owner|incident_response"), false);
    assert.equal(codes(closed).includes("missing_baa|business_associate_agreement"), false);
    assert.equal(codes(closed).includes("missing_security_risk_assessment|security_risk_analysis"), false);
    assert.equal(codes(closed).includes("overdue_access_review|access_review"), false);
    assert.equal(closed.retention.present, true);
    assert.equal(closed.retention.deletionExecuted, false);
  });

  it("flags an overdue review only from a recorded due date", () => {
    const missing = buildSecurityReport(facts());
    assert.equal(codes(missing).includes("missing_access_review|access_review"), true);
    assert.equal(codes(missing).some((item) => item.startsWith("overdue_access_review")), false);
    const overdue = buildSecurityReport(
      facts({
        attestations: [
          { controlKey: "access_review", attestedOn: "2026-01-01", reviewDueOn: "2026-02-01" },
        ],
      }),
    );
    assert.equal(codes(overdue).includes("overdue_access_review|access_review"), true);
    assert.equal(codes(overdue).includes("missing_access_review|access_review"), false);
  });

  it("deduplicates governance items and ignores another organization", () => {
    const report = buildSecurityReport(
      facts({
        members: [
          { memberId: INVITED, organizationId: ORG, role: "scheduler", status: "invited", createdOn: "2026-01-01" },
          { memberId: INVITED, organizationId: ORG, role: "scheduler", status: "invited", createdOn: "2026-01-01" },
          { memberId: MEMBER, organizationId: OTHER, role: "administrator", status: "deactivated", createdOn: "2026-01-01" },
        ],
        excessiveGrants: [
          { identity: "anon", privilege: "select", objectName: "patients" },
          { identity: "anon", privilege: "select", objectName: "patients" },
        ],
      }),
    );
    const pending = report.items.filter((item) => item.code === "pending_account_review");
    const grants = report.items.filter((item) => item.code === "excessive_privilege");
    assert.equal(pending.length, 1);
    assert.equal(pending[0]?.subject, INVITED);
    assert.equal(grants.length, 1);
    assert.equal(report.accessReview.members.some((member) => member.memberId === MEMBER), false);
  });

  it("limits governance administration to an administrator", () => {
    assert.equal(canAdministerSecurity("administrator"), true);
    assert.equal(canAdministerSecurity("manager"), false);
    assert.equal(canAdministerSecurity("vob_pa_specialist"), false);
    assert.equal(canAdministerSecurity("scheduler"), false);
    assert.equal(canAdministerSecurity(""), false);
    const plan = incidentResponseFramework();
    assert.equal(plan.notifiesPatients, false);
    assert.equal(plan.notifiesRegulators, false);
    assert.equal(plan.ownerInvented, false);
    assert.equal(plan.categories.includes("credential_compromise"), true);
  });

  it("fails closed when the organization or evaluation date is unusable", () => {
    const report = buildSecurityReport(facts({ organizationId: "forged", evaluatedOn: "today" }));
    assert.equal(report.available, false);
    assert.equal(report.items.length, 0);
    assert.equal(report.realPayerOperationsEnabled, false);
  });
});
