const SEARCH_MAX_LENGTH = 80;

/**
 * Collapse a roster search to a single line. Empty means "no search".
 */
export function normalizePatientSearch(value: string | undefined) {
  const collapsed = (value ?? "")
    .replace(/[\u0000-\u001f\u007f]/g, "")
    .trim()
    .replace(/\s+/g, " ");
  return collapsed.slice(0, SEARCH_MAX_LENGTH);
}

/**
 * Human patient codes are SM- plus digits. The check constraint stores the SM prefix in uppercase.
 */
export function canonicalPatientCode(value: string) {
  const match = /^SM-([0-9]+)$/i.exec(value.trim());
  if (!match) {
    return null;
  }
  return `SM-${match[1]}`;
}

function escapeIlikePattern(value: string) {
  return value.replace(/[\\%_]/g, (character) => `\\${character}`);
}

function quotePostgrestValue(value: string) {
  return `"${value.replace(/"/g, '""')}"`;
}

/**
 * PostgREST `or` filter for name, patient code, and program.
 * Wildcards and filter metacharacters stay inside one quoted pattern per column.
 */
export function buildPatientSearchFilter(value: string | undefined) {
  const term = normalizePatientSearch(value);
  if (!term) {
    return null;
  }

  const pattern = quotePostgrestValue(`%${escapeIlikePattern(term)}%`);
  return ["display_name", "patient_code", "program"]
    .map((column) => `${column}.ilike.${pattern}`)
    .join(",");
}
