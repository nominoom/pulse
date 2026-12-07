-- ============================================================================
-- Pulse Migration 003: Retention Compaction & Free-Tier Maintenance Functions
-- Compacts raw measurements older than `retention_days` (default 7d) into
-- 1-minute `aggregated_heart_rate_stats` buckets and prunes expired raw rows
-- automatically during routine ingestion (no paid cron jobs required).
-- ============================================================================

create or replace function public.compact_and_prune_user_measurements(
  p_user_id uuid,
  p_retention_days integer default 7,
  p_batch_limit integer default 20000
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_cutoff timestamptz;
  v_deleted_count integer := 0;
  v_buckets_upserted integer := 0;
begin
  v_cutoff := date_trunc('minute', now() - make_interval(days => greatest(p_retention_days, 1)));

  with expired_rows as (
    select id, user_id, device_id, bpm, recorded_at
    from public.heart_rate_measurements
    where user_id = p_user_id
      and recorded_at < v_cutoff
    order by recorded_at asc
    limit greatest(p_batch_limit, 100)
  ),
  minute_rollups as (
    select
      user_id,
      device_id,
      date_trunc('minute', recorded_at) as bucket_start,
      min(bpm)::smallint as min_bpm,
      max(bpm)::smallint as max_bpm,
      round(avg(bpm)::numeric, 2) as avg_bpm,
      count(*)::integer as sample_count
    from expired_rows
    group by user_id, device_id, date_trunc('minute', recorded_at)
  ),
  upserted as (
    insert into public.aggregated_heart_rate_stats (
      user_id, device_id, bucket_start, min_bpm, max_bpm, avg_bpm, sample_count
    )
    select
      user_id, device_id, bucket_start, min_bpm, max_bpm, avg_bpm, sample_count
    from minute_rollups
    on conflict (user_id, device_id, bucket_start) do update
    set
      min_bpm = least(public.aggregated_heart_rate_stats.min_bpm, excluded.min_bpm),
      max_bpm = greatest(public.aggregated_heart_rate_stats.max_bpm, excluded.max_bpm),
      avg_bpm = round(
        (
          (public.aggregated_heart_rate_stats.avg_bpm * public.aggregated_heart_rate_stats.sample_count)
          + (excluded.avg_bpm * excluded.sample_count)
        )
        / (public.aggregated_heart_rate_stats.sample_count + excluded.sample_count),
        2
      ),
      sample_count = public.aggregated_heart_rate_stats.sample_count + excluded.sample_count
    returning 1
  ),
  deleted as (
    delete from public.heart_rate_measurements
    where id in (select id from expired_rows)
    returning 1
  )
  select
    (select count(*) from upserted),
    (select count(*) from deleted)
  into v_buckets_upserted, v_deleted_count;

  update public.user_preferences
  set last_compaction_at = now()
  where user_id = p_user_id;

  -- Also clean up expired unused pairing codes older than 24 hours
  delete from public.device_pairing_codes
  where user_id = p_user_id
    and expires_at < now() - interval '24 hours';

  return jsonb_build_object(
    'cutoff', v_cutoff,
    'buckets_upserted', coalesce(v_buckets_upserted, 0),
    'raw_rows_pruned', coalesce(v_deleted_count, 0)
  );
end;
$$;

-- Restrict direct public/anon execution; only service_role executes maintenance
revoke all on function public.compact_and_prune_user_measurements(uuid, integer, integer) from public, anon, authenticated;
grant execute on function public.compact_and_prune_user_measurements(uuid, integer, integer) to service_role;
