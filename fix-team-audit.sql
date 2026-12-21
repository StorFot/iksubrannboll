create or replace function public.audit_admin_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  before_row jsonb;
  after_row jsonb;
  row_id uuid;
  audit_action text;
begin
  if tg_op = 'INSERT' then
    after_row := to_jsonb(new);
    row_id := (after_row ->> 'id')::uuid;
    audit_action := case when tg_table_name = 'match_result_reports'
      then 'result_reported' else 'created' end;
  elsif tg_op = 'UPDATE' then
    before_row := to_jsonb(old);
    after_row := to_jsonb(new);
    row_id := (after_row ->> 'id')::uuid;
    if tg_table_name in ('cup_matches', 'match_result_reports')
       and ((before_row ->> 'home_score') is distinct from (after_row ->> 'home_score')
         or (before_row ->> 'away_score') is distinct from (after_row ->> 'away_score')) then
      audit_action := case when public.has_admin_role()
        then 'result_adjusted' else 'result_reported' end;
    else
      audit_action := 'updated';
    end if;
  else
    before_row := to_jsonb(old);
    row_id := (before_row ->> 'id')::uuid;
    audit_action := 'deleted';
  end if;

  insert into public.admin_audit_log
    (actor_id, action, entity_type, entity_id, old_data, new_data)
  values
    (auth.uid(), audit_action, tg_table_name, row_id, before_row, after_row);

  if tg_op = 'DELETE' then return old; end if;
  return new;
end;
$$;
