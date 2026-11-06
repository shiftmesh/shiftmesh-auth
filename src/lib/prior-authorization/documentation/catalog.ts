import type { DocumentationRule, DocumentationRuleAdapter } from "./types";

/** Fictional documentation checklists. Not an EHR extract and not a live payer file. */
export const SIMULATED_DOCUMENTATION_ADAPTER_ID = "simulated-documentation-rules";

const items = (...itemCodes: string[]) => itemCodes.map((itemCode) => ({ itemCode }));

export const SIMULATED_DOCUMENTATION_RULES: readonly DocumentationRule[] = [
  {
    id: "FD-MM-2026",
    version: "2026.1",
    serviceName: "Medication management",
    procedureCode: null,
    effectiveOn: "2026-01-01",
    expiresOn: null,
    requiredItems: items("clinical_evaluation", "diagnosis", "medication_list"),
    evidenceReference: "FD-EV-MM-2026",
  },
  {
    id: "FD-PSY-2026",
    version: "2026.1",
    serviceName: "Psychological testing",
    procedureCode: null,
    effectiveOn: "2026-01-01",
    expiresOn: null,
    requiredItems: items("clinical_evaluation", "diagnosis", "testing_protocol"),
    evidenceReference: "FD-EV-PSY-2026",
  },
  {
    id: "FD-TMS-2026",
    version: "2026.1",
    serviceName: "TMS",
    procedureCode: null,
    effectiveOn: "2026-01-01",
    expiresOn: null,
    requiredItems: items(
      "clinical_evaluation",
      "diagnosis",
      "treatment_history",
      "medication_trial",
    ),
    evidenceReference: "FD-EV-TMS-2026",
  },
  {
    id: "FD-SPRAVATO-2026",
    version: "2026.1",
    serviceName: "Spravato",
    procedureCode: null,
    effectiveOn: "2026-01-01",
    expiresOn: null,
    requiredItems: items(
      "clinical_evaluation",
      "diagnosis",
      "medication_trial",
      "treatment_history",
    ),
    evidenceReference: "FD-EV-SPRAVATO-2026",
  },
  {
    id: "FD-THERAPY-2025",
    version: "2025.4",
    serviceName: "Psychotherapy",
    procedureCode: null,
    effectiveOn: "2025-01-01",
    expiresOn: "2025-12-31",
    requiredItems: items("clinical_evaluation", "diagnosis"),
    evidenceReference: "FD-EV-THERAPY-2025",
  },
  {
    id: "FD-THERAPY-2026",
    version: "2026.1",
    serviceName: "Psychotherapy",
    procedureCode: null,
    effectiveOn: "2026-01-01",
    expiresOn: null,
    requiredItems: items("clinical_evaluation", "diagnosis", "treatment_history"),
    evidenceReference: "FD-EV-THERAPY-2026",
  },
];

export const simulatedDocumentationAdapter: DocumentationRuleAdapter = {
  id: SIMULATED_DOCUMENTATION_ADAPTER_ID,
  listRules: () => SIMULATED_DOCUMENTATION_RULES,
};
