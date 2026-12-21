-- Run after team-relations-migration.sql. One shared appearance per team.
begin;
create table if not exists public.team_appearance (
  team_id uuid primary key references public.teams(id) on delete cascade,
  theme smallint not null default 0 check (theme between 0 and 11),
  photo text check (photo is null or (
    octet_length(photo) <= 400000 and
    photo ~ '^data:image/jpeg;base64,/9j/[A-Za-z0-9+/]+=*$'
  ))
);
alter table public.team_appearance enable row level security;
revoke all on public.team_appearance from public, anon, authenticated;
grant select, insert, update on public.team_appearance to authenticated;
drop policy if exists read_team_style on public.team_appearance;
create policy read_team_style on public.team_appearance for select to authenticated
  using (public.is_approved_member());
drop policy if exists create_team_style on public.team_appearance;
create policy create_team_style on public.team_appearance for insert to authenticated
  with check (public.can_manage_team(team_id));
drop policy if exists update_team_style on public.team_appearance;
create policy update_team_style on public.team_appearance for update to authenticated
  using (public.can_manage_team(team_id)) with check (public.can_manage_team(team_id));
commit;
