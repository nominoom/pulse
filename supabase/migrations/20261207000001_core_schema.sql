-- ============================================================================
-- Pulse Migration 001: Core Schema, Indexes, Foreign Keys, and Auth Triggers
-- Target: Supabase PostgreSQL (Free Tier Optimized)
-- ============================================================================

create extension if not exists pgcrypto;

-- ----------------------------------------------------------------------------
-- 1. User Profiles
-- ----------------------------------------------------------------------------
create table if not exists public.user_profiles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  display_name text not null default 'Pulse User',
  timezone text not null default 'UTC',
  resting_hr_baseline smallint check (resting_hr_baseline is null or (resting_hr_baseline between 30 and 140)),
  max_hr_estimate smallint check (max_hr_estimate is null or (max_hr_estimate between 100 and 240)),
  privacy_acknowledged_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- ----------------------------------------------------------------------------
-- 2. User Preferences & Free-Tier Guardrails
-- ----------------------------------------------------------------------------
create table if not exists public.user_preferences (
  user_id uuid primary key references auth.users(id) on delete cascade,
  upload_interval_ms integer not null default 5000 check (upload_interval_ms between 1000 and 300000),
  high_freq_interval_ms integer not null default 1500 check (high_freq_interval_ms between 1000 and 10000),
  high_freq_until timestamptz,
  retention_days integer not null default 7 check (retention_days between 1 and 30),
  daily_request_limit integer not null default 10000 check (daily_request_limit between 100 and 100000),
  daily_request_count integer not null default 0 check (daily_request_count >= 0),
  daily_quota_date date not null default (now() at time zone 'utc')::date,
  low_hr_alert_bpm smallint not null default 45 check (low_hr_alert_bpm between 25 and 100),
  high_hr_alert_bpm smallint not null default 175 check (high_hr_alert_bpm between 90 and 250),
  obs_overlay_enabled boolean not null default false,
  obs_token_hash text,
  obs_token_prefix text,
  baymax_enabled boolean not null default false,
  baymax_token_hash text,
  baymax_token_prefix text,
  last_compaction_at timestamptz,
  last_csv_export_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- ----------------------------------------------------------------------------
-- 3. Registered Wearable Devices (Hashed Token Storage Only)
-- ----------------------------------------------------------------------------
create table if not exists public.registered_devices (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  device_name text not null check (char_length(device_name) between 1 and 80),
  device_model text not null default 'Google Pixel Watch',
  token_hash text not null unique,
  token_prefix text not null,
  status text not null default 'active' check (status in ('active', 'revoked')),
  monitoring_mode text not null default 'active' check (monitoring_mode in ('active', 'passive', 'high_frequency', 'paused')),
  battery_level smallint check (battery_level is null or (battery_level between 0 and 100)),
  app_version text,
  pending_buffer_count integer not null default 0 check (pending_buffer_count >= 0),
  daily_request_count integer not null default 0 check (daily_request_count >= 0),
  daily_quota_date date not null default (now() at time zone 'utc')::date,
  last_seen_at timestamptz,
  revoked_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists idx_registered_devices_user_status
  on public.registered_devices (user_id, status, created_at desc);

create index if not exists idx_registered_devices_active_token
  on public.registered_devices (token_hash)
  where status = 'active';

-- ----------------------------------------------------------------------------
-- 4. Single-Use Expiring Device Pairing Codes
-- ----------------------------------------------------------------------------
create table if not exists public.device_pairing_codes (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  code_hash text not null unique,
  code_hint text not null,
  requested_device_name text not null default 'Google Pixel Watch',
  expires_at timestamptz not null,
  used_at timestamptz,
  claimed_device_id uuid references public.registered_devices(id) on delete set null,
  created_at timestamptz not null default now()
);

create index if not exists idx_pairing_codes_lookup
  on public.device_pairing_codes (code_hash)
  where used_at is null;

create index if not exists idx_pairing_codes_user
  on public.device_pairing_codes (user_id, created_at desc);

-- ----------------------------------------------------------------------------
-- 5. Monitoring Sessions
-- ----------------------------------------------------------------------------
create table if not exists public.monitoring_sessions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  device_id uuid references public.registered_devices(id) on delete set null,
  client_session_key text,
  mode text not null default 'active' check (mode in ('active', 'passive', 'high_frequency')),
  label text,
  started_at timestamptz not null default now(),
  ended_at timestamptz,
  min_bpm smallint check (min_bpm is null or (min_bpm between 20 and 260)),
  max_bpm smallint check (max_bpm is null or (max_bpm between 20 and 260)),
  avg_bpm numeric(5, 2),
  sample_count integer not null default 0 check (sample_count >= 0),
  created_at timestamptz not null default now(),
  unique (user_id, client_session_key)
);

create index if not exists idx_monitoring_sessions_user_time
  on public.monitoring_sessions (user_id, started_at desc);

-- ----------------------------------------------------------------------------
-- 6. Raw Heart Rate Measurements (Retained for `retention_days`, default 7d)
-- ----------------------------------------------------------------------------
create table if not exists public.heart_rate_measurements (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  device_id uuid not null references public.registered_devices(id) on delete cascade,
  session_id uuid references public.monitoring_sessions(id) on delete set null,
  bpm smallint not null check (bpm between 20 and 260),
  accuracy text not null default 'unknown' check (accuracy in ('high', 'medium', 'low', 'unreliable', 'unknown')),
  monitoring_mode text not null default 'active' check (monitoring_mode in ('active', 'passive', 'high_frequency')),
  recorded_at timestamptz not null,
  ingested_at timestamptz not null default now()
);

create index if not exists idx_hr_measurements_user_recorded
  on public.heart_rate_measurements (user_id, recorded_at desc);

create index if not exists idx_hr_measurements_device_recorded
  on public.heart_rate_measurements (device_id, recorded_at desc);

-- ----------------------------------------------------------------------------
-- 7. Latest Device Readings (Lightweight Table Dedicated to Supabase Realtime)
-- ----------------------------------------------------------------------------
create table if not exists public.latest_device_readings (
  device_id uuid primary key references public.registered_devices(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  bpm smallint not null check (bpm between 20 and 260),
  accuracy text not null default 'unknown' check (accuracy in ('high', 'medium', 'low', 'unreliable', 'unknown')),
  monitoring_mode text not null default 'active' check (monitoring_mode in ('active', 'passive', 'high_frequency')),
  battery_level smallint check (battery_level is null or (battery_level between 0 and 100)),
  pending_buffer_count integer not null default 0 check (pending_buffer_count >= 0),
  recorded_at timestamptz not null,
  updated_at timestamptz not null default now()
);

create index if not exists idx_latest_readings_user
  on public.latest_device_readings (user_id, recorded_at desc);

-- ----------------------------------------------------------------------------
-- 8. Aggregated Heart Rate Statistics (1-Minute Long-Term Compaction Buckets)
-- ----------------------------------------------------------------------------
create table if not exists public.aggregated_heart_rate_stats (
  user_id uuid not null references auth.users(id) on delete cascade,
  device_id uuid not null references public.registered_devices(id) on delete cascade,
  bucket_start timestamptz not null,
  min_bpm smallint not null check (min_bpm between 20 and 260),
  max_bpm smallint not null check (max_bpm between 20 and 260),
  avg_bpm numeric(5, 2) not null,
  sample_count integer not null check (sample_count > 0),
  created_at timestamptz not null default now(),
  primary key (user_id, device_id, bucket_start)
);

create index if not exists idx_aggregated_hr_user_bucket
  on public.aggregated_heart_rate_stats (user_id, bucket_start desc);

-- ----------------------------------------------------------------------------
-- 9. Updated-at Maintenance Trigger & Automatic Auth User Provisioning
-- ----------------------------------------------------------------------------
create or replace function public.set_updated_at_timestamp()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists trg_user_profiles_updated_at on public.user_profiles;
create trigger trg_user_profiles_updated_at
  before update on public.user_profiles
  for each row execute function public.set_updated_at_timestamp();

drop trigger if exists trg_user_preferences_updated_at on public.user_preferences;
create trigger trg_user_preferences_updated_at
  before update on public.user_preferences
  for each row execute function public.set_updated_at_timestamp();

create or replace function public.handle_new_auth_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.user_profiles (user_id, display_name)
  values (
    new.id,
    coalesce(nullif(split_part(new.email, '@', 1), ''), 'Pulse User')
  )
  on conflict (user_id) do nothing;

  insert into public.user_preferences (user_id)
  values (new.id)
  on conflict (user_id) do nothing;

  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_auth_user();
