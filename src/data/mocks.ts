import { staffActions } from "@/data/action-queue";
import { patients } from "@/data/patients";
import { priorAuthorizationCases } from "@/data/prior-authorizations";
import type { Vob } from "@/types/vob";

/** Roster source of truth is `patients.ts`. Fictional data only. */
export const mockPatients = patients;

export const mockVobs: Vob[] = [];

export const mockPriorAuthorizations = priorAuthorizationCases.map((record) => ({
  id: record.id,
  patientId: record.patientId,
  payerName: record.submission.payer,
  serviceDescription: record.service,
  status:
    record.queueStatus === "Denied"
      ? ("denied" as const)
      : record.queueStatus === "Approved"
        ? ("approved" as const)
        : record.queueStatus === "Additional Information Requested"
          ? ("needs_info" as const)
          : record.submission.submitted
            ? ("submitted" as const)
            : ("draft" as const),
}));

export const mockActionQueue = staffActions.map((action) => ({
  id: action.id,
  type:
    action.source === "VOB"
      ? ("vob" as const)
      : ("prior_authorization" as const),
  relatedRecordId: action.source === "VOB" ? action.patientId : action.href.split("/").at(-1) ?? action.id,
  summary: action.nextAction,
  priority:
    action.priority === "normal" ? ("low" as const) : action.priority === "high" ? ("medium" as const) : ("high" as const),
}));
