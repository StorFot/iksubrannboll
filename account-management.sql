-- Keep registrations, applications and reported results when a user account is deleted.
alter table public.match_result_reports
  alter column reported_by drop not null,
  drop constraint match_result_reports_reported_by_fkey,
  add constraint match_result_reports_reported_by_fkey foreign key (reported_by) references auth.users(id) on delete set null;

alter table public.cup_registrations
  alter column registered_by drop not null,
  drop constraint cup_registrations_registered_by_fkey,
  add constraint cup_registrations_registered_by_fkey foreign key (registered_by) references auth.users(id) on delete set null;

alter table public.team_memberships
  alter column requested_by drop not null,
  drop constraint team_memberships_requested_by_fkey,
  add constraint team_memberships_requested_by_fkey foreign key (requested_by) references auth.users(id) on delete set null;

alter table public.team_applications
  alter column requested_by drop not null,
  drop constraint team_applications_requested_by_fkey,
  add constraint team_applications_requested_by_fkey foreign key (requested_by) references auth.users(id) on delete set null;

create or replace function public.admin_delete_user(target_user_id uuid)
returns void language plpgsql security definer set search_path = ''
as $$
declare
  target_email text;
  target_role text;
begin
  if not public.is_super_organizer() then
    raise exception 'Huvudadministratörsbehörighet krävs.';
  end if;
  if target_user_id = auth.uid() then
    raise exception 'Du kan inte radera ditt eget konto.';
  end if;

  select u.email into target_email from auth.users u where u.id = target_user_id for update;
  if not found then raise exception 'Kontot finns inte längre.'; end if;
  select p.role into target_role from public.user_profiles p where p.id = target_user_id for update;
  if target_role = 'super_admin' then
    raise exception 'Ändra användarens roll innan du raderar kontot.';
  end if;

  delete from public.organizer_invitations where email = lower(target_email);
  delete from auth.users where id = target_user_id;
  insert into public.admin_audit_log(actor_id, action, entity_type, entity_id)
    values (auth.uid(), 'user_deleted', 'user_profile', target_user_id);
end;
$$;
revoke all on function public.admin_delete_user(uuid) from public, anon, authenticated;
grant execute on function public.admin_delete_user(uuid) to authenticated;
