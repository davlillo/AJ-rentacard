-- The departure guard used to raise one bundled error, so the operator could not tell a past
-- interval from a future one or from a vehicle that is not ready. Each guard keeps its exact
-- condition and order; only the reported reason becomes actionable. No condition is relaxed.
create table if not exists private.departure_guard_backups(
  signature text primary key, definition text not null);
insert into private.departure_guard_backups(signature,definition)
select 'public.execute_rental_command(text,jsonb,uuid)',
  pg_get_functiondef('public.execute_rental_command(text,jsonb,uuid)'::regprocedure)
on conflict(signature) do nothing;
do $$declare definition text;anchor text;replacement text;begin
  select b.definition into definition from private.departure_guard_backups b
    where signature='public.execute_rental_command(text,jsonb,uuid)';
  anchor:=$before$if booking.rental_state<>'Preparado' or car.status<>'Disponible' or car.readiness_hold or now()<booking.starts_at or now()>=booking.ends_at
        then raise exception 'RENTAL_NOT_READY_FOR_DEPARTURE'; end if;$before$;
  if position(anchor in definition)=0 then raise exception 'DEPARTURE_GUARD_SOURCE_MISMATCH';end if;
  replacement:=$after$if booking.rental_state<>'Preparado' then raise exception 'RENTAL_NOT_PREPARED'; end if;
      if car.status<>'Disponible' then raise exception 'RENTAL_VEHICLE_UNAVAILABLE'; end if;
      if car.readiness_hold then raise exception 'RENTAL_VEHICLE_NOT_READY'; end if;
      if now()<booking.starts_at then raise exception 'RENTAL_NOT_STARTED'; end if;
      if now()>=booking.ends_at then raise exception 'RENTAL_ENDED'; end if;$after$;
  execute replace(definition,anchor,replacement);
end $$;
