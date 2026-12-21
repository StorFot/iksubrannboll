-- Run after cup-flow-migration.sql. Publish all groups in one transaction.
begin;
create or replace function public.admin_publish_draw(
  target_cup uuid, assignments jsonb, rebuild_schedule boolean default false
) returns void language plpgsql security definer set search_path = ''
as $$
declare
  cup_status text;
  team_count integer;
  has_schedule boolean;
begin
  if not public.has_admin_role() then raise exception 'Arrangörsbehörighet krävs.'; end if;
  select status into cup_status from public.cups where id=target_cup for update;
  if not found or cup_status in ('complete','cancelled') then raise exception 'Cupen är avslutad eller inställd.'; end if;
  if jsonb_typeof(assignments) is distinct from 'array' then raise exception 'Ogiltig lottning.'; end if;
  perform 1 from public.cup_registrations where cup_id=target_cup and status='approved' for update;
  get diagnostics team_count = row_count;
  if team_count < 2 or jsonb_array_length(assignments) <> team_count or
    (select count(distinct r.id) from jsonb_to_recordset(assignments) a(id uuid, grp text, previous text)
      join public.cup_registrations r on r.id=a.id and r.cup_id=target_cup and r.status='approved'
      where a.grp ~ '^Grupp [A-H]$' and r.group_name is not distinct from a.previous) <> team_count
  then raise exception 'Lagen eller grupperna har ändrats. Ladda om sidan och lotta igen.'; end if;
  perform 1 from public.cup_matches where cup_id=target_cup for update;
  has_schedule := found;
  if exists(select 1 from public.cup_matches where cup_id=target_cup and
      (phase <> 'group' or result_status <> 'pending' or home_score is not null or away_score is not null))
    or exists(select 1 from public.match_result_reports where cup_id=target_cup and decision_status <> 'rejected')
    then raise exception 'Lottningen är låst på grund av resultat eller slutspel.'; end if;
  if has_schedule and rebuild_schedule is not true then raise exception 'Ett schema har tillkommit. Ladda om sidan.'; end if;
  update public.cup_registrations r set group_name=a.grp,updated_at=now()
    from jsonb_to_recordset(assignments) a(id uuid,grp text)
    where r.id=a.id and r.cup_id=target_cup and r.status='approved';
  if has_schedule then perform public.admin_generate_group_schedule(target_cup); end if;
end;
$$;
revoke all on function public.admin_publish_draw(uuid,jsonb,boolean) from public,anon;
grant execute on function public.admin_publish_draw(uuid,jsonb,boolean) to authenticated;
commit;
