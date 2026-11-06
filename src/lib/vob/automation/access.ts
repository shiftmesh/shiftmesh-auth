export type WorkerScopeDecision =
  | { ok: true }
  | { ok: false; reason: "outside_worker_scope" };

/**
 * A worker may act only for an organization listed in its scope.
 * An empty scope denies every organization. This is not a signed-in membership.
 */
export function workerScopeAllows(
  scope: readonly string[],
  organizationId: string,
): WorkerScopeDecision {
  if (!organizationId || !scope.includes(organizationId)) {
    return { ok: false, reason: "outside_worker_scope" };
  }
  return { ok: true };
}
