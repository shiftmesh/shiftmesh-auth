import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { test } from "node:test";

const DATABASE = "supabase_db_workspace";

function localDatabaseReady() {
  try {
    return (
      execFileSync("docker", ["inspect", "-f", "{{.State.Health.Status}}", DATABASE], {
        encoding: "utf8",
        stdio: ["ignore", "pipe", "ignore"],
      }).trim() === "healthy"
    );
  } catch {
    return false;
  }
}

function psql(sql) {
  return execFileSync(
    "docker",
    ["exec", "-i", DATABASE, "psql", "-U", "postgres", "-d", "postgres", "-v", "ON_ERROR_STOP=1", "-q", "-t", "-A"],
    { input: sql, encoding: "utf8" },
  );
}

function psqlAsync(sql) {
  return new Promise((resolve, reject) => {
    const child = spawn(
      "docker",
      ["exec", "-i", DATABASE, "psql", "-U", "postgres", "-d", "postgres", "-v", "ON_ERROR_STOP=1", "-q", "-t", "-A"],
      { stdio: ["pipe", "pipe", "pipe"] },
    );
    let stdout = "";
    let stderr = "";
    child.stdout.setEncoding("utf8");
    child.stderr.setEncoding("utf8");
    child.stdout.on("data", (chunk) => {
      stdout += chunk;
    });
    child.stderr.on("data", (chunk) => {
      stderr += chunk;
    });
    child.on("error", reject);
    child.on("close", (code) => {
      if (code !== 0) reject(new Error(stderr || stdout || `psql exited ${code}`));
      else resolve(stdout);
    });
    child.stdin.end(sql);
  });
}

function rows(output) {
  return new Map(
    output
      .trim()
      .split("\n")
      .filter(Boolean)
      .map((line) => {
        const separator = line.indexOf("|");
        return [line.slice(0, separator), line.slice(separator + 1)];
      }),
  );
}

const ready = localDatabaseReady();
if (process.env.SHIFTMESH_REQUIRE_LOCAL_DB === "1" && !ready) {
  throw new Error("Disposable local database is not running");
}

test(
  "the workflow worker progresses one synthetic case and fails closed",
  { skip: ready ? false : "local Supabase database is not running" },
  () => {
    const proof = rows(psql(proofSql()));
    const expected = {
      "admin-execute": "false",
      "service-execute": "false",
      "chain-count": "6",
      "chain-flags": "0",
      "chain-replay": "replay",
      "missing-next": "0",
      "stale-token": "denied",
      "token-replay": "replay|1",
      "unscoped": "denied",
      forged: "denied",
      "direct-worker": "denied",
      "audit-update": "denied",
      "forged-outcome": "denied|pending|1",
      "skipped-stage": "denied|pending|1",
      "wrong-next": "denied|pending|1",
      "terminal-next": "denied|pending|1",
      "rollback-jobs": "0",
    };
    for (const [label, detail] of Object.entries(expected)) {
      assert.equal(proof.get(label), detail, label);
    }
  },
);

test(
  "two worker claims take one job",
  { skip: ready ? false : "local Supabase database is not running" },
  async () => {
    const org = randomUUID();
    const admin = randomUUID();
    await psqlAsync(fixtureSql(org, admin));
    try {
      const [first, second] = await Promise.all([
        psqlAsync(workerSql(org, `select coalesce(result_lease_token::text, 'none') from public.worker_claim_next_job('${org}');`)),
        psqlAsync(workerSql(org, `select coalesce(result_lease_token::text, 'none') from public.worker_claim_next_job('${org}');`)),
      ]);
      const tokens = [first.trim(), second.trim()].sort();
      assert.match(tokens[0], /^[0-9a-f-]{36}$/);
      assert.equal(tokens[1], "none");
    } finally {
      await psqlAsync(cleanupSql(org, admin));
    }
  },
);

function fixtureSql(org, admin) {
  return `
begin;
insert into auth.users (id, email, raw_user_meta_data)
values ('${admin}', 'exec-${admin}@example.test', '{"display_name":"Fictional Execution Admin"}'::jsonb);
insert into public.organizations (id, name, display_name)
values ('${org}', 'exec-${org.slice(0, 8)}', 'Execution Race');
insert into public.organization_members (organization_id, profile_id, role, status)
values ('${org}', '${admin}', 'administrator', 'active');
insert into public.workflow_worker_scopes (organization_id, activation_approved)
values ('${org}', true);
set role workflow_worker;
select public.worker_enqueue_job('${org}', 'CASE0001', 'eligibility_verification');
reset role;
commit;
`;
}

function cleanupSql(org, admin) {
  return `
alter table public.workflow_job_events disable trigger workflow_job_events_append_only;
delete from public.workflow_job_events where organization_id = '${org}';
alter table public.workflow_job_events enable trigger workflow_job_events_append_only;
alter table public.workflow_exception_events disable trigger workflow_exception_events_append_only;
delete from public.workflow_exception_events where organization_id = '${org}';
alter table public.workflow_exception_events enable trigger workflow_exception_events_append_only;
delete from public.workflow_exceptions where organization_id = '${org}';
delete from public.workflow_jobs where organization_id = '${org}';
delete from public.workflow_worker_scopes where organization_id = '${org}';
delete from public.notification_preferences where organization_id = '${org}';
delete from public.organization_members where organization_id = '${org}';
delete from public.organization_settings where organization_id = '${org}';
delete from public.organization_counters where organization_id = '${org}';
delete from public.organizations where id = '${org}';
delete from public.profiles where id = '${admin}';
delete from auth.users where id = '${admin}';
`;
}

function workerSql(org, statement) {
  return `
begin;
create temp table exec_result (detail text);
grant all on table exec_result to workflow_worker;
set role workflow_worker;
insert into exec_result ${statement}
reset role;
commit;
select detail from exec_result;
`;
}

function proofSql() {
  return `
begin;
create temp table exec_proof (label text primary key, detail text not null);
grant all on table exec_proof to workflow_worker;
do $proof$
declare
  v_org_a uuid := gen_random_uuid();
  v_org_b uuid := gen_random_uuid();
  v_admin uuid := gen_random_uuid();
  v_job uuid;
  v_token uuid;
  v_old uuid;
  v_next uuid;
  v_stage text;
  v_code text;
  v_anchor text;
  v_label text;
  v_count integer;
  v_text text;
  v_outcome text;
begin
  insert into auth.users (id, email, raw_user_meta_data)
  values (v_admin, 'exec-admin-' || v_admin || '@example.test', '{"display_name":"Fictional Execution Admin"}'::jsonb);
  insert into public.organizations (id, name, display_name) values
    (v_org_a, 'exec-a-' || left(v_org_a::text, 8), 'Execution A'),
    (v_org_b, 'exec-b-' || left(v_org_b::text, 8), 'Execution B');
  insert into public.organization_members (organization_id, profile_id, role, status)
  values (v_org_a, v_admin, 'administrator', 'active');
  insert into public.workflow_worker_scopes (organization_id, activation_approved)
  values (v_org_a, true);

  insert into exec_proof values (
    'admin-execute',
    has_function_privilege('authenticated', 'public.worker_claim_next_job(uuid)', 'execute')::text
  );
  insert into exec_proof values (
    'service-execute',
    has_function_privilege('service_role', 'public.worker_claim_next_job(uuid)', 'execute')::text
  );

  set role workflow_worker;
  select result_job_id into v_job
  from public.worker_enqueue_job(v_org_a, 'CASE0001', 'eligibility_verification');
  for v_stage, v_code in
    select stage, code from (values
      ('eligibility_verification', 'eligibility_verified'),
      ('pa_requirement', 'requirement_recorded'),
      ('documentation_check', 'documentation_ready'),
      ('packet_preparation', 'packet_prepared'),
      ('authorization_monitoring', 'monitored'),
      ('reauthorization', 'reauthorization_prepared')
    ) as steps(stage, code)
  loop
    select result_job_id, result_lease_token into v_job, v_token
    from public.worker_claim_next_job(v_org_a);
    if v_stage = 'reauthorization' then
      perform * from public.worker_finish_job(v_org_a, v_job, v_token, 'completed', v_code, null, null);
    elsif v_stage = 'eligibility_verification' then
      perform * from public.worker_finish_job(v_org_a, v_job, v_token, 'completed', v_code, null, 'pa_requirement');
    elsif v_stage = 'pa_requirement' then
      perform * from public.worker_finish_job(v_org_a, v_job, v_token, 'completed', v_code, null, 'documentation_check');
    elsif v_stage = 'documentation_check' then
      perform * from public.worker_finish_job(v_org_a, v_job, v_token, 'completed', v_code, null, 'packet_preparation');
    elsif v_stage = 'packet_preparation' then
      perform * from public.worker_finish_job(v_org_a, v_job, v_token, 'completed', v_code, null, 'authorization_monitoring');
    else
      perform * from public.worker_finish_job(v_org_a, v_job, v_token, 'completed', v_code, null, 'reauthorization');
    end if;
  end loop;
  select result_outcome into v_outcome
  from public.worker_enqueue_job(v_org_a, 'CASE0001', 'packet_preparation');
  reset role;
  select count(*) into v_count from public.workflow_jobs where organization_id = v_org_a and case_anchor = 'CASE0001';
  insert into exec_proof values ('chain-count', v_count::text);
  select count(*) into v_count from public.workflow_jobs
  where organization_id = v_org_a and (authorizes_treatment or submits_to_payer or records_payer_decision);
  insert into exec_proof values ('chain-flags', v_count::text);
  insert into exec_proof values ('chain-replay', v_outcome);

  set role workflow_worker;
  select result_job_id into v_job from public.worker_enqueue_job(v_org_a, 'CASE0002', 'eligibility_verification');
  select result_lease_token into v_token from public.worker_claim_next_job(v_org_a);
  perform * from public.worker_finish_job(
    v_org_a, v_job, v_token, 'needs_review', 'eligibility_verified', 'missing_eligibility', null
  );
  reset role;
  select count(*) into v_count from public.workflow_jobs where case_anchor = 'CASE0002' and stage = 'pa_requirement';
  insert into exec_proof values ('missing-next', v_count::text);

  set role workflow_worker;
  select result_job_id into v_job from public.worker_enqueue_job(v_org_a, 'CASE0003', 'documentation_check');
  select result_lease_token into v_old from public.worker_claim_next_job(v_org_a);
  reset role;
  update public.workflow_jobs set lease_expires_at = now() - interval '1 minute' where id = v_job;
  set role workflow_worker;
  perform public.worker_recover_expired_leases(v_org_a);
  select result_job_id, result_lease_token into v_next, v_token from public.worker_claim_next_job(v_org_a);
  begin
    perform * from public.worker_finish_job(v_org_a, v_next, v_old, 'completed', 'documentation_ready', null, null);
    v_text := 'allowed';
  exception when insufficient_privilege then
    v_text := 'denied';
  end;
  insert into exec_proof values ('stale-token', v_text);
  perform * from public.worker_finish_job(v_org_a, v_next, v_token, 'completed', 'documentation_ready', null, 'packet_preparation');
  select result_outcome into v_outcome
  from public.worker_finish_job(v_org_a, v_next, v_token, 'completed', 'documentation_ready', null, 'packet_preparation');
  reset role;
  select count(*) into v_count from public.workflow_jobs where id = v_next and state = 'completed';
  insert into exec_proof values ('token-replay', v_outcome || '|' || v_count::text);

  set role workflow_worker;
  begin
    perform * from public.worker_enqueue_job(v_org_b, 'CASE0004', 'eligibility_verification');
    v_text := 'allowed';
  exception when insufficient_privilege then
    v_text := 'denied';
  end;
  insert into exec_proof values ('forged', v_text);
  reset role;

  delete from public.workflow_worker_scopes where organization_id = v_org_a;
  set role workflow_worker;
  begin
    perform * from public.worker_claim_next_job(v_org_a);
    v_text := 'allowed';
  exception when insufficient_privilege then
    v_text := 'denied';
  end;
  insert into exec_proof values ('unscoped', v_text);
  reset role;
  insert into public.workflow_worker_scopes (organization_id, activation_approved) values (v_org_a, true);

  set role authenticated;
  begin
    perform * from public.worker_claim_next_job(v_org_a);
    v_text := 'allowed';
  exception when insufficient_privilege then
    v_text := 'denied';
  end;
  reset role;
  insert into exec_proof values ('direct-worker', v_text);

  begin
    update public.workflow_job_events set to_state = 'failed' where organization_id = v_org_a;
    v_text := 'allowed';
  exception when object_not_in_prerequisite_state then
    v_text := 'denied';
  end;
  insert into exec_proof values ('audit-update', v_text);

  update public.workflow_jobs
  set state = 'completed', outcome_code = 'packet_prepared', failure_category = null
  where organization_id = v_org_a and state = 'pending';
  set role workflow_worker;
  for v_anchor, v_stage, v_code, v_label in
    select anchor, stage, outcome_code, label
    from (values
      ('CASE0010', 'eligibility_verification', 'packet_prepared', 'forged-outcome'),
      ('CASE0011', 'eligibility_verification', 'eligibility_verified', 'skipped-stage'),
      ('CASE0012', 'documentation_check', 'documentation_ready', 'wrong-next'),
      ('CASE0013', 'reauthorization', 'reauthorization_prepared', 'terminal-next')
    ) as bad(anchor, stage, outcome_code, label)
  loop
    select result_job_id into v_job from public.worker_enqueue_job(v_org_a, v_anchor, v_stage);
    begin
      select result_lease_token into v_token from public.worker_claim_next_job(v_org_a);
      if v_label = 'forged-outcome' then
        perform * from public.worker_finish_job(v_org_a, v_job, v_token, 'completed', v_code, null, 'pa_requirement');
      elsif v_label = 'skipped-stage' then
        perform * from public.worker_finish_job(v_org_a, v_job, v_token, 'completed', v_code, null, 'documentation_check');
      elsif v_label = 'wrong-next' then
        perform * from public.worker_finish_job(v_org_a, v_job, v_token, 'completed', v_code, null, 'eligibility_verification');
      else
        perform * from public.worker_finish_job(v_org_a, v_job, v_token, 'completed', v_code, null, 'pa_requirement');
      end if;
      v_text := 'allowed';
    exception when invalid_parameter_value then
      v_text := 'denied';
    end;
    reset role;
    select state into v_outcome from public.workflow_jobs where id = v_job;
    select count(*) into v_count from public.workflow_jobs where case_anchor = v_anchor;
    insert into exec_proof values (v_label, v_text || '|' || v_outcome || '|' || v_count::text);
    update public.workflow_jobs
    set state = 'failed', failure_category = 'permanent'
    where id = v_job and state = 'pending';
    set role workflow_worker;
  end loop;
  begin
    perform * from public.worker_enqueue_job(v_org_a, 'CASE0099', 'reauthorization');
    raise exception 'force rollback' using errcode = 'P0001';
  exception when raise_exception then
    null;
  end;
  reset role;
  select count(*) into v_count from public.workflow_jobs where case_anchor = 'CASE0099';
  insert into exec_proof values ('rollback-jobs', v_count::text);
end;
$proof$;
select label || '|' || detail from exec_proof;
rollback;
`;
}
