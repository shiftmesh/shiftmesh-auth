#!/bin/sh
# Disposable local Supabase for CI. Never reads a hosted database URL.
set -eu

for name in SUPABASE_DB_URL DATABASE_URL SUPABASE_URL NEXT_PUBLIC_SUPABASE_URL; do
  eval "value=\${$name:-}"
  if printf '%s' "$value" | grep -Eq 'supabase\.co|wwevkmvazkdhjzspfnrq|pooler\.supabase'; then
    echo "Refusing hosted database target in $name" >&2
    exit 1
  fi
done

if ! command -v supabase >/dev/null 2>&1; then
  echo "Supabase CLI is required for the local database job" >&2
  exit 1
fi
if ! command -v docker >/dev/null 2>&1; then
  echo "Docker is required for the local database job" >&2
  exit 1
fi

migration="supabase/migrations/20261103220000_automated_eligibility_worker.sql"
held="$(mktemp)"
cp "$migration" "$held"
restore_migration() {
  cp "$held" "$migration"
}
trap restore_migration EXIT

rm "$migration"
supabase start
cp "$held" "$migration"

docker exec -i supabase_db_workspace psql -U postgres -d postgres -v ON_ERROR_STOP=1 -q <<'SQL'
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
SQL

applied="$(docker exec supabase_db_workspace psql -U postgres -d postgres -tAc "select (to_regprocedure('public.apply_automated_eligibility(uuid,uuid,text,text,text,timestamptz,text,public.eligibility_status,date,date,text,text,text,text)') is not null)::text")"
if [ "$applied" != "true" ]; then
  docker cp "$migration" supabase_db_workspace:/tmp/phase3c2-ci.sql
  docker exec supabase_db_workspace psql -U postgres -d postgres -v ON_ERROR_STOP=1 -q -f /tmp/phase3c2-ci.sql
fi

# The worker file grants CREATE so ownership can be assigned. Apply the
# later revoke again here because this script loads that file after
# supabase start, which would otherwise leave the privilege in place.
revoke_migration="supabase/migrations/20261106231500_revoke_eligibility_worker_definer_schema_create.sql"
docker cp "$revoke_migration" supabase_db_workspace:/tmp/phase3c2-revoke-create.sql
docker exec supabase_db_workspace psql -U postgres -d postgres -v ON_ERROR_STOP=1 -q -f /tmp/phase3c2-revoke-create.sql

api_url="$(supabase status -o env | awk -F= '/^API_URL=/ { gsub(/"/, "", $2); print $2 }')"
case "$api_url" in
  http://127.0.0.1:*|http://localhost:*) ;;
  *)
    echo "Local Supabase API URL is not loopback: $api_url" >&2
    exit 1
    ;;
esac
