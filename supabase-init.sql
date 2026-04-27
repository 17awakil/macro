-- ============================================================
-- Macro - initial schema
-- Run this in Supabase SQL Editor
-- ============================================================

-- Profile (1:1 with auth.users)
create table public.profiles (
  id uuid primary key references auth.users on delete cascade,
  display_name text,
  sex text check (sex in ('male','female')),
  birthdate date,
  height_cm numeric,
  activity_multiplier numeric default 1.375,
  goal text check (goal in ('lose','maintain','gain')) default 'lose',
  goal_weight_kg numeric,
  goal_target_date date,
  weekly_loss_kg numeric default 0.5,
  manual_calorie_target numeric,
  manual_protein_target numeric,
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);

-- Weight log
create table public.weight_logs (
  id bigserial primary key,
  user_id uuid references auth.users on delete cascade not null,
  logged_at date not null,
  weight_kg numeric not null,
  note text,
  created_at timestamptz default now(),
  unique (user_id, logged_at)
);

-- Food log
create table public.food_logs (
  id bigserial primary key,
  user_id uuid references auth.users on delete cascade not null,
  logged_at timestamptz not null default now(),
  meal_type text check (meal_type in ('breakfast','lunch','dinner','snack')),
  source text check (source in ('photo','text','manual','saved')) not null,
  description text not null,
  photo_url text,
  calories numeric not null,
  protein_g numeric not null default 0,
  carbs_g numeric not null default 0,
  fat_g numeric not null default 0,
  fiber_g numeric default 0,
  ai_confidence text check (ai_confidence in ('high','medium','low')),
  ai_raw_response jsonb,
  edited boolean default false,
  created_at timestamptz default now()
);

create index food_logs_user_date_idx on public.food_logs (user_id, logged_at desc);

-- Saved meals (personal library)
create table public.saved_meals (
  id bigserial primary key,
  user_id uuid references auth.users on delete cascade not null,
  name text not null,
  calories numeric not null,
  protein_g numeric not null default 0,
  carbs_g numeric not null default 0,
  fat_g numeric not null default 0,
  fiber_g numeric default 0,
  times_logged int default 0,
  last_used_at timestamptz,
  created_at timestamptz default now()
);

create index saved_meals_user_idx on public.saved_meals (user_id, last_used_at desc nulls last);

-- Activity log
create table public.activity_logs (
  id bigserial primary key,
  user_id uuid references auth.users on delete cascade not null,
  logged_at date not null,
  activity_type text not null,
  duration_min int,
  distance_km numeric,
  steps int,
  calories_burned numeric not null,
  intensity text check (intensity in ('low','moderate','high','very_high')),
  note text,
  created_at timestamptz default now()
);

create index activity_logs_user_date_idx on public.activity_logs (user_id, logged_at desc);

-- Quick-log activity presets
create table public.activity_presets (
  id bigserial primary key,
  user_id uuid references auth.users on delete cascade not null,
  label text not null,
  activity_type text not null,
  default_duration_min int,
  default_intensity text,
  met_value numeric,
  sort_order int default 0,
  created_at timestamptz default now()
);

-- ============================================================
-- Row Level Security
-- ============================================================

alter table public.profiles enable row level security;
alter table public.weight_logs enable row level security;
alter table public.food_logs enable row level security;
alter table public.saved_meals enable row level security;
alter table public.activity_logs enable row level security;
alter table public.activity_presets enable row level security;

-- Profiles: users see and edit only their own
create policy "own profile select" on public.profiles for select using (auth.uid() = id);
create policy "own profile insert" on public.profiles for insert with check (auth.uid() = id);
create policy "own profile update" on public.profiles for update using (auth.uid() = id);

-- Generic user_id policies for the rest
create policy "own weight select" on public.weight_logs for select using (auth.uid() = user_id);
create policy "own weight insert" on public.weight_logs for insert with check (auth.uid() = user_id);
create policy "own weight update" on public.weight_logs for update using (auth.uid() = user_id);
create policy "own weight delete" on public.weight_logs for delete using (auth.uid() = user_id);

create policy "own food select" on public.food_logs for select using (auth.uid() = user_id);
create policy "own food insert" on public.food_logs for insert with check (auth.uid() = user_id);
create policy "own food update" on public.food_logs for update using (auth.uid() = user_id);
create policy "own food delete" on public.food_logs for delete using (auth.uid() = user_id);

create policy "own saved select" on public.saved_meals for select using (auth.uid() = user_id);
create policy "own saved insert" on public.saved_meals for insert with check (auth.uid() = user_id);
create policy "own saved update" on public.saved_meals for update using (auth.uid() = user_id);
create policy "own saved delete" on public.saved_meals for delete using (auth.uid() = user_id);

create policy "own activity select" on public.activity_logs for select using (auth.uid() = user_id);
create policy "own activity insert" on public.activity_logs for insert with check (auth.uid() = user_id);
create policy "own activity update" on public.activity_logs for update using (auth.uid() = user_id);
create policy "own activity delete" on public.activity_logs for delete using (auth.uid() = user_id);

create policy "own preset select" on public.activity_presets for select using (auth.uid() = user_id);
create policy "own preset insert" on public.activity_presets for insert with check (auth.uid() = user_id);
create policy "own preset update" on public.activity_presets for update using (auth.uid() = user_id);
create policy "own preset delete" on public.activity_presets for delete using (auth.uid() = user_id);

-- ============================================================
-- Auto-create profile on signup
-- ============================================================

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer set search_path = public
as $$
begin
  insert into public.profiles (id) values (new.id);
  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute procedure public.handle_new_user();

-- ============================================================
-- Storage bucket for meal photos
-- ============================================================

insert into storage.buckets (id, name, public)
values ('meal-photos', 'meal-photos', false)
on conflict (id) do nothing;

-- Users can upload/read only their own photos (path must start with their user_id)
create policy "own photos upload" on storage.objects for insert
  with check (bucket_id = 'meal-photos' and (storage.foldername(name))[1] = auth.uid()::text);

create policy "own photos read" on storage.objects for select
  using (bucket_id = 'meal-photos' and (storage.foldername(name))[1] = auth.uid()::text);

create policy "own photos delete" on storage.objects for delete
  using (bucket_id = 'meal-photos' and (storage.foldername(name))[1] = auth.uid()::text);
