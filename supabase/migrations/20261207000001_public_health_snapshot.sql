-- ============================================================================
-- Personal Live Health Integration — Single-Row Public Health Snapshot
-- Stores ONLY the latest approved public statistics (maximum 1 row, < 1 KB).
-- No historical tables, no user accounts, no device identifiers, no PII.
-- ============================================================================

create table if not exists public.public_health_snapshot (
  id smallint primary key default 1 check (id = 1),
  sharing_enabled boolean not null default false,
  active_mode boolean not null default false,

  -- Individual metric public-sharing toggles
  share_heart_rate boolean not null default true,
  share_resting_heart_rate boolean not null default false,
  share_daily_steps boolean not null default false,
  share_daily_calories boolean not null default false,
  share_sleep_duration boolean not null default false,
  share_hrv boolean not null default false,
  share_spo2 boolean not null default false,
  share_watch_battery boolean not null default true,

  -- Latest approved values & actual sensor measurement timestamps
  heart_rate_bpm integer check (heart_rate_bpm is null or (heart_rate_bpm between 25 and 250)),
  heart_rate_measured_at timestamptz,
  heart_rate_source text check (heart_rate_source is null or heart_rate_source in ('health_connect', 'wear_data_layer')),

  resting_heart_rate_bpm integer check (resting_heart_rate_bpm is null or (resting_heart_rate_bpm between 25 and 220)),
  resting_heart_rate_measured_at timestamptz,

  daily_steps integer check (daily_steps is null or (daily_steps between 0 and 250000)),
  daily_steps_measured_at timestamptz,

  daily_calories_kcal integer check (daily_calories_kcal is null or (daily_calories_kcal between 0 and 30000)),
  daily_calories_measured_at timestamptz,

  sleep_duration_minutes integer check (sleep_duration_minutes is null or (sleep_duration_minutes between 0 and 1440)),
  sleep_measured_at timestamptz,

  hrv_rmssd_ms numeric(6, 2) check (hrv_rmssd_ms is null or (hrv_rmssd_ms between 1 and 400)),
  hrv_measured_at timestamptz,

  spo2_percent numeric(5, 2) check (spo2_percent is null or (spo2_percent between 50 and 100)),
  spo2_measured_at timestamptz,

  watch_battery_percent integer check (watch_battery_percent is null or (watch_battery_percent between 0 and 100)),
  watch_battery_measured_at timestamptz,

  latest_measured_at timestamptz,
  synced_at timestamptz not null default now()
);

-- Enable Row Level Security: zero direct anon/authenticated access required.
-- All reads & writes flow through server-side Next.js API routes using service_role.
alter table public.public_health_snapshot enable row level security;

revoke all on table public.public_health_snapshot from anon, authenticated;
grant all on table public.public_health_snapshot to postgres, service_role;

-- Seed the singleton row in sharing-disabled state.
insert into public.public_health_snapshot (id, sharing_enabled)
values (1, false)
on conflict (id) do nothing;

-- Reload PostgREST schema cache immediately
notify pgrst, 'reload schema';
