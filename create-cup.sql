-- Apply after cup-flow-migration.sql. The existing cups policies limit writes to organizers.
begin;
alter table public.cups
  add column if not exists event_start_local timestamp without time zone,
  add column if not exists planned_duration smallint not null default 24 check (planned_duration between 1 and 180),
  add column if not exists planned_interval smallint not null default 30 check (planned_interval between 1 and 240),
  add column if not exists planned_fields smallint not null default 1 check (planned_fields between 1 and 20),
  add column if not exists planned_lunch_start time not null default '12:00',
  add column if not exists planned_lunch_minutes smallint not null default 45 check (planned_lunch_minutes between 0 and 240),
  add column if not exists venue_name text check (char_length(venue_name) <= 120),
  add column if not exists venue_lat double precision check (venue_lat between -90 and 90),
  add column if not exists venue_lon double precision check (venue_lon between -180 and 180);
alter table public.cups drop constraint if exists cups_schedule_settings;
alter table public.cups add constraint cups_schedule_settings check (
  planned_interval >= planned_duration
  and (venue_lat is null) = (venue_lon is null)
  and (event_start_local is null or extract(year from event_start_local) = year)
);
commit;
