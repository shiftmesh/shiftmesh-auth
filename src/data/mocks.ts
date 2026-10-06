import type { ActionQueueItem } from "@/types/action-queue";
import type { PriorAuthorization } from "@/types/prior-authorization";
import type { Vob } from "@/types/vob";
import { patients } from "@/data/patients";

/** Roster source of truth is `patients.ts`. Fictional data only. */
export const mockPatients = patients;

export const mockVobs: Vob[] = [];

export const mockPriorAuthorizations: PriorAuthorization[] = [];

export const mockActionQueue: ActionQueueItem[] = [];
