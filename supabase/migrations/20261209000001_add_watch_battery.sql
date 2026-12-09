-- Add optional Pixel Watch battery percentage to the single-row public health snapshot
alter table public.public_health_snapshot
  add column if not exists share_watch_battery boolean not null default true,
  add column if not exists watch_battery_percent integer check (watch_battery_percent is null or (watch_battery_percent between 0 and 100)),
  add column if not exists watch_battery_measured_at timestamptz;

notify pgrst, 'reload schema';
