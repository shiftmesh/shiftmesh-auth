import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";

const DATABASE = "supabase_db_workspace";

function psql(sql) {
  execFileSync(
    "docker",
    ["exec", "-i", DATABASE, "psql", "-U", "postgres", "-d", "postgres", "-v", "ON_ERROR_STOP=1", "-q"],
    { input: sql },
  );
}

export function restoreEligibilitySchema() {
  const present = execFileSync(
    "docker",
    [
      "exec",
      DATABASE,
      "psql",
      "-U",
      "postgres",
      "-d",
      "postgres",
      "-tAc",
      "select (to_regclass('public.eligibility_automation_exceptions') is not null)::text",
    ],
    { encoding: "utf8" },
  ).trim();
  if (present === "true") {
    return;
  }
  psql(`
    do $$
    begin
      if not exists (select 1 from pg_roles where rolname = 'eligibility_worker_definer') then
        create role eligibility_worker_definer nologin nobypassrls noinherit;
      end if;
      if not exists (select 1 from pg_roles where rolname = 'eligibility_worker') then
        create role eligibility_worker nologin nobypassrls noinherit;
      end if;
    end $$;
    grant eligibility_worker_definer to postgres;
  `);
  psql(readFileSync("supabase/migrations/20261103220000_automated_eligibility_worker.sql", "utf8"));
  psql(readFileSync("supabase/migrations/20261106231500_revoke_eligibility_worker_definer_schema_create.sql", "utf8"));
  psql("notify pgrst, 'reload schema';");
}
