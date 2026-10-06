import type { ActionPriority } from "@/types/dashboard";
import type {
  NextRequiredAction,
  PatientAuthorizationSummary,
} from "@/types/patient";

/** Prototype "today" aligned with fictional roster dates. */
const REFERENCE_DATE = new Date("2026-10-06T12:00:00");

export type AuthRiskLevel = "none" | "watch" | "attention" | "critical";

export function parseOperationalDate(label: string): Date | null {
  if (!label || label === "—" || label === "Pending" || label === "Unknown") {
    return null;
  }
  const parsed = new Date(label);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

export function daysUntilExpiration(expirationLabel: string): number | null {
  const expiration = parseOperationalDate(expirationLabel);
  if (!expiration) {
    return null;
  }
  const ms = expiration.getTime() - REFERENCE_DATE.getTime();
  return Math.round(ms / 86_400_000);
}

export function remainingUnitShare(authorization: PatientAuthorizationSummary) {
  if (authorization.approvedUnits <= 0) {
    return null;
  }
  return authorization.remainingUnits / authorization.approvedUnits;
}

export function authorizationRisk(
  authorization: PatientAuthorizationSummary,
): AuthRiskLevel {
  const days = daysUntilExpiration(authorization.expirationDate);
  const share = remainingUnitShare(authorization);
  const expired = days !== null && days < 0;
  const noUnits = authorization.approvedUnits > 0 && authorization.remainingUnits <= 0;
  const urgentWindow = days !== null && days >= 0 && days <= 3;
  const highWindow = days !== null && days > 3 && days <= 7;
  const watchWindow = days !== null && days > 7 && days <= 14;
  const lowUnits =
    share !== null && authorization.remainingUnits > 0 && share <= 1 / 3;

  if (expired || noUnits) {
    return "critical";
  }
  if (urgentWindow || lowUnits) {
    return "attention";
  }
  if (highWindow || watchWindow) {
    return "watch";
  }
  return "none";
}

export function authorizationRiskNotes(
  authorization: PatientAuthorizationSummary,
): string[] {
  const notes: string[] = [];
  const days = daysUntilExpiration(authorization.expirationDate);
  const share = remainingUnitShare(authorization);

  if (days !== null && days < 0) {
    notes.push("Authorization is expired. Reauthorization may be needed.");
  } else if (days === 0) {
    notes.push("Authorization expires today. Reauthorization may be needed.");
  } else if (days !== null && days <= 3) {
    notes.push(
      `Authorization expires in ${days} day${days === 1 ? "" : "s"}. Reauthorization may be needed.`,
    );
  } else if (days !== null && days <= 7) {
    notes.push("Authorization expires within 7 days.");
  } else if (days !== null && days <= 14) {
    notes.push("Authorization expires within 14 days.");
  }

  if (authorization.approvedUnits > 0 && authorization.remainingUnits <= 0) {
    notes.push("No remaining units.");
  } else if (share !== null && share <= 1 / 3) {
    notes.push("Remaining units are low.");
  }

  return notes;
}

export function nextActionEmphasis(action: NextRequiredAction): ActionPriority | "overdue" {
  if (action.dueDate === "Overdue" || action.priority === "critical") {
    return "critical";
  }
  return action.priority;
}

export const RISK_CARD_CLASS: Record<AuthRiskLevel, string> = {
  none: "border-slate-200",
  watch: "border-slate-200 border-l-4 border-l-amber-400",
  attention: "border-slate-200 border-l-4 border-l-orange-500",
  critical: "border-slate-200 border-l-4 border-l-red-600",
};
