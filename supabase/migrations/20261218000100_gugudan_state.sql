-- Each teacher has an isolated copy of the existing student-record document.
create table if not exists public.gugudan_state (
  owner uuid primary key references auth.users(id) on delete cascade,
  version bigint not null default 0 check (version >= 0),
  document jsonb not null
);
create table if not exists public.gugudan_backups (
  owner uuid not null references auth.users(id) on delete cascade,
  snapshot_key text not null,
  version bigint not null,
  document jsonb not null,
  created_at timestamptz not null default now(),
  primary key (owner, snapshot_key)
);
alter table public.gugudan_state enable row level security;
alter table public.gugudan_backups enable row level security;
revoke all on public.gugudan_state, public.gugudan_backups from anon, authenticated;
grant select, insert, update on public.gugudan_state to service_role;
grant select, insert, update on public.gugudan_backups to service_role;

-- Atomically capture the previous record and a pre-change daily snapshot.
create or replace function public.gugudan_capture_backup()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if (old.document - '_applied') is distinct from (new.document - '_applied') then
    insert into public.gugudan_backups(owner, snapshot_key, version, document)
      values (old.owner, 'previous', old.version, old.document)
      on conflict (owner, snapshot_key) do update
      set version=excluded.version, document=excluded.document, created_at=now();
    insert into public.gugudan_backups(owner, snapshot_key, version, document)
      values (old.owner, to_char(now() at time zone 'Asia/Seoul','YYYY-MM-DD'), old.version, old.document)
      on conflict (owner, snapshot_key) do nothing;
  end if;
  return new;
end;
$$;
revoke all on function public.gugudan_capture_backup() from public, anon, authenticated;
grant execute on function public.gugudan_capture_backup() to service_role;
drop trigger if exists gugudan_backup_on_update on public.gugudan_state;
create trigger gugudan_backup_on_update before update on public.gugudan_state
for each row execute function public.gugudan_capture_backup();
