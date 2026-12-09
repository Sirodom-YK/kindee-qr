-- รันครั้งเดียวใน Supabase Dashboard > SQL Editor หลัง pantry.sql
-- เฟส 3: รายการซื้อซ้ำ (restock_items) + หารค่าของในบ้าน (shared_expenses) + เปิด Realtime Sync

-- ============ 1. รายการซื้อซ้ำ (Shopping List) ============

create table if not exists restock_items (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references households(id) on delete cascade,
  name text not null check (char_length(name) between 1 and 200),
  quantity numeric not null default 1 check (quantity > 0 and quantity <= 100000),
  unit text not null default 'ชิ้น' check (char_length(unit) between 1 and 20),
  split_type text not null default 'shared' check (split_type in ('shared', 'personal')),
  estimated_price numeric check (estimated_price is null or (estimated_price >= 0 and estimated_price <= 1000000)),
  checked boolean not null default false,
  added_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists restock_items_household_idx
  on restock_items (household_id, checked, created_at desc);

alter table restock_items enable row level security;

drop policy if exists "restock_items_select_member" on restock_items;
create policy "restock_items_select_member" on restock_items
  for select to authenticated
  using (is_household_member(household_id));

drop policy if exists "restock_items_insert_member" on restock_items;
create policy "restock_items_insert_member" on restock_items
  for insert to authenticated
  with check (is_household_member(household_id));

drop policy if exists "restock_items_update_member" on restock_items;
create policy "restock_items_update_member" on restock_items
  for update to authenticated
  using (is_household_member(household_id))
  with check (is_household_member(household_id));

drop policy if exists "restock_items_delete_member" on restock_items;
create policy "restock_items_delete_member" on restock_items
  for delete to authenticated
  using (is_household_member(household_id));

-- ============ 2. บันทึกค่าใช้จ่ายและหารค่าของ ============

create table if not exists shared_expenses (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references households(id) on delete cascade,
  title text not null check (char_length(title) between 1 and 200),
  amount numeric not null check (amount > 0 and amount <= 1000000),
  split_type text not null default 'shared' check (split_type in ('shared', 'personal')),
  paid_by uuid not null references auth.users(id) on delete cascade,
  settled boolean not null default false,
  settled_at timestamptz,
  note text check (char_length(note) <= 500),
  created_at timestamptz not null default now()
);

create index if not exists shared_expenses_household_idx
  on shared_expenses (household_id, settled, created_at desc);

alter table shared_expenses enable row level security;

drop policy if exists "shared_expenses_select_member" on shared_expenses;
create policy "shared_expenses_select_member" on shared_expenses
  for select to authenticated
  using (is_household_member(household_id));

drop policy if exists "shared_expenses_insert_member" on shared_expenses;
create policy "shared_expenses_insert_member" on shared_expenses
  for insert to authenticated
  with check (is_household_member(household_id));

drop policy if exists "shared_expenses_update_member" on shared_expenses;
create policy "shared_expenses_update_member" on shared_expenses
  for update to authenticated
  using (is_household_member(household_id))
  with check (is_household_member(household_id));

drop policy if exists "shared_expenses_delete_member" on shared_expenses;
create policy "shared_expenses_delete_member" on shared_expenses
  for delete to authenticated
  using (is_household_member(household_id));

-- ============ 3. เปิด Supabase Realtime Sync สำหรับสมาชิกในบ้าน ============

do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'pantry_items'
  ) then
    alter publication supabase_realtime add table public.pantry_items;
  end if;

  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'restock_items'
  ) then
    alter publication supabase_realtime add table public.restock_items;
  end if;

  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'shared_expenses'
  ) then
    alter publication supabase_realtime add table public.shared_expenses;
  end if;
end $$;
