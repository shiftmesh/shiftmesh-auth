const LOCAL_HOSTS = new Set(["127.0.0.1", "localhost"]);

/** Refuses any target that is not the disposable local Supabase database. */
export function assertDisposableLocalDatabase(target) {
  const host = target?.host;
  const port = target?.port;
  const container = target?.container;
  const serialized = JSON.stringify(target ?? {});
  if (typeof host !== "string" || !LOCAL_HOSTS.has(host)) {
    throw new Error("Eligibility database tests refuse a non-local host");
  }
  if (port !== 54322) {
    throw new Error("Eligibility database tests refuse a non-local port");
  }
  if (container !== "supabase_db_workspace") {
    throw new Error("Eligibility database tests refuse an unexpected database container");
  }
  if (/supabase\.co|wwevkmvazkdhjzspfnrq|pooler\.supabase/i.test(serialized)) {
    throw new Error("Eligibility database tests refuse a hosted database");
  }
}
