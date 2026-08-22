-- ============================================================
-- Migration: richer ambulation data on synced activity
--
-- The old step model charged a flat kcal per step, which cannot tell a 6 km run
-- (long stride, ~5k steps) from a 6 km stroll (~8.4k steps). Distance and
-- elevation are what actually determine the energy cost, so the phone now syncs
-- them alongside the step count.
--
-- distance_km already exists on the table; only flights is new.
-- Run this in the Supabase SQL Editor.
-- ============================================================

alter table public.activity_logs
  add column if not exists flights int;

comment on column public.activity_logs.flights is
  'Flights of stairs climbed (Apple Health counts ~3 m of rise per flight).';
