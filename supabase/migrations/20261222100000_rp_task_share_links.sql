-- RPTask share links. Public visitors receive only the selected, sanitized task snapshot through
-- the rp-task-shares Edge Function. The underlying RPTask tables remain protected by their RLS.
create table if not exists public.rp_task_shares (
  id uuid primary key default gen_random_uuid(),
  owner_user_id uuid not null references auth.users(id) on delete cascade,
  title text not null default 'Shared tasks' check (char_length(btrim(title)) between 1 and 120),
  token_hash text not null unique check (token_hash ~ '^[a-f0-9]{64}$'),
  task_ids uuid[] not null,
  expires_at timestamptz,
  revoked_at timestamptz,
  created_at timestamptz not null default now(),
  constraint rp_task_shares_task_count check (cardinality(task_ids) between 1 and 100)
);

create index if not exists rp_task_shares_owner_created_idx
  on public.rp_task_shares (owner_user_id, created_at desc);

alter table public.rp_task_shares enable row level security;
revoke all privileges on table public.rp_task_shares from public, anon, authenticated;
grant all privileges on table public.rp_task_shares to service_role;
