-- ============================================================
-- Migration: per-user ingest token for external step sync
-- (Apple Shortcuts -> /api/ingest-steps)
-- Run this in the Supabase SQL Editor.
-- ============================================================

-- A volatile default means each existing row gets its own uuid at add time.
alter table public.profiles
  add column if not exists ingest_token uuid not null default gen_random_uuid();

create unique index if not exists profiles_ingest_token_idx
  on public.profiles (ingest_token);
