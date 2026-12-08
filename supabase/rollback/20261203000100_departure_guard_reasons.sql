-- Restore the exact definition that preceded the split departure reasons.
do $$declare definition text;begin
  select b.definition into definition from private.departure_guard_backups b
    where signature='public.execute_rental_command(text,jsonb,uuid)';
  if definition is not null then execute definition;end if;
  drop table if exists private.departure_guard_backups;
end $$;
