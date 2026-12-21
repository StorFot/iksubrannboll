-- Run after team-relations-migration.sql. Independent of team photos.
begin;
create table if not exists public.team_logos (
  team_id uuid primary key references public.teams(id) on delete cascade,
  logo text not null check (octet_length(logo) <= 100000
    and logo ~ '^data:image/png;base64,iVBORw0KGgo[A-Za-z0-9+/]+=*$')
);
alter table public.team_logos enable row level security;
revoke all on public.team_logos from public,anon,authenticated;
grant select,insert,update,delete on public.team_logos to authenticated;
drop policy if exists view_logos on public.team_logos;
create policy view_logos on public.team_logos for select to authenticated
  using (public.is_approved_member());
drop policy if exists manage_logos on public.team_logos;
create policy manage_logos on public.team_logos for all to authenticated
  using (public.can_manage_team(team_id)) with check (public.can_manage_team(team_id));
commit;
