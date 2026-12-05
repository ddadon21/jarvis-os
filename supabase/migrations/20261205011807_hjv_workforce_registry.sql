-- Isolated workforce foundation. Runtime adoption and any production application have separate approval gates.
create table public.hjv_departments (
  workspace_id uuid not null references public.jarvis_workspaces(id) on delete cascade,
  id text not null check (id ~ '^[A-Z][A-Z0-9_]*$'),
  name text not null check (btrim(name) <> ''),
  mission text not null check (btrim(mission) <> ''),
  primary key (workspace_id, id)
);

create table public.hjv_employees (
  workspace_id uuid not null,
  id text not null check (id ~ '^[A-Z][A-Z0-9_]*$'),
  department_id text not null,
  name text not null check (btrim(name) <> ''),
  mission text not null check (btrim(mission) <> ''),
  reports_to text check (reports_to <> id),
  status text not null default 'UNCONFIGURED' check (status in ('UNCONFIGURED', 'REGISTERED', 'PAUSED', 'RETIRED')),
  permission_ceiling text not null check (permission_ceiling in ('READ', 'ANALYZE', 'WRITE_INTERNAL', 'EXTERNAL_LOW_RISK', 'REQUIRES_APPROVAL')),
  primary key (workspace_id, id),
  foreign key (workspace_id, department_id) references public.hjv_departments(workspace_id, id) on delete cascade,
  foreign key (workspace_id, reports_to) references public.hjv_employees(workspace_id, id) deferrable initially deferred
);

create table public.hjv_tasks (
  workspace_id uuid not null references public.jarvis_workspaces(id) on delete cascade,
  id text not null check (btrim(id) <> ''),
  employee_id text not null,
  title text not null check (btrim(title) <> ''),
  expected_deliverable text not null check (btrim(expected_deliverable) <> ''),
  acceptance_criteria text not null check (btrim(acceptance_criteria) <> ''),
  idempotency_key text not null check (btrim(idempotency_key) <> ''),
  priority text not null default 'MEDIUM' check (priority in ('LOW', 'MEDIUM', 'HIGH', 'CRITICAL')),
  permission_required text not null check (permission_required in ('READ', 'ANALYZE', 'WRITE_INTERNAL', 'EXTERNAL_LOW_RISK', 'REQUIRES_APPROVAL')),
  approval_required boolean not null default true,
  status text not null default 'WAITING_APPROVAL' check (status in ('WAITING_APPROVAL', 'QUEUED', 'RUNNING', 'REVIEWING', 'BLOCKED', 'DONE', 'FAILED', 'CANCELLED')),
  attempt_count integer not null default 0,
  max_attempts integer not null default 1 check (max_attempts between 1 and 10),
  worker_id text,
  lease_token uuid,
  lease_expires_at timestamptz,
  next_attempt_at timestamptz not null default now(),
  outcome jsonb,
  last_error text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (workspace_id, id),
  unique (workspace_id, idempotency_key),
  foreign key (workspace_id, employee_id) references public.hjv_employees(workspace_id, id),
  check (attempt_count between 0 and max_attempts),
  check (
    (status = 'RUNNING' and worker_id is not null and lease_token is not null and lease_expires_at is not null)
    or (status <> 'RUNNING' and worker_id is null and lease_token is null and lease_expires_at is null)
  )
);

create index hjv_tasks_claim on public.hjv_tasks (workspace_id, employee_id, next_attempt_at, created_at)
  where status in ('QUEUED', 'RUNNING');

alter table public.hjv_departments enable row level security;
alter table public.hjv_employees enable row level security;
alter table public.hjv_tasks enable row level security;
revoke all on public.hjv_departments, public.hjv_employees, public.hjv_tasks from public, anon, authenticated, service_role;
grant select, insert, update on public.hjv_departments, public.hjv_employees, public.hjv_tasks to service_role;

-- Seed the existing identities in the primary workspace. REGISTERED describes the roster, not worker health.
insert into public.hjv_departments (workspace_id, id, name, mission)
select workspace.id, department.id, department.name, department.mission
from public.jarvis_workspaces workspace
cross join (values
  ('EXECUTIVE_OPERATIONS', 'Executive Operations', 'Coordinate approved work and verify outcomes.'),
  ('TRADING_RESEARCH', 'Trading & Quantitative Research', 'Preserve trading evidence and support verified research.'),
  ('REAL_ESTATE_INTELLIGENCE', 'Real Estate Intelligence', 'Discover and qualify real estate opportunities.')
) as department(id, name, mission)
where workspace.slug = 'primary';

insert into public.hjv_employees (workspace_id, id, department_id, name, mission, reports_to, status, permission_ceiling)
select workspace.id, employee.id, employee.department, employee.name, employee.mission,
  employee.reports_to, 'REGISTERED', employee.permission_ceiling
from public.jarvis_workspaces workspace
cross join (values
  ('SUPERVISOR', 'EXECUTIVE_OPERATIONS', 'Supervisor', 'Check agent claims and surface verified next steps.', null, 'WRITE_INTERNAL'),
  ('TRADING_OBSERVER', 'TRADING_RESEARCH', 'Trading Observer', 'Observe trading activity and preserve its evidence.', 'SUPERVISOR', 'WRITE_INTERNAL'),
  ('DEAL_FINDER', 'REAL_ESTATE_INTELLIGENCE', 'Lead Generator', 'Research and qualify real estate leads.', 'SUPERVISOR', 'ANALYZE')
) as employee(id, department, name, mission, reports_to, permission_ceiling)
where workspace.slug = 'primary';

-- Initial worker path supports internal work only. Claim and reclaim share the same row lock.
create function public.claim_hjv_task(p_workspace uuid, p_employee text, p_worker text, p_lease_seconds integer)
returns setof public.hjv_tasks
language plpgsql security invoker set search_path = ''
as $$
begin
  if p_worker is null or btrim(p_worker) = '' or p_lease_seconds is null or p_lease_seconds not between 15 and 300 then
    raise exception 'Invalid workforce lease request';
  end if;

  update public.hjv_tasks
    set status = 'FAILED', worker_id = null, lease_token = null, lease_expires_at = null,
      last_error = 'Worker lease expired and attempts are exhausted.', updated_at = now()
    where workspace_id = p_workspace and employee_id = p_employee and status = 'RUNNING'
      and lease_expires_at <= now() and attempt_count = max_attempts;

  return query
  with candidate as (
    select task.id
    from public.hjv_tasks task
    join public.hjv_employees employee
      on employee.workspace_id = task.workspace_id and employee.id = task.employee_id
    where task.workspace_id = p_workspace and task.employee_id = p_employee and employee.status = 'REGISTERED'
      and ((task.status = 'QUEUED' and task.next_attempt_at <= now())
        or (task.status = 'RUNNING' and task.lease_expires_at <= now()))
      and task.attempt_count < task.max_attempts and not task.approval_required
      and task.permission_required in ('READ', 'ANALYZE', 'WRITE_INTERNAL')
      and array_position(array['READ','ANALYZE','WRITE_INTERNAL','EXTERNAL_LOW_RISK','REQUIRES_APPROVAL'], task.permission_required)
        <= array_position(array['READ','ANALYZE','WRITE_INTERNAL','EXTERNAL_LOW_RISK','REQUIRES_APPROVAL'], employee.permission_ceiling)
    order by case task.priority when 'CRITICAL' then 1 when 'HIGH' then 2 when 'MEDIUM' then 3 else 4 end,
      task.created_at, task.id
    limit 1
    for update of task skip locked
  )
  update public.hjv_tasks task
    set status = 'RUNNING', worker_id = p_worker, lease_token = gen_random_uuid(),
      lease_expires_at = now() + make_interval(secs => p_lease_seconds),
      attempt_count = task.attempt_count + 1, updated_at = now()
    from candidate
    where task.workspace_id = p_workspace and task.id = candidate.id
    returning task.*;
end;
$$;

create function public.renew_hjv_task_lease(p_workspace uuid, p_task text, p_token uuid, p_lease_seconds integer)
returns timestamptz
language sql security invoker set search_path = ''
as $$
  update public.hjv_tasks
    set lease_expires_at = now() + make_interval(secs => p_lease_seconds), updated_at = now()
    where workspace_id = p_workspace and id = p_task and status = 'RUNNING'
      and lease_token = p_token and lease_expires_at > now() and p_lease_seconds between 15 and 300
    returning lease_expires_at;
$$;

-- A worker submits an outcome for verification. It cannot accept its own deliverable as complete.
create function public.submit_hjv_task_outcome(p_workspace uuid, p_task text, p_token uuid, p_outcome jsonb)
returns boolean
language sql security invoker set search_path = ''
as $$
  with submitted as (
    update public.hjv_tasks
      set status = 'REVIEWING', outcome = p_outcome, worker_id = null, lease_token = null,
        lease_expires_at = null, updated_at = now()
      where workspace_id = p_workspace and id = p_task and status = 'RUNNING'
        and lease_token = p_token and lease_expires_at > now()
        and jsonb_typeof(p_outcome) = 'object' and p_outcome <> '{}'::jsonb
      returning id
  ) select exists (select 1 from submitted);
$$;

create function public.fail_hjv_task_attempt(p_workspace uuid, p_task text, p_token uuid, p_error text, p_retry_delay_seconds integer default null)
returns boolean
language sql security invoker set search_path = ''
as $$
  with failed as (
    update public.hjv_tasks
      set status = case when p_retry_delay_seconds is not null and attempt_count < max_attempts then 'QUEUED' else 'FAILED' end,
        next_attempt_at = now() + make_interval(secs => coalesce(p_retry_delay_seconds, 0)),
        worker_id = null, lease_token = null, lease_expires_at = null, last_error = p_error, updated_at = now()
      where workspace_id = p_workspace and id = p_task and status = 'RUNNING'
        and lease_token = p_token and lease_expires_at > now()
        and length(btrim(p_error)) between 1 and 800
        and (p_retry_delay_seconds is null or p_retry_delay_seconds between 1 and 3600)
      returning id
  ) select exists (select 1 from failed);
$$;

revoke execute on function public.claim_hjv_task(uuid, text, text, integer),
  public.renew_hjv_task_lease(uuid, text, uuid, integer), public.submit_hjv_task_outcome(uuid, text, uuid, jsonb),
  public.fail_hjv_task_attempt(uuid, text, uuid, text, integer)
  from public, anon, authenticated;
grant execute on function public.claim_hjv_task(uuid, text, text, integer),
  public.renew_hjv_task_lease(uuid, text, uuid, integer), public.submit_hjv_task_outcome(uuid, text, uuid, jsonb),
  public.fail_hjv_task_attempt(uuid, text, uuid, text, integer)
  to service_role;
