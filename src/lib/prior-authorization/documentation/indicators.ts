import type { PaDocumentIndicator } from "@/lib/prior-authorization/model";

export function interpretDocumentRows(input: {
  organizationId: string;
  failed: boolean;
  rows: unknown;
}): { ok: true; byCase: Map<string, PaDocumentIndicator[]> } | { ok: false } {
  if (input.failed || !Array.isArray(input.rows)) {
    return { ok: false };
  }
  const byCase = new Map<string, PaDocumentIndicator[]>();
  for (const row of input.rows) {
    const indicator = mapDocumentIndicator(row, input.organizationId);
    if (!indicator) return { ok: false };
    const list = byCase.get(indicator.caseId) ?? [];
    list.push(indicator.item);
    byCase.set(indicator.caseId, list);
  }
  return { ok: true, byCase };
}

function mapDocumentIndicator(value: unknown, organizationId: string) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const row = value as Record<string, unknown>;
  if (row.organization_id !== organizationId) return null;
  if (typeof row.id !== "string" || typeof row.prior_authorization_case_id !== "string") return null;
  if (typeof row.item_code !== "string" || !row.item_code.trim()) return null;
  if (row.status !== "complete" && row.status !== "missing" && row.status !== "not_required") {
    return null;
  }
  const status: PaDocumentIndicator["status"] = row.status;
  return {
    caseId: row.prior_authorization_case_id,
    item: {
      reference: row.id,
      itemCode: row.item_code.trim(),
      status,
    },
  };
}
