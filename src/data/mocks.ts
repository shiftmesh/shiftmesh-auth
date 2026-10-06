import type { ActionQueueItem } from "@/types/action-queue";
import type { Vob } from "@/types/vob";
import { patients } from "@/data/patients";
import { priorAuthorizationCases } from "@/data/prior-authorizations";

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

export const mockActionQueue: ActionQueueItem[] = [];
