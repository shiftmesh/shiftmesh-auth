export type EligibilityExceptionItem = {
  vobCaseId: string;
  vobCode: string | null;
  reason: string;
  receivedAt: string;
};

/**
 * Staff queue rows. Only human-review outcomes are shown.
 * A retryable timeout stays hidden until the retry limit records human review.
 */
export function mapEligibilityExceptionRows(
  rows: unknown,
  caseCodes: ReadonlyMap<string, string>,
): EligibilityExceptionItem[] | null {
  if (!Array.isArray(rows)) {
    return null;
  }
  const items: EligibilityExceptionItem[] = [];
  for (const row of rows) {
    if (!row || typeof row !== "object") {
      return null;
    }
    const record = row as Record<string, unknown>;
    if (record.outcome !== "human_review") {
      continue;
    }
    if (
      typeof record.vob_case_id !== "string" ||
      typeof record.reason !== "string" ||
      record.reason.trim().length === 0 ||
      typeof record.received_at !== "string"
    ) {
      return null;
    }
    items.push({
      vobCaseId: record.vob_case_id,
      vobCode: caseCodes.get(record.vob_case_id) ?? null,
      reason: record.reason,
      receivedAt: record.received_at,
    });
  }
  return items;
}
