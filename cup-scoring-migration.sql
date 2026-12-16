-- Brännboll scoring rules: a win is one point; tied scores cannot be saved.
-- Safe to apply after cup-flow-migration.sql and safe to re-run.

-- Keep the existing RPC return type stable for compatibility, but award no points
-- for historical tied rows; current UI no longer shows a draws column.
create or replace function public.get_cup_standings(target_cup_id uuid)
returns table (
  group_name text, team_id uuid, team_name text, played bigint,
  wins bigint, draws bigint, losses bigint, points_for bigint, points_against bigint,
  points bigint, group_position bigint
)
language sql stable set search_path = ''
as $$
  with appearances as (
    select m.group_name, m.home_team_id as team_id, m.home_score as scored,
      m.away_score as conceded, m.id as match_id
    from public.cup_matches m where m.cup_id = target_cup_id and m.phase = 'group' and m.result_status = 'confirmed'
    union all
    select m.group_name, m.away_team_id, m.away_score, m.home_score, m.id
    from public.cup_matches m where m.cup_id = target_cup_id and m.phase = 'group' and m.result_status = 'confirmed'
  ), totals as (
    select r.group_name, r.team_id, t.name as team_name,
      count(a.match_id)::bigint as played,
      count(*) filter (where a.scored > a.conceded)::bigint as wins,
      count(*) filter (where a.scored = a.conceded)::bigint as draws,
      count(*) filter (where a.scored < a.conceded)::bigint as losses,
      coalesce(sum(a.scored), 0)::bigint as points_for,
      coalesce(sum(a.conceded), 0)::bigint as points_against,
      count(*) filter (where a.scored > a.conceded)::bigint as points
    from public.cup_registrations r
    join public.teams t on t.id = r.team_id
    left join appearances a on a.team_id = r.team_id and a.group_name = r.group_name
    where r.cup_id = target_cup_id and r.status = 'approved'
    group by r.group_name, r.team_id, t.name
  )
  select x.group_name, x.team_id, x.team_name, x.played, x.wins, x.draws,
    x.losses, x.points_for, x.points_against, x.points,
    row_number() over (partition by x.group_name order by x.points desc,
      (x.points_for - x.points_against) desc, x.points_for desc, x.team_name)::bigint
  from totals x order by x.group_name, x.points desc,
    (x.points_for - x.points_against) desc, x.points_for desc, x.team_name;
$$;
revoke all on function public.get_cup_standings(uuid) from public;
grant execute on function public.get_cup_standings(uuid) to authenticated;

-- Add as NOT VALID so old rows are preserved; PostgreSQL still enforces the
-- rule on every future insert or update.
do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'cup_matches_no_tied_scores'
      and conrelid = 'public.cup_matches'::regclass
  ) then
    alter table public.cup_matches
      add constraint cup_matches_no_tied_scores
      check (home_score is null or away_score is null or home_score <> away_score)
      not valid;
  end if;
end;
$$;

-- Match-linked reports are the only result reports that feed cup tables and
-- playoff advancement. Rejections may preserve a tied report for audit history.
create or replace function public.prevent_tied_cup_result_report()
returns trigger language plpgsql set search_path = ''
as $$
begin
  if new.match_id is not null
     and coalesce(new.decision_status, '') <> 'rejected'
     and new.home_score = new.away_score then
    raise exception 'A match result must have a winner; tied scores are not allowed';
  end if;
  return new;
end;
$$;
drop trigger if exists cup_result_reports_no_ties on public.match_result_reports;
create trigger cup_result_reports_no_ties
  before insert or update of match_id, decision_status, home_score, away_score
  on public.match_result_reports
  for each row execute function public.prevent_tied_cup_result_report();
