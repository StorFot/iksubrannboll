-- Apply after create-cup.sql. Existing organizer-only cup writes apply to the map.
begin;
alter table public.cups add column if not exists field_map jsonb not null default '{}'::jsonb
  check (
    jsonb_typeof(field_map) = 'object'
    and not jsonb_path_exists(field_map, '$.keyvalue() ? (
      !(@.key like_regex "^([1-9]|1[0-9]|20)$")
      || @.value.type() != "object"
      || !exists(@.value.area ? (@ == "island" || @ == "meadow"))
      || !exists(@.value.x ? (@.type() == "number" && @ >= 0 && @ <= 1000 && @.floor() == @))
      || !exists(@.value.y ? (@.type() == "number" && @ >= 0 && @ <= 1000 && @.floor() == @))
      || (exists(@.value.angle) && !exists(@.value.angle ? (@.type() == "number" && @ >= 0 && @ < 360 && @.floor() == @)))
    )')
    and octet_length(field_map::text) <= 2500
  );
commit;
