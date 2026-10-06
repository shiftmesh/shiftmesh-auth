import type { ActionPriority } from "@/types/dashboard";

export type ActionQueueItemType = "vob" | "prior_authorization";

export type ActionQueuePriority = "low" | "medium" | "high";

export type ActionQueueItemId = string;

/**
 * Work-queue item for staff follow-up (fictional data only).
 * @deprecated Use StaffAction from the Action Queue workspace model.
 */
export type ActionQueueItem = {
  id: ActionQueueItemId;
  type: ActionQueueItemType;
  relatedRecordId: string;
  summary: string;
  priority: ActionQueuePriority;
};

export type ActionSource = "VOB" | "Prior Authorization";

export type ActionDueKind = "overdue" | "today" | "upcoming" | "later";

export type ActionQueueFilter =
  | "all"
  | "critical"
  | "overdue"
  | "today"
  | "vob"
  | "authorization"
  | "unassigned";

export type ActionQueueScope = "all" | "mine";

/**
 * Unified staff action derived from VOB or Prior Authorization records.
 * DEVELOPMENT DATA ONLY — NO REAL PHI.
 */
export type StaffAction = {
  id: string;
  source: ActionSource;
  patientId: string;
  patientName: string;
  program: string;
  payer: string;
  service: string;
  issue: string;
  nextAction: string;
  owner: string;
  dueDate: string;
  dueKind: ActionDueKind;
  priority: ActionPriority;
  status: string;
  href: string;
};
