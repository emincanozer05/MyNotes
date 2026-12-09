-- Memory Palace — Hedefler ve Öncelikler
--
-- Görevler/hedefler kullanıcının tanımladığı kategorilere ayrılır; her kategori
-- içinde dört öncelik seviyesinde (critical / high / medium / low) sıralanır.
--   priority_categories.sort_order : kategorinin kendi önceliği (0 = en önemli)
--   priority_items.sort_order      : aynı kategori + öncelik içindeki sıra
--   priority_items.status          : todo | done

create table if not exists public.priority_categories (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name text not null check (length(trim(name)) > 0),
  icon text not null default 'tag',
  color text not null default '#3b82f6',
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists priority_categories_user_idx
  on public.priority_categories (user_id, sort_order);

create table if not exists public.priority_items (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  category_id uuid not null references public.priority_categories (id) on delete cascade,
  title text not null check (length(trim(title)) > 0),
  notes text not null default '',
  priority text not null default 'medium'
    check (priority in ('critical', 'high', 'medium', 'low')),
  status text not null default 'todo' check (status in ('todo', 'done')),
  due_date date,
  sort_order integer not null default 0,
  completed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists priority_items_user_category_idx
  on public.priority_items (user_id, category_id, priority, sort_order);

alter table public.priority_categories enable row level security;
alter table public.priority_items enable row level security;

do $$
begin
  create policy "priority_categories_all_own" on public.priority_categories
    for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
exception
  when duplicate_object then null;
end $$;

do $$
begin
  create policy "priority_items_all_own" on public.priority_items
    for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
exception
  when duplicate_object then null;
end $$;

-- 0003'teki default privileges bunu zaten kapsar; eski kurulumlar için açıkça.
grant all on public.priority_categories to anon, authenticated, service_role;
grant all on public.priority_items to anon, authenticated, service_role;
