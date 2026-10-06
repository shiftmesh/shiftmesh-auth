export type ActionQueueItemType = "vob" | "prior_authorization";

export type ActionQueuePriority = "low" | "medium" | "high";

export type ActionQueueItemId = string;

/**
 * Work-queue item for staff follow-up (fictional data only).
 */
export type ActionQueueItem = {
  id: ActionQueueItemId;
  type: ActionQueueItemType;
  relatedRecordId: string;
  summary: string;
  priority: ActionQueuePriority;
};
