-- ============================================================================
-- Pulse Migration 002: Row Level Security (RLS) & Realtime Publication
-- Strictly isolates all personal health data to its authenticated owner and
-- restricts Supabase Realtime exclusively to `latest_device_readings`.
-- ============================================================================

-- Enable and force RLS across every application table
alter table public.user_profiles enable row level security;
alter table public.user_preferences enable row level security;
alter table public.registered_devices enable row level security;
alter table public.device_pairing_codes enable row level security;
alter table public.monitoring_sessions enable row level security;
alter table public.heart_rate_measurements enable row level security;
alter table public.latest_device_readings enable row level security;
alter table public.aggregated_heart_rate_stats enable row level security;

-- 1. user_profiles policies
drop policy if exists "Users can view own profile" on public.user_profiles;
create policy "Users can view own profile"
  on public.user_profiles for select
  to authenticated
  using ((select auth.uid()) = user_id);

drop policy if exists "Users can insert own profile" on public.user_profiles;
create policy "Users can insert own profile"
  on public.user_profiles for insert
  to authenticated
  with check ((select auth.uid()) = user_id);

drop policy if exists "Users can update own profile" on public.user_profiles;
create policy "Users can update own profile"
  on public.user_profiles for update
  to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

-- 2. user_preferences policies
drop policy if exists "Users can view own preferences" on public.user_preferences;
create policy "Users can view own preferences"
  on public.user_preferences for select
  to authenticated
  using ((select auth.uid()) = user_id);

drop policy if exists "Users can insert own preferences" on public.user_preferences;
create policy "Users can insert own preferences"
  on public.user_preferences for insert
  to authenticated
  with check ((select auth.uid()) = user_id);

drop policy if exists "Users can update own preferences" on public.user_preferences;
create policy "Users can update own preferences"
  on public.user_preferences for update
  to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

-- 3. registered_devices policies
drop policy if exists "Users can view own devices" on public.registered_devices;
create policy "Users can view own devices"
  on public.registered_devices for select
  to authenticated
  using ((select auth.uid()) = user_id);

drop policy if exists "Users can update own devices" on public.registered_devices;
create policy "Users can update own devices"
  on public.registered_devices for update
  to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

drop policy if exists "Users can delete own devices" on public.registered_devices;
create policy "Users can delete own devices"
  on public.registered_devices for delete
  to authenticated
  using ((select auth.uid()) = user_id);

-- 4. device_pairing_codes policies
drop policy if exists "Users can view own pairing codes" on public.device_pairing_codes;
create policy "Users can view own pairing codes"
  on public.device_pairing_codes for select
  to authenticated
  using ((select auth.uid()) = user_id);

drop policy if exists "Users can create own pairing codes" on public.device_pairing_codes;
create policy "Users can create own pairing codes"
  on public.device_pairing_codes for insert
  to authenticated
  with check ((select auth.uid()) = user_id);

drop policy if exists "Users can delete own pairing codes" on public.device_pairing_codes;
create policy "Users can delete own pairing codes"
  on public.device_pairing_codes for delete
  to authenticated
  using ((select auth.uid()) = user_id);

-- 5. monitoring_sessions policies
drop policy if exists "Users can view own sessions" on public.monitoring_sessions;
create policy "Users can view own sessions"
  on public.monitoring_sessions for select
  to authenticated
  using ((select auth.uid()) = user_id);

drop policy if exists "Users can insert own sessions" on public.monitoring_sessions;
create policy "Users can insert own sessions"
  on public.monitoring_sessions for insert
  to authenticated
  with check ((select auth.uid()) = user_id);

drop policy if exists "Users can update own sessions" on public.monitoring_sessions;
create policy "Users can update own sessions"
  on public.monitoring_sessions for update
  to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

-- 6. heart_rate_measurements policies (Read-only for browser; ingested via authenticated API)
drop policy if exists "Users can view own measurements" on public.heart_rate_measurements;
create policy "Users can view own measurements"
  on public.heart_rate_measurements for select
  to authenticated
  using ((select auth.uid()) = user_id);

drop policy if exists "Users can delete own measurements" on public.heart_rate_measurements;
create policy "Users can delete own measurements"
  on public.heart_rate_measurements for delete
  to authenticated
  using ((select auth.uid()) = user_id);

-- 7. latest_device_readings policies
drop policy if exists "Users can view own latest readings" on public.latest_device_readings;
create policy "Users can view own latest readings"
  on public.latest_device_readings for select
  to authenticated
  using ((select auth.uid()) = user_id);

-- 8. aggregated_heart_rate_stats policies
drop policy if exists "Users can view own aggregated stats" on public.aggregated_heart_rate_stats;
create policy "Users can view own aggregated stats"
  on public.aggregated_heart_rate_stats for select
  to authenticated
  using ((select auth.uid()) = user_id);

drop policy if exists "Users can delete own aggregated stats" on public.aggregated_heart_rate_stats;
create policy "Users can delete own aggregated stats"
  on public.aggregated_heart_rate_stats for delete
  to authenticated
  using ((select auth.uid()) = user_id);

-- ============================================================================
-- Supabase Realtime Configuration (Free-Tier Optimization)
-- Subscribe ONLY `latest_device_readings` to `supabase_realtime` so bulk batch
-- inserts into `heart_rate_measurements` never consume realtime message quota.
-- ============================================================================
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    if not exists (
      select 1
      from pg_publication_tables
      where pubname = 'supabase_realtime'
        and schemaname = 'public'
        and tablename = 'latest_device_readings'
    ) then
      alter publication supabase_realtime add table public.latest_device_readings;
    end if;
  end if;
end
$$;
