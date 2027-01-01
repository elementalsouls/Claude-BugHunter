-- Copie automatique du meilleur trader du jour : tables privées (à exécuter une fois dans Supabase > SQL Editor).
-- Accès uniquement avec la clé secrète (service_role) utilisée par Vercel ; aucun accès public.
create table if not exists public.ama_copy_state (
  id int primary key default 1 check (id = 1),
  active boolean not null default true,
  trader text, trader_name text, trader_stats jsonb,
  selected_at timestamptz, selected_day text, reason text,
  last_fill_ms bigint, last_loss_coin text, last_loss_ms bigint, last_trade_ms bigint, signature text, last_error text,
  podium jsonb, podium_at timestamptz, candidates jsonb, candidates_at timestamptz,
  updated_at timestamptz default now()
);
-- Si la table existait déjà (première version du script) :
alter table public.ama_copy_state add column if not exists last_trade_ms bigint;

create table if not exists public.ama_copy_positions (
  deal_id text primary key, coin text not null, epic text not null, direction text not null,
  size numeric, amount numeric, entry numeric, trader text, upl numeric default 0,
  opened_at timestamptz default now()
);
create table if not exists public.ama_copy_history (
  id bigint generated always as identity primary key,
  trader text not null, trader_name text, stats jsonb,
  reason_start text, reason_end text,
  selected_at timestamptz not null default now(), ended_at timestamptz,
  copy_pnl numeric default 0, trades int default 0
);
create index if not exists ama_copy_history_trader on public.ama_copy_history (trader, selected_at desc);
alter table public.ama_copy_state enable row level security;
alter table public.ama_copy_positions enable row level security;
alter table public.ama_copy_history enable row level security;
revoke all on public.ama_copy_state, public.ama_copy_positions, public.ama_copy_history from anon, authenticated;
grant all on public.ama_copy_state, public.ama_copy_positions, public.ama_copy_history to service_role;
insert into public.ama_copy_state (id, active) values (1, true) on conflict do nothing;
