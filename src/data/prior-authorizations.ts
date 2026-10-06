import { getPatientById } from "@/data/patients";
import { daysUntilExpiration } from "@/lib/authorization-display";
import type { DashboardMetric, ExpirationRisk } from "@/types/dashboard";
import type {
  PaDocumentItem,
  PaQueueStatus,
  PriorAuthorizationCase,
} from "@/types/prior-authorization";
import {
  PA_EXPIRATION_ALERTS,
  PA_FOLLOW_UP_DAYS,
  PA_LOW_UNITS_THRESHOLD,
} from "@/types/prior-authorization";

/**
 * DEVELOPMENT DATA ONLY — NO REAL PHI
 *
 * Fictional prior authorization cases for the ShiftMesh Auth prototype.
 * Identifiers use DEMO- / PA- prefixes and must never be replaced with real PHI.
 */

function psychDocs(overrides: Record<string, PaDocumentItem["status"]> = {}): PaDocumentItem[] {
  const items: PaDocumentItem[] = [
    { id: "order", name: "Provider order / referral", status: "Complete" },
    { id: "dx", name: "Diagnosis information (demo)", status: "Complete" },
    { id: "eval", name: "Clinical evaluation", status: "Complete" },
    { id: "plan", name: "Treatment plan", status: "Complete" },
    { id: "meds", name: "Medication history", status: "Complete" },
    { id: "prior-tx", name: "Previous treatment information", status: "Complete" },
    { id: "notes", name: "Relevant clinical notes (operational copy only)", status: "Complete" },
    { id: "form", name: "Payer-specific form", status: "Complete" },
    { id: "other", name: "Other payer-requested documentation", status: "Not Required" },
  ];
  return items.map((item) =>
    overrides[item.id] ? { ...item, status: overrides[item.id] } : item,
  );
}

function tmsDocs(overrides: Record<string, PaDocumentItem["status"]> = {}): PaDocumentItem[] {
  return psychDocs({
    meds: "Complete",
    "prior-tx": "Complete",
    ...overrides,
  });
}

function requiredCompleteCount(docs: PaDocumentItem[]) {
  const required = docs.filter((item) => item.status !== "Not Required");
  const complete = required.filter((item) => item.status === "Complete");
  return { complete: complete.length, required: required.length };
}

export function documentationCompleteness(docs: PaDocumentItem[]) {
  return requiredCompleteCount(docs);
}

export function remainingUnits(authorized: number, used: number) {
  return authorized - used;
}

export function isLowUnits(remaining: number, authorized: number) {
  return authorized > 0 && remaining <= PA_LOW_UNITS_THRESHOLD;
}

export function expirationAlert(expirationDate: string): ExpirationRisk | "none" {
  const days = daysUntilExpiration(expirationDate);
  if (days === null) {
    return "none";
  }
  if (days < 0) {
    return "critical";
  }
  if (days <= PA_EXPIRATION_ALERTS.urgentDays) {
    return "urgent";
  }
  if (days <= PA_EXPIRATION_ALERTS.highDays) {
    return "high";
  }
  if (days <= PA_EXPIRATION_ALERTS.upcomingDays) {
    return "upcoming";
  }
  return "none";
}

export const priorAuthorizationCases: PriorAuthorizationCase[] = [
  {
    id: "PA-1002",
    patientId: "SM-1002",
    service: "Outpatient psychiatry",
    queueStatus: "Documentation Required",
    currentStage: 2,
    blockedStage: 4,
    priority: "high",
    owner: "Alex Morgan",
    dueDate: "Today",
    lastUpdatedLabel: "Today",
    requirement: {
      required: "YES",
      evidenceSource: "Aetna Demo medical policy (simulation)",
      verificationDate: "Oct 5, 2026",
      verifiedBy: "Jordan Lee",
      payerReference: "DEMO-REF-1002-PA",
    },
    documents: psychDocs({ notes: "Missing", form: "Missing" }),
    review: {
      status: "Not started",
      reviewedBy: "—",
      reviewDate: "—",
      reviewNotes: "Human review cannot start until required documentation is complete.",
    },
    submission: {
      submitted: false,
      submissionDate: "—",
      submissionMethod: "—",
      payer: "Aetna Demo Plan",
      confirmationNumber: "—",
      submittedBy: "—",
      followUpDue: "—",
    },
    followUp: {
      lastFollowUp: "Oct 6, 2026",
      nextFollowUpDue: "—",
      overdue: false,
      payerRepresentative: "N/A — not submitted",
      referenceNumber: "DEMO-REQ-8821",
      notes: "Payer simulation listed missing clinical notes and payer form before intake.",
      additionalInformationRequested: false,
      additionalInformationDetail: "—",
    },
    decision: {
      kind: "None",
      decisionDate: "—",
      authorizationNumber: "Not issued",
      approvedService: "—",
      effectiveDate: "—",
      expirationDate: "—",
      requestedUnits: 24,
      approvedUnits: 0,
      payerReference: "DEMO-REQ-8821",
      denialReasonCategory: "—",
      denialExplanation: "—",
      appealRecommendedForReview: false,
    },
    utilization: {
      authorizedUnits: 0,
      usedUnits: 0,
      remainingUnits: 0,
      lowUnits: false,
    },
    expirationDate: "—",
    expirationAlert: "none",
    reauthorization: {
      needed: false,
      reason: "No authorization on file yet.",
      historicalAuthorizationNumber: "—",
    },
    submissionBlocked: true,
    nextAction: {
      summary: "Obtain clinical notes and the Aetna Demo payer form. Submission is blocked.",
      priority: "high",
      owner: "Alex Morgan",
      dueDate: "Today",
      lastPayerFollowUp: "Oct 6, 2026",
    },
  },
  {
    id: "PA-1009",
    patientId: "SM-1009",
    service: "Outpatient psychiatry",
    queueStatus: "Ready for Submission",
    currentStage: 4,
    priority: "normal",
    owner: "Jordan Lee",
    dueDate: "Oct 8, 2026",
    lastUpdatedLabel: "Today",
    requirement: {
      required: "YES",
      evidenceSource: "Aetna Demo medical policy (simulation)",
      verificationDate: "Oct 4, 2026",
      verifiedBy: "Jordan Lee",
      payerReference: "DEMO-REF-1009-PA",
    },
    documents: psychDocs(),
    review: {
      status: "Complete",
      reviewedBy: "Jordan Lee",
      reviewDate: "Oct 6, 2026",
      reviewNotes:
        "Human review complete. Packet is internally consistent. Ready for submission is a staff decision, not automatic because documents exist.",
    },
    submission: {
      submitted: false,
      submissionDate: "—",
      submissionMethod: "Payer portal (not sent)",
      payer: "Aetna Demo Plan",
      confirmationNumber: "—",
      submittedBy: "—",
      followUpDue: "—",
    },
    followUp: {
      lastFollowUp: "Not submitted",
      nextFollowUpDue: "—",
      overdue: false,
      payerRepresentative: "—",
      referenceNumber: "DEMO-PKT-1009",
      notes: "No payer follow-up until submission.",
      additionalInformationRequested: false,
      additionalInformationDetail: "—",
    },
    decision: {
      kind: "None",
      decisionDate: "—",
      authorizationNumber: "Not issued",
      approvedService: "—",
      effectiveDate: "—",
      expirationDate: "—",
      requestedUnits: 12,
      approvedUnits: 0,
      payerReference: "DEMO-PKT-1009",
      denialReasonCategory: "—",
      denialExplanation: "—",
      appealRecommendedForReview: false,
    },
    utilization: {
      authorizedUnits: 0,
      usedUnits: 0,
      remainingUnits: 0,
      lowUnits: false,
    },
    expirationDate: "—",
    expirationAlert: "none",
    reauthorization: {
      needed: false,
      reason: "No authorization on file yet.",
      historicalAuthorizationNumber: "—",
    },
    submissionBlocked: false,
    nextAction: {
      summary: "Submit the psychiatry prior authorization packet.",
      priority: "normal",
      owner: "Jordan Lee",
      dueDate: "Oct 8, 2026",
    },
  },
  {
    id: "PA-1004",
    patientId: "SM-1004",
    service: "SUD intensive outpatient",
    queueStatus: "Payer Review",
    currentStage: 5,
    priority: "critical",
    owner: "Taylor Smith",
    dueDate: "Overdue",
    lastUpdatedLabel: "Yesterday",
    requirement: {
      required: "YES",
      evidenceSource: "Cigna Demo behavioral health policy (simulation)",
      verificationDate: "Sep 28, 2026",
      verifiedBy: "Taylor Smith",
      payerReference: "DEMO-REF-1004-PA",
    },
    documents: psychDocs({ meds: "Not Required" }),
    review: {
      status: "Complete",
      reviewedBy: "Taylor Smith",
      reviewDate: "Sep 29, 2026",
      reviewNotes: "Staff reviewed packet before portal submission.",
    },
    submission: {
      submitted: true,
      submissionDate: "Sep 29, 2026",
      submissionMethod: "Payer portal",
      payer: "Cigna Demo Plan",
      confirmationNumber: "DEMO-CONF-1004",
      submittedBy: "Taylor Smith",
      followUpDue: "Oct 2, 2026",
    },
    followUp: {
      lastFollowUp: "Sep 30, 2026",
      nextFollowUpDue: "Oct 2, 2026",
      overdue: true,
      payerRepresentative: "Riley Chen (demo)",
      referenceNumber: "CG-REF-DEMO-902",
      notes: `Initial follow-up rule (configurable): ${PA_FOLLOW_UP_DAYS} days after submission. Last contact Sep 30. Follow-up is overdue.`,
      additionalInformationRequested: false,
      additionalInformationDetail: "—",
    },
    decision: {
      kind: "None",
      decisionDate: "—",
      authorizationNumber: "Pending",
      approvedService: "—",
      effectiveDate: "Pending",
      expirationDate: "Pending",
      requestedUnits: 20,
      approvedUnits: 0,
      payerReference: "CG-REF-DEMO-902",
      denialReasonCategory: "—",
      denialExplanation: "—",
      appealRecommendedForReview: false,
    },
    utilization: {
      authorizedUnits: 0,
      usedUnits: 0,
      remainingUnits: 0,
      lowUnits: false,
    },
    expirationDate: "Pending",
    expirationAlert: "none",
    reauthorization: {
      needed: false,
      reason: "Awaiting payer determination.",
      historicalAuthorizationNumber: "—",
    },
    submissionBlocked: false,
    nextAction: {
      summary: "Payer follow-up overdue. Confirm submission status with Cigna Demo Plan.",
      priority: "critical",
      owner: "Taylor Smith",
      dueDate: "Overdue",
      lastPayerFollowUp: "Sep 30, 2026",
    },
  },
  {
    id: "PA-1008",
    patientId: "SM-1008",
    service: "TMS",
    queueStatus: "Additional Information Requested",
    currentStage: 5,
    blockedStage: 6,
    priority: "high",
    owner: "Alex Morgan",
    dueDate: "Today",
    lastUpdatedLabel: "Today",
    requirement: {
      required: "YES",
      evidenceSource: "BlueCross Demo TMS policy (simulation)",
      verificationDate: "Oct 2, 2026",
      verifiedBy: "Jordan Lee",
      payerReference: "DEMO-REF-1008-PA",
    },
    documents: tmsDocs({ form: "Missing", other: "Missing" }),
    review: {
      status: "Complete",
      reviewedBy: "Alex Morgan",
      reviewDate: "Oct 3, 2026",
      reviewNotes: "Reviewed before first submission. Payer later requested more documentation.",
    },
    submission: {
      submitted: true,
      submissionDate: "Oct 3, 2026",
      submissionMethod: "Payer portal",
      payer: "BlueCross Demo Plan",
      confirmationNumber: "DEMO-CONF-1008",
      submittedBy: "Alex Morgan",
      followUpDue: "Oct 6, 2026",
    },
    followUp: {
      lastFollowUp: "Oct 6, 2026",
      nextFollowUpDue: "Oct 6, 2026",
      overdue: false,
      payerRepresentative: "Morgan Ellis (demo)",
      referenceNumber: "BC-REF-DEMO-774",
      notes: "Payer requested additional TMS medical-necessity detail. Case is not progressing until that packet is sent.",
      additionalInformationRequested: true,
      additionalInformationDetail:
        "Updated medical-necessity narrative and payer TMS addendum (demo).",
    },
    decision: {
      kind: "None",
      decisionDate: "—",
      authorizationNumber: "Pending",
      approvedService: "—",
      effectiveDate: "Pending",
      expirationDate: "Pending",
      requestedUnits: 36,
      approvedUnits: 0,
      payerReference: "BC-REF-DEMO-774",
      denialReasonCategory: "—",
      denialExplanation: "—",
      appealRecommendedForReview: false,
    },
    utilization: {
      authorizedUnits: 0,
      usedUnits: 0,
      remainingUnits: 0,
      lowUnits: false,
    },
    expirationDate: "Pending",
    expirationAlert: "none",
    reauthorization: {
      needed: false,
      reason: "Awaiting additional information response.",
      historicalAuthorizationNumber: "—",
    },
    submissionBlocked: false,
    nextAction: {
      summary: "Send additional TMS documentation requested by the payer.",
      priority: "high",
      owner: "Alex Morgan",
      dueDate: "Today",
      lastPayerFollowUp: "Oct 6, 2026",
    },
  },
  {
    id: "PA-1010",
    patientId: "SM-1010",
    service: "TMS",
    queueStatus: "Approved",
    currentStage: 7,
    priority: "normal",
    owner: "Jordan Lee",
    dueDate: "Nov 20, 2026",
    lastUpdatedLabel: "Yesterday",
    requirement: {
      required: "YES",
      evidenceSource: "United Demo Health TMS policy (simulation)",
      verificationDate: "Aug 20, 2026",
      verifiedBy: "Alex Morgan",
      payerReference: "DEMO-REF-1010-PA",
    },
    documents: tmsDocs(),
    review: {
      status: "Complete",
      reviewedBy: "Alex Morgan",
      reviewDate: "Aug 20, 2026",
      reviewNotes: "Human review completed prior to August submission.",
    },
    submission: {
      submitted: true,
      submissionDate: "Aug 20, 2026",
      submissionMethod: "Electronic",
      payer: "United Demo Health",
      confirmationNumber: "DEMO-CONF-1010",
      submittedBy: "Alex Morgan",
      followUpDue: "Aug 23, 2026",
    },
    followUp: {
      lastFollowUp: "Sep 15, 2026",
      nextFollowUpDue: "Not required",
      overdue: false,
      payerRepresentative: "Casey Nguyen (demo)",
      referenceNumber: "UH-REF-DEMO-118",
      notes: "Determination received. Routine utilization monitoring only.",
      additionalInformationRequested: false,
      additionalInformationDetail: "—",
    },
    decision: {
      kind: "Approved",
      decisionDate: "Aug 21, 2026",
      authorizationNumber: "DEMO-AUTH-1010",
      approvedService: "TMS",
      effectiveDate: "Aug 22, 2026",
      expirationDate: "Nov 20, 2026",
      requestedUnits: 36,
      approvedUnits: 36,
      payerReference: "UH-REF-DEMO-118",
      denialReasonCategory: "—",
      denialExplanation: "—",
      appealRecommendedForReview: false,
    },
    utilization: {
      authorizedUnits: 36,
      usedUnits: 18,
      remainingUnits: remainingUnits(36, 18),
      lowUnits: isLowUnits(18, 36),
    },
    expirationDate: "Nov 20, 2026",
    expirationAlert: expirationAlert("Nov 20, 2026"),
    reauthorization: {
      needed: false,
      reason: "Remaining units and expiration are within monitoring range.",
      historicalAuthorizationNumber: "DEMO-AUTH-1010",
    },
    submissionBlocked: false,
    nextAction: {
      summary: "Track TMS utilization. No staff exception required today.",
      priority: "normal",
      owner: "Jordan Lee",
      dueDate: "Nov 20, 2026",
      lastPayerFollowUp: "Sep 15, 2026",
    },
  },
  {
    id: "PA-1011",
    patientId: "SM-1011",
    service: "Outpatient psychiatry",
    queueStatus: "Partial Approval",
    currentStage: 6,
    priority: "normal",
    owner: "Taylor Smith",
    dueDate: "Oct 17, 2026",
    lastUpdatedLabel: "Yesterday",
    requirement: {
      required: "YES",
      evidenceSource: "Cigna Demo psychiatry policy (simulation)",
      verificationDate: "Sep 10, 2026",
      verifiedBy: "Taylor Smith",
      payerReference: "DEMO-REF-1011-PA",
    },
    documents: psychDocs(),
    review: {
      status: "Complete",
      reviewedBy: "Taylor Smith",
      reviewDate: "Sep 10, 2026",
      reviewNotes: "Reviewed before submission. Partial determination now requires human review.",
    },
    submission: {
      submitted: true,
      submissionDate: "Sep 10, 2026",
      submissionMethod: "Phone + portal confirmation",
      payer: "Cigna Demo Plan",
      confirmationNumber: "DEMO-CONF-1011",
      submittedBy: "Taylor Smith",
      followUpDue: "Sep 13, 2026",
    },
    followUp: {
      lastFollowUp: "Sep 12, 2026",
      nextFollowUpDue: "Oct 17, 2026",
      overdue: false,
      payerRepresentative: "Drew Patel (demo)",
      referenceNumber: "CG-REF-DEMO-331",
      notes: "Partial approval is not a full approval. Staff must review requested vs approved units.",
      additionalInformationRequested: false,
      additionalInformationDetail: "—",
    },
    decision: {
      kind: "Partial Approval",
      decisionDate: "Sep 12, 2026",
      authorizationNumber: "DEMO-AUTH-1011",
      approvedService: "Outpatient psychiatry (partial)",
      effectiveDate: "Sep 12, 2026",
      expirationDate: "Oct 24, 2026",
      requestedUnits: 16,
      approvedUnits: 8,
      payerReference: "CG-REF-DEMO-331",
      denialReasonCategory: "—",
      denialExplanation: "—",
      appealRecommendedForReview: true,
    },
    utilization: {
      authorizedUnits: 8,
      usedUnits: 3,
      remainingUnits: remainingUnits(8, 3),
      lowUnits: isLowUnits(5, 8),
    },
    expirationDate: "Oct 24, 2026",
    expirationAlert: expirationAlert("Oct 24, 2026"),
    reauthorization: {
      needed: false,
      reason: "Partial approval is in effect. Extension is a separate human review.",
      historicalAuthorizationNumber: "DEMO-AUTH-1011",
    },
    submissionBlocked: false,
    nextAction: {
      summary:
        "Human review: 8 of 16 requested psychiatry units were approved. Confirm whether an extension is needed.",
      priority: "normal",
      owner: "Taylor Smith",
      dueDate: "Oct 17, 2026",
      lastPayerFollowUp: "Sep 12, 2026",
    },
  },
  {
    id: "PA-1005",
    patientId: "SM-1005",
    service: "Partial hospitalization",
    queueStatus: "Denied",
    currentStage: 6,
    blockedStage: 7,
    priority: "critical",
    owner: "Alex Morgan",
    dueDate: "Today",
    lastUpdatedLabel: "Today",
    requirement: {
      required: "YES",
      evidenceSource: "HealthNet Demo PHP policy (simulation)",
      verificationDate: "Oct 1, 2026",
      verifiedBy: "Alex Morgan",
      payerReference: "DEMO-REF-1005-PA",
    },
    documents: psychDocs({ notes: "Complete" }),
    review: {
      status: "Complete",
      reviewedBy: "Alex Morgan",
      reviewDate: "Sep 24, 2026",
      reviewNotes: "Reviewed before submission. Denial now requires staff determination of next step.",
    },
    submission: {
      submitted: true,
      submissionDate: "Sep 24, 2026",
      submissionMethod: "Payer portal",
      payer: "HealthNet Demo Plan",
      confirmationNumber: "DEMO-CONF-1005",
      submittedBy: "Alex Morgan",
      followUpDue: "Sep 27, 2026",
    },
    followUp: {
      lastFollowUp: "Oct 5, 2026",
      nextFollowUpDue: "Today",
      overdue: false,
      payerRepresentative: "Sam Rivera (demo)",
      referenceNumber: "HN-REF-DEMO-228",
      notes: "Denial received. Appeal is not created or submitted automatically.",
      additionalInformationRequested: false,
      additionalInformationDetail: "—",
    },
    decision: {
      kind: "Denied",
      decisionDate: "Oct 5, 2026",
      authorizationNumber: "DEMO-AUTH-1005",
      approvedService: "—",
      effectiveDate: "—",
      expirationDate: "—",
      requestedUnits: 20,
      approvedUnits: 0,
      payerReference: "HN-REF-DEMO-228",
      denialReasonCategory: "Medical necessity not established (demo category)",
      denialExplanation:
        "Demo payer letter: PHP not authorized at requested intensity. This is operational text only — not a clinical determination by ShiftMesh Auth.",
      appealRecommendedForReview: true,
    },
    utilization: {
      authorizedUnits: 0,
      usedUnits: 0,
      remainingUnits: 0,
      lowUnits: false,
    },
    expirationDate: "—",
    expirationAlert: "none",
    reauthorization: {
      needed: false,
      reason: "No approved authorization to reauthorize.",
      historicalAuthorizationNumber: "DEMO-AUTH-1005",
    },
    submissionBlocked: false,
    nextAction: {
      summary:
        "Review denial. Recommend appeal for human review only — do not submit an appeal from this screen.",
      priority: "critical",
      owner: "Alex Morgan",
      dueDate: "Today",
      lastPayerFollowUp: "Oct 5, 2026",
    },
  },
  {
    id: "PA-1003",
    patientId: "SM-1003",
    service: "Intensive outpatient program",
    queueStatus: "Expiring Soon",
    currentStage: 8,
    priority: "urgent",
    owner: "Jordan Lee",
    dueDate: "Oct 9, 2026",
    lastUpdatedLabel: "Today",
    requirement: {
      required: "YES",
      evidenceSource: "United Demo Health IOP policy (simulation)",
      verificationDate: "Aug 4, 2026",
      verifiedBy: "Taylor Smith",
      payerReference: "DEMO-REF-1003-PA",
    },
    documents: psychDocs(),
    review: {
      status: "Complete",
      reviewedBy: "Jordan Lee",
      reviewDate: "Aug 5, 2026",
      reviewNotes: "Original packet reviewed before August submission.",
    },
    submission: {
      submitted: true,
      submissionDate: "Aug 5, 2026",
      submissionMethod: "Payer portal",
      payer: "United Demo Health",
      confirmationNumber: "DEMO-CONF-1003",
      submittedBy: "Jordan Lee",
      followUpDue: "Aug 8, 2026",
    },
    followUp: {
      lastFollowUp: "Oct 3, 2026",
      nextFollowUpDue: "Oct 9, 2026",
      overdue: false,
      payerRepresentative: "Jamie Brooks (demo)",
      referenceNumber: "UH-REF-DEMO-441",
      notes: "Authorization is in effect. Expiration alert is operational, not clinical.",
      additionalInformationRequested: false,
      additionalInformationDetail: "—",
    },
    decision: {
      kind: "Approved",
      decisionDate: "Aug 8, 2026",
      authorizationNumber: "DEMO-AUTH-1003",
      approvedService: "Intensive outpatient program",
      effectiveDate: "Aug 11, 2026",
      expirationDate: "Oct 9, 2026",
      requestedUnits: 36,
      approvedUnits: 36,
      payerReference: "UH-REF-DEMO-441",
      denialReasonCategory: "—",
      denialExplanation: "—",
      appealRecommendedForReview: false,
    },
    utilization: {
      authorizedUnits: 36,
      usedUnits: 24,
      remainingUnits: remainingUnits(36, 24),
      lowUnits: isLowUnits(12, 36),
    },
    expirationDate: "Oct 9, 2026",
    expirationAlert: expirationAlert("Oct 9, 2026"),
    reauthorization: {
      needed: true,
      reason: "Expires in 3 days. Begin reauthorization review without overwriting DEMO-AUTH-1003.",
      historicalAuthorizationNumber: "DEMO-AUTH-1003",
    },
    submissionBlocked: false,
    nextAction: {
      summary: "Authorization expires in 3 days. Begin reauthorization review.",
      priority: "urgent",
      owner: "Jordan Lee",
      dueDate: "Oct 9, 2026",
      lastPayerFollowUp: "Oct 3, 2026",
    },
  },
  {
    id: "PA-1006",
    patientId: "SM-1006",
    service: "Partial hospitalization",
    queueStatus: "Reauthorization Needed",
    currentStage: 8,
    priority: "critical",
    owner: "Taylor Smith",
    dueDate: "Overdue",
    lastUpdatedLabel: "Yesterday",
    requirement: {
      required: "YES",
      evidenceSource: "Magellan Demo PHP policy (simulation)",
      verificationDate: "Sep 18, 2026",
      verifiedBy: "Taylor Smith",
      payerReference: "DEMO-REF-1006-PA",
    },
    documents: psychDocs(),
    review: {
      status: "Complete",
      reviewedBy: "Taylor Smith",
      reviewDate: "Sep 19, 2026",
      reviewNotes: "Original PHP authorization was reviewed and approved. This record is historical.",
    },
    submission: {
      submitted: true,
      submissionDate: "Sep 19, 2026",
      submissionMethod: "Electronic",
      payer: "Magellan Demo Plan",
      confirmationNumber: "DEMO-CONF-1006",
      submittedBy: "Taylor Smith",
      followUpDue: "Sep 22, 2026",
    },
    followUp: {
      lastFollowUp: "Oct 4, 2026",
      nextFollowUpDue: "Overdue",
      overdue: true,
      payerRepresentative: "Chris Alvarez (demo)",
      referenceNumber: "MG-REF-DEMO-019",
      notes: "Authorization expired. Historical number DEMO-AUTH-1006 must be preserved.",
      additionalInformationRequested: false,
      additionalInformationDetail: "—",
    },
    decision: {
      kind: "Approved",
      decisionDate: "Sep 19, 2026",
      authorizationNumber: "DEMO-AUTH-1006",
      approvedService: "Partial hospitalization",
      effectiveDate: "Sep 20, 2026",
      expirationDate: "Oct 4, 2026",
      requestedUnits: 15,
      approvedUnits: 15,
      payerReference: "MG-REF-DEMO-019",
      denialReasonCategory: "—",
      denialExplanation: "—",
      appealRecommendedForReview: false,
    },
    utilization: {
      authorizedUnits: 15,
      usedUnits: 15,
      remainingUnits: remainingUnits(15, 15),
      lowUnits: isLowUnits(0, 15),
    },
    expirationDate: "Oct 4, 2026",
    expirationAlert: expirationAlert("Oct 4, 2026"),
    reauthorization: {
      needed: true,
      reason: "Expired. Create a NEW reauthorization case. Do not overwrite DEMO-AUTH-1006.",
      historicalAuthorizationNumber: "DEMO-AUTH-1006",
    },
    submissionBlocked: false,
    nextAction: {
      summary: "Authorization expired. Begin reauthorization review if PHP continues.",
      priority: "critical",
      owner: "Taylor Smith",
      dueDate: "Overdue",
      lastPayerFollowUp: "Oct 4, 2026",
    },
  },
];

priorAuthorizationCases.push({
  id: "PA-1013",
  patientId: "SM-1013",
  service: "Intensive outpatient program",
  queueStatus: "Approved",
  currentStage: 8,
  priority: "high",
  owner: "Jordan Lee",
  dueDate: "Oct 10, 2026",
  lastUpdatedLabel: "Today",
  requirement: {
    required: "YES",
    evidenceSource: "Humana Demo IOP policy (simulation)",
    verificationDate: "Jul 8, 2026",
    verifiedBy: "Jordan Lee",
    payerReference: "DEMO-REF-1013-PA",
  },
  documents: psychDocs(),
  review: {
    status: "Complete",
    reviewedBy: "Jordan Lee",
    reviewDate: "Jul 9, 2026",
    reviewNotes: "Human review completed before July submission.",
  },
  submission: {
    submitted: true,
    submissionDate: "Jul 9, 2026",
    submissionMethod: "Payer portal",
    payer: "Humana Demo Plan",
    confirmationNumber: "DEMO-CONF-1013",
    submittedBy: "Jordan Lee",
    followUpDue: "Jul 12, 2026",
  },
  followUp: {
    lastFollowUp: "Oct 1, 2026",
    nextFollowUpDue: "Oct 10, 2026",
    overdue: false,
    payerRepresentative: "Avery Quinn (demo)",
    referenceNumber: "HU-REF-DEMO-613",
    notes: `Low-units alert (configurable): remaining units ≤ ${PA_LOW_UNITS_THRESHOLD}. Units are operational counts, not clinical necessity.`,
    additionalInformationRequested: false,
    additionalInformationDetail: "—",
  },
  decision: {
    kind: "Approved",
    decisionDate: "Jul 9, 2026",
    authorizationNumber: "DEMO-AUTH-1013",
    approvedService: "Intensive outpatient program",
    effectiveDate: "Jul 10, 2026",
    expirationDate: "Dec 15, 2026",
    requestedUnits: 12,
    approvedUnits: 12,
    payerReference: "HU-REF-DEMO-613",
    denialReasonCategory: "—",
    denialExplanation: "—",
    appealRecommendedForReview: false,
  },
  utilization: {
    authorizedUnits: 12,
    usedUnits: 9,
    remainingUnits: remainingUnits(12, 9),
    lowUnits: true,
  },
  expirationDate: "Dec 15, 2026",
  expirationAlert: expirationAlert("Dec 15, 2026"),
  reauthorization: {
    needed: true,
    reason: "Remaining units ≤ 3. Begin reauthorization review without overwriting DEMO-AUTH-1013.",
    historicalAuthorizationNumber: "DEMO-AUTH-1013",
  },
  submissionBlocked: false,
  nextAction: {
    summary: "Low units remaining (3). Begin reauthorization review.",
    priority: "high",
    owner: "Jordan Lee",
    dueDate: "Oct 10, 2026",
    lastPayerFollowUp: "Oct 1, 2026",
  },
});

export const paRosterMetrics: DashboardMetric[] = [
  {
    id: "pa-docs",
    label: "Documentation Required",
    value: "12",
    supportingText: "Missing required packet items",
    tone: "warning",
  },
  {
    id: "pa-ready",
    label: "Ready to Submit",
    value: "8",
    supportingText: "Human review complete",
    tone: "attention",
  },
  {
    id: "pa-submitted",
    label: "Submitted / Pending",
    value: "27",
    supportingText: "9 awaiting payer response",
    tone: "attention",
  },
  {
    id: "pa-info",
    label: "Additional Information Requested",
    value: "9",
    supportingText: "Payer returned the case",
    tone: "warning",
  },
  {
    id: "pa-approved",
    label: "Approved",
    value: "43",
    supportingText: "This month (demo census)",
    tone: "positive",
  },
  {
    id: "pa-denied",
    label: "Denied",
    value: "6",
    supportingText: "3 require review",
    tone: "negative",
  },
  {
    id: "pa-expiring",
    label: "Expiring Soon",
    value: "14",
    supportingText: "Within 14 days",
    tone: "warning",
  },
];

export function getPaCase(id: string) {
  return priorAuthorizationCases.find((record) => record.id === id);
}

export function getPaCaseForPatient(patientId: string) {
  const preferred = priorAuthorizationCases.find(
    (record) => record.patientId === patientId && record.id === `PA-${patientId.replace("SM-", "")}`,
  );
  return preferred ?? priorAuthorizationCases.find((record) => record.patientId === patientId);
}

export function getPaWorkspace(id: string) {
  const authorization = getPaCase(id);
  if (!authorization) {
    return null;
  }
  const patient = getPatientById(authorization.patientId);
  if (!patient) {
    return null;
  }
  return { patient, authorization };
}

export function listPaQueue(query?: string) {
  const normalized = query?.trim().toLowerCase();
  const rows = priorAuthorizationCases
    .map((authorization) => {
      const patient = getPatientById(authorization.patientId);
      if (!patient) {
        return null;
      }
      return { patient, authorization };
    })
    .filter((row) => row !== null);

  if (!normalized) {
    return rows;
  }

  return rows.filter(({ patient, authorization }) => {
    const haystack = [
      patient.displayName,
      patient.id,
      patient.program,
      patient.insurance.primaryPayer,
      authorization.id,
      authorization.service,
      authorization.queueStatus,
      authorization.decision.authorizationNumber,
      authorization.nextAction.summary,
      authorization.owner,
    ]
      .join(" ")
      .toLowerCase();
    return haystack.includes(normalized);
  });
}

export function listPaIds() {
  return priorAuthorizationCases.map((record) => record.id);
}

export function paStageState(
  stageId: PriorAuthorizationCase["currentStage"],
  record: PriorAuthorizationCase,
): "complete" | "current" | "upcoming" | "blocked" {
  if (record.blockedStage === stageId) {
    return "blocked";
  }
  if (stageId === record.currentStage) {
    return "current";
  }
  if (stageId < record.currentStage) {
    return "complete";
  }
  return "upcoming";
}

export function queueStatusTone(status: PaQueueStatus) {
  if (status === "Approved") {
    return "positive" as const;
  }
  if (status === "Denied" || status === "Expired") {
    return "negative" as const;
  }
  if (
    status === "Documentation Required" ||
    status === "Additional Information Requested" ||
    status === "Expiring Soon" ||
    status === "Reauthorization Needed"
  ) {
    return "warning" as const;
  }
  if (status === "Partial Approval" || status === "Submitted" || status === "Payer Review") {
    return "attention" as const;
  }
  return "neutral" as const;
}
