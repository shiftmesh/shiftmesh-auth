import { READ_ATTEMPT_LIMIT } from "@/lib/prior-authorization/model";

/**
 * Read retry policy. Only recognized transport and concurrency failures are retried.
 * Missing relations, permission denials, invalid SQL, and schema mismatches stop immediately.
 * The returned value never includes the driver message, SQL, or row contents from the error.
 */

const TRANSIENT_CODES = new Set([
  "08000",
  "08001",
  "08003",
  "08004",
  "08006",
  "08007",
  "08P01",
  "40001",
  "40P01",
  "53300",
  "55P03",
  "57014",
  "57P01",
  "57P02",
  "57P03",
  "PGRST000",
  "ECONNRESET",
  "ECONNREFUSED",
  "ETIMEDOUT",
  "EAI_AGAIN",
  "EPIPE",
  "ENETUNREACH",
  "ENOTFOUND",
  "UND_ERR_CONNECT_TIMEOUT",
  "UND_ERR_SOCKET",
  "UND_ERR_HEADERS_TIMEOUT",
]);

const TRANSIENT_NAMES = new Set(["AbortError", "TimeoutError"]);

export type SafeReadResult = {
  data: unknown;
  error: boolean;
  attempts: number;
  transient: boolean;
  count: number | null;
};

export async function readRows(
  query: () => PromiseLike<{ data: unknown; error: unknown; count?: number | null }>,
): Promise<SafeReadResult> {
  let attempts = 0;
  while (attempts < READ_ATTEMPT_LIMIT) {
    attempts += 1;
    let result: { data: unknown; error: unknown; count?: number | null };
    try {
      result = await query();
    } catch (error) {
      const transient = isTransientFailure(error);
      if (!transient || attempts >= READ_ATTEMPT_LIMIT) {
        return failed(attempts, transient);
      }
      continue;
    }
    if (!result?.error) {
      return {
        data: result?.data ?? null,
        error: false,
        attempts,
        transient: false,
        count: typeof result?.count === "number" ? result.count : null,
      };
    }
    const transient = isTransientFailure(result.error);
    if (!transient || attempts >= READ_ATTEMPT_LIMIT) {
      return failed(attempts, transient);
    }
  }
  return failed(READ_ATTEMPT_LIMIT, false);
}

export function isTransientFailure(error: unknown) {
  const code = errorCode(error) ?? errorCode(errorCause(error));
  if (code && (TRANSIENT_CODES.has(code) || code.startsWith("08"))) return true;
  const name = errorName(error);
  return name !== null && TRANSIENT_NAMES.has(name);
}

function failed(attempts: number, transient: boolean): SafeReadResult {
  return { data: null, error: true, attempts, transient, count: null };
}

function errorCode(error: unknown) {
  if (!error || typeof error !== "object") return null;
  const code = (error as { code?: unknown }).code;
  if (typeof code !== "string") return null;
  const trimmed = code.trim();
  if (trimmed.length < 2 || trimmed.length > 32) return null;
  return trimmed;
}

function errorName(error: unknown) {
  if (!error || typeof error !== "object") return null;
  const name = (error as { name?: unknown }).name;
  return typeof name === "string" ? name : null;
}

function errorCause(error: unknown) {
  if (!error || typeof error !== "object" || !("cause" in error)) return null;
  return (error as { cause?: unknown }).cause ?? null;
}
