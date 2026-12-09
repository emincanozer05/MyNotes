-- Memory Palace — Hedefler ve Öncelikler: "Görevler" kutusu
--
-- Kategoriden ve öncelik şeritlerinden bağımsız, sade bir yapılacaklar listesi
-- ("halletmem gereken işler").
--   sort_order   : açık görevlerin listedeki sırası
--   done         : tamamlandı mı
--   completed_at : tamamlanma zamanı (tamamlananlar buna göre sıralanır)

create table if not exists public.priority_tasks (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  title text not null check (length(trim(title)) > 0),
  done boolean not null default false,
  sort_order integer not null default 0,
  completed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists priority_tasks_user_idx
  on public.priority_tasks (user_id, done, sort_order);

alter table public.priority_tasks enable row level security;

do $$
begin
  create policy "priority_tasks_all_own" on public.priority_tasks
    for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
exception
  when duplicate_object then null;
end $$;

-- 0003'teki default privileges bunu zaten kapsar; eski kurulumlar için açıkça.
grant all on public.priority_tasks to anon, authenticated, service_role;
